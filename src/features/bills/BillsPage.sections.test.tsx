import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import BillsPage from "./BillsPage";
import { amountDueNext, computeBillStatus, monthForecast, overdueBills } from "./billsUtils";
import type { Bill, BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";

// The two headings over the list, and the late list, on the real page.
//
// "Still to pay" added up the full price of every unpaid bill: a stopped flat
// and a paused holiday house that nothing else on the page counted, and a gym
// year of €360 with €120 of it already paid. "Paid" counted only the latest
// part of a year paid in two. These read the figures off the rendered page and
// check them against the rows beneath and against the functions the rest of
// the page is built on.

const NOW = new Date(2026, 10, 15, 10, 0); // 15 November 2026

const make = (bill: Partial<Bill>, payments: BillPayment[] = []): BillWithStatus =>
  computeBillStatus(
    {
      userId: "u1",
      categoryId: "c1",
      frequency: "monthly",
      isActive: true,
      anchorDate: new Date(2026, 0, 1),
      createdAt: new Date(2026, 0, 1),
      updatedAt: new Date(2026, 0, 1),
      ...bill,
    } as Bill,
    payments,
    NOW,
  );

const part = (billId: string, periodKey: string, index: number, amount: number, paidDate: Date): BillPayment =>
  ({ id: `${billId}-${index}`, userId: "u1", billId, periodKey, installmentIndex: index, amount, paidDate, createdAt: paidDate }) as BillPayment;

/**
 * Every month of 2026 paid from January through `lastMonth` (0-based). The
 * flat and the house were kept up to date until their pauses began, so the
 * pause is all these tests see of them — unpaid, every month since January
 * would be overdue, and rightly.
 */
const paidUntil = (billId: string, amount: number, lastMonth: number): BillPayment[] =>
  Array.from({ length: lastMonth + 1 }, (_, m) => ({ id: `${billId}-m${m}`, userId: "u1", billId, periodKey: `2026-${String(m + 1).padStart(2, "0")}`, amount, paidDate: new Date(2026, m, 1), createdAt: new Date(2026, m, 1) }) as BillPayment);

const page = vi.hoisted(() => ({ bills: [] as BillWithStatus[], idle: () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false }) }));

// The section's tabs in the header have their own test (`SectionTabs.test.tsx`).
vi.mock("../layout/SectionTabs", () => ({ SectionTabs: () => null }));
vi.mock("./useBills", () => ({
  useBills: () => ({ data: page.bills, isLoading: false, isError: false }),
  useCreateBill: () => page.idle(),
  useUpdateBill: () => page.idle(),
  useDeleteBill: () => page.idle(),
  useMarkBillPaid: () => page.idle(),
  useUnmarkBillPaid: () => page.idle(),
  useUpdateBillPayment: () => page.idle(),
  useSettleOverdue: () => page.idle(),
  useClearBill: () => page.idle(),
}));
vi.mock("../transactions/hooks/useTransactions", () => ({
  useCategories: () => ({ data: [] }),
  useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }), useTransactions: () => ({ data: [] }),
}));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], latest: undefined, transactions: [] }) }));
// No salary on «Έσοδα»: the page shows what it shows without one.
vi.mock("../incomes/useSalaryIncome", () => ({ useSalaryIncome: () => ({ monthly: 0, thisMonth: undefined, isLoading: false }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  page.bills = [
    // Late since the 10th — added this month, so November is all it owes.
    make({ id: "netflix", name: "Netflix", amount: 15, dueDay: 10, anchorDate: new Date(2026, 10, 1), createdAt: new Date(2026, 10, 1) }),
    // Gone for good since August, paid up to then.
    make({ id: "flat", name: "Flat", amount: 40, dueDay: 10, pause: { from: "2026-08" } }, paidUntil("flat", 40, 6)),
    // Off for the winter, paid up to then.
    make({ id: "house", name: "House", amount: 60, dueDay: 10, pause: { from: "2026-11", to: "2027-02" } }, paidUntil("house", 60, 9)),
    // €360 in three from 5 October: October's paid, November's late, December's to come.
    make({ id: "gym", name: "Gym", amount: 360, frequency: "yearly", dueMonth: 9, dueDay: 5, installmentCount: 3 }, [part("gym", "2026", 0, 120, new Date(2026, 9, 5))]),
    // €300 in two, March and April, both paid.
    make({ id: "cover", name: "Cover", amount: 300, frequency: "yearly", dueMonth: 2, dueDay: 1, installmentCount: 2 }, [
      part("cover", "2026", 1, 150, new Date(2026, 3, 1)),
      part("cover", "2026", 0, 150, new Date(2026, 2, 1)),
    ]),
    // Switched off, and unpaid: it must count nowhere — the totals above are
    // the same with it here as without it.
    make({ id: "phone", name: "Old phone", amount: 25, dueDay: 10, isActive: false }),
  ];
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

afterAll(() => {
  vi.useRealTimers();
});

const headings = () =>
  [...document.querySelectorAll("[class*=_listSection_]")].map((section) => ({
    title: section.querySelector("[class*=_listSectionTitle_]")?.textContent ?? "",
    total: section.querySelector("[class*=_listSectionTotal_]")?.textContent ?? "",
  }));

describe("the list's headings", () => {
  it("says what is left to pay, without the stopped and paused bills", () => {
    render(<BillsPage />, { wrapper: MemoryRouter });

    const [outstanding, settled] = headings();
    expect(outstanding.title).toMatch(/^Still to pay/);
    // Was €475.00: 15 + 40 + 60 + 360.
    expect(outstanding.total).toBe("€255.00");
    // Second route, by hand: Netflix, and the gym's two parts still to come.
    expect(15 + 0 + 0 + (360 - 120)).toBe(255);
    // Third: what each unpaid bill that is switched on says it still owes.
    const unpaid = page.bills.filter((b) => b.isActive && !b.isPaidThisPeriod);
    expect(unpaid.reduce((sum, b) => sum + b.outstandingAmount, 0)).toBe(255);

    expect(settled.title).toMatch(/^Paid/);
  });

  it("counts every part of a year paid in parts", () => {
    render(<BillsPage />, { wrapper: MemoryRouter });

    // Was €150.00, the April part alone.
    expect(headings()[1].total).toBe("€300.00");
  });

  it("says the same in the bill's own dialog", async () => {
    render(<BillsPage />, { wrapper: MemoryRouter });

    await userEvent.click(screen.getByText("Cover"));
    const dialog = await screen.findByRole("dialog");
    // Was "€150.00 paid". Second route: both parts, 150 + 150.
    expect(within(dialog).getByText(/€300\.00 paid/)).toBeInTheDocument();
    expect(150 + 150).toBe(300);
  });
});

describe("the late list on a part-paid bill", () => {
  it("asks for the late part, and the rows add up to the tile", async () => {
    render(<BillsPage />, { wrapper: MemoryRouter });

    const tile = screen.getByRole("button", { name: /overdue/i });
    expect(tile).toHaveTextContent("2");
    // Was €375.00: Netflix and the gym's whole year.
    expect(tile).toHaveTextContent("€135.00");

    await userEvent.click(tile);
    const dialog = await screen.findByRole("dialog");
    const rows = within(dialog)
      .getAllByRole("button")
      .map((row) => row.textContent ?? "")
      .filter((text) => /Netflix|Gym/.test(text));

    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.startsWith("Gym"))).toContain("€120.00");
    expect(rows.find((r) => r.startsWith("Netflix"))).toContain("€15.00");
    expect(within(dialog).getByText("€135.00 owed")).toBeInTheDocument();

    // Second route: the same bills through the functions, row by row.
    const late = overdueBills(page.bills, NOW);
    expect(late.bills.map((b) => amountDueNext(b, NOW)).reduce((s, a) => s + a, 0)).toBe(135);
    // Netflix is this month's only charge still open; the gym's November part is the other.
    expect(monthForecast(page.bills, NOW, 0).total).toBe(135);
  });
});

describe("a switched-off bill", () => {
  it("is not among what is to pay, but last, under a heading of its own with no total", () => {
    render(<BillsPage />, { wrapper: MemoryRouter });
    const list = headings();
    expect(list.map((h) => h.title.replace(/\d+ bills?$/, ""))).toEqual(["Still to pay", "Paid", "Stopped", "Inactive"]);
    // Still to pay is the same €255 it was without it: its €25 is not in it.
    expect(list[0].total).toBe("€255.00");
    expect(list[3].total).toBe("");

    const name = screen.getByText("Old phone");
    // Marked where it stands: the tag beside the name.
    expect(name.parentElement).toHaveTextContent("Inactive");
  });
});

describe("a stopped or paused bill", () => {
  it("sinks to the foot of the list, greyed, under «Stopped», and adds nothing", () => {
    render(<BillsPage />, { wrapper: MemoryRouter });
    const sections = [...document.querySelectorAll("[data-tour], .mb-3")].filter((el) => el.querySelector("[class*=_listSection_]"));
    const stopped = sections.find((el) => el.querySelector("[class*=_listSectionTitle_]")?.textContent?.startsWith("Stopped"))!;
    // The flat (ended in August) and the house (off for the winter), and nothing else.
    expect(within(stopped as HTMLElement).getByText("Flat")).toBeInTheDocument();
    expect(within(stopped as HTMLElement).getByText("House")).toBeInTheDocument();
    expect(stopped.className).toMatch(/_sectionResting_/);
    // No total on it: it owes nothing this period.
    expect(stopped.querySelector("[class*=_listSectionTotal_]")).toBeNull();

    // Not among what is still to pay — and that heading is still €255, which
    // is also, a second way, what the bills left above it say they owe.
    const [outstanding] = headings();
    expect(outstanding.title).not.toMatch(/Flat|House/);
    const stillToPay = sections.find((el) => el.querySelector("[class*=_listSectionTitle_]")?.textContent?.startsWith("Still to pay"))!;
    expect(within(stillToPay as HTMLElement).queryByText("Flat")).toBeNull();
    expect(within(stillToPay as HTMLElement).queryByText("House")).toBeNull();
    const unpaidRunning = page.bills.filter((b) => b.isActive && !b.isPaidThisPeriod && !["flat", "house"].includes(b.id));
    expect(unpaidRunning.reduce((sum, b) => sum + b.outstandingAmount, 0)).toBe(255);
    expect(outstanding.total).toBe("€255.00");
  });
});

describe("the add on every view", () => {
  it.each(["overview", "pay", "manage", "all"] as const)("«%s» has the «+», and it opens the new-bill form", async (view) => {
    render(<BillsPage view={view} />, { wrapper: MemoryRouter });
    const add = screen.getByRole("button", { name: "New bill" });
    expect(add).toHaveAttribute("title", "New bill");
    await userEvent.click(add);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

describe("the month's bar on «προς πληρωμή»", () => {
  it("is a piece per bill of the month, the paid ones filled, as wide as each amount", () => {
    // Water of the 3rd, paid on the day: one piece filled among the open ones.
    const before = page.bills;
    page.bills = [...before, make({ id: "water", name: "Water", amount: 30, dueDay: 3, anchorDate: new Date(2026, 10, 1), createdAt: new Date(2026, 10, 1) }, [{ id: "w1", userId: "u1", billId: "water", periodKey: "2026-11", amount: 30, paidDate: new Date(2026, 10, 3), createdAt: new Date(2026, 10, 3) } as BillPayment])];
    render(<BillsPage view="all" />, { wrapper: MemoryRouter });
    const month = monthForecast(page.bills, NOW, 0);
    expect(month.items.filter((item) => item.isPaid).length).toBeGreaterThan(0);
    const paidCount = month.items.filter((item) => item.isPaid).length;
    const label = `${paidCount} of ${month.items.length} paid · €${month.total.toFixed(2)} left`;
    const bar = screen.getByRole("list", { name: label });
    const pieces = within(bar).getAllByRole("listitem");
    expect(pieces).toHaveLength(month.items.filter((item) => item.amount > 0).length);
    expect(screen.getByText(label)).toBeInTheDocument();
    // The paid share drawn is paid ÷ total — read a second way, off the
    // forecast's own two figures, what is still due and what is prepaid.
    const drawn = (filled: boolean) => pieces.filter((p) => /_done_/.test(p.className) === filled).reduce((sum, p) => sum + Number(p.style.flexGrow), 0);
    expect(drawn(true) + drawn(false)).toBeCloseTo(100, 6);
    expect(drawn(true)).toBeCloseTo((month.prepaid / (month.prepaid + month.total)) * 100, 6);
    expect(pieces.filter((p) => /_done_/.test(p.className))).toHaveLength(paidCount);
    page.bills = before;
  });
});

// «Σύνοψη» (R57): three answers. Every figure is added up by hand from the bills above, not read back off
// the helpers. November asks Netflix €15 and the gym's second €120; the flat and the house are off, the
// cover's parts are paid in spring, the phone is switched off.
describe("«Σύνοψη»", () => {
  const monthCard = () => screen.getByRole("region", { name: /Left to pay|The month is paid/ });

  it("says what is left this month, and what is late on one line that opens it", async () => {
    render(<BillsPage view="overview" />, { wrapper: MemoryRouter });
    const card = monthCard();
    expect(within(card).getByText("November")).toBeInTheDocument();
    expect(within(card).getByText("€135.00", { selector: "[class*=figure]" })).toBeInTheDocument(); // 15 + 120
    expect(within(card).getByText("of €135.00")).toBeInTheDocument();
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    const late = within(card).getByRole("button", { name: /2 bills are late/ });
    expect(late).toHaveTextContent("€135.00"); // both are past their day
    await userEvent.click(late);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Netflix")).toBeInTheDocument();
    expect(within(dialog).getByText("Gym")).toBeInTheDocument();
  });

  it("next month, the usual month and the year add up, and a column opens its month", async () => {
    render(<BillsPage view="overview" />, { wrapper: MemoryRouter });
    // December: Netflix 15 + the gym's last 120.
    expect(screen.getByRole("button", { name: "December €135.00" })).toBeInTheDocument();
    // Twelve months from November 2026, by hand: Netflix 12 × 15 = 180; the gym 120 in Nov, Dec and again in
    // Oct 2027 = 360; the house is back in March — 8 × 60 = 480; the cover 150 + 150 = 300; the flat never.
    const year = 180 + 360 + 480 + 300;
    const ahead = screen.getByRole("region", { name: "The next 12 months" });
    expect(within(ahead).getByText(`€${year.toFixed(2)}`)).toBeInTheDocument();
    expect(screen.getByText("Average month").nextElementSibling).toHaveTextContent(`€${(year / 12).toFixed(2)}`);
    const columns = within(ahead).getAllByRole("button");
    expect(columns).toHaveLength(12);
    // A second way: the twelve columns' own figures.
    expect(columns.reduce((sum, c) => sum + parseFloat(c.getAttribute("aria-label")!.split("€")[1]), 0)).toBeCloseTo(year, 2);
    await userEvent.click(columns[4]); // March 2027: 15 + 60 + 150
    // March is the dearest of the twelve (R74): its name says so after its figure.
    expect(columns[4]).toHaveAccessibleName("March — €225.00 · Dearest");
    expect(await screen.findByRole("dialog")).toHaveTextContent("€225.00");
  });

  it("with the month paid says so, and a debt of an earlier month still shows", () => {
    const before = page.bills;
    page.bills = [
      make({ id: "water", name: "Water", amount: 30, dueDay: 3, anchorDate: new Date(2026, 9, 1), createdAt: new Date(2026, 9, 1) }, [
        { id: "w1", userId: "u1", billId: "water", periodKey: "2026-11", amount: 30, paidDate: new Date(2026, 10, 3), createdAt: new Date(2026, 10, 3) } as BillPayment,
      ]),
    ];
    render(<BillsPage view="overview" />, { wrapper: MemoryRouter });
    const card = screen.getByRole("region", { name: "The month is paid" });
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(within(card).getByRole("button", { name: /Late: Water/ })).toHaveTextContent("€30.00"); // October's
    page.bills = before;
  });
});
