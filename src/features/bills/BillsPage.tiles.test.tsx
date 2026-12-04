import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import BillsPage from "./BillsPage";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";

// The two tiles at the top of the Bills page that open something.
//
// "To pay this period" stopped opening once the month it opens became a number:
// this period is month 0, and `{breakdownMonth && …}` read the 0 as "nothing
// open". Nothing tested the page itself, so nothing noticed. These click the
// real tiles on the real page, which is the only place that bug could be seen.

const NOW = new Date(2026, 8, 16, 10, 0); // 16 September 2026

/**
 * January to August paid: each bill kept up to date until this month, so
 * September is all that can be late. Added in January with nothing paid they
 * would be eight months behind — overdue counts every period.
 */
const upToDate = (billId: string, amount: number): BillPayment[] =>
  Array.from({ length: 8 }, (_, m) => ({ id: `${billId}-${m}`, userId: "u1", billId, periodKey: `2026-${String(m + 1).padStart(2, "0")}`, amount, paidDate: new Date(2026, m, 1), createdAt: new Date(2026, m, 1) }) as BillPayment);

const bill = (id: string, name: string, amount: number, dueDay: number): BillWithStatus =>
  computeBillStatus(
    {
      id,
      userId: "u1",
      name,
      amount,
      categoryId: "c1",
      frequency: "monthly",
      dueDay,
      isActive: true,
      anchorDate: new Date(2026, 0, 1),
      createdAt: new Date(2026, 0, 1),
      updatedAt: new Date(2026, 0, 1),
    } as Bill,
    upToDate(id, amount),
    NOW,
  );

// Mocks are hoisted above everything else in the file, so what they hand out
// lives in a holder they can see, filled in once the helpers above exist.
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
  useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }),
}));
// No salary on «Έσοδα»: the page shows what it shows without one.
vi.mock("../incomes/useSalaryIncome", () => ({ useSalaryIncome: () => ({ monthly: 0, thisMonth: undefined, isLoading: false }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  page.bills = [bill("rent", "Rent", 420, 1), bill("water", "Water", 68.4, 3), bill("phone", "Phone", 25, 28)];
  // jsdom has no matchMedia; the page asks it whether the screen is narrow.
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

afterAll(() => {
  vi.useRealTimers();
});

describe("the Bills page tiles", () => {
  it("opens this period's breakdown", async () => {
    render(<BillsPage />, { wrapper: MemoryRouter });

    await userEvent.click(screen.getByRole("button", { name: /to pay this period/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(i18n.t("bills.thisMonthTitle"))).toBeInTheDocument();
    // The whole page renders first: near the 5s default in a full run.
  }, 15_000);

  it("opens the late bills from the count of them", async () => {
    render(<BillsPage />, { wrapper: MemoryRouter });

    const tile = screen.getByRole("button", { name: /overdue/i });
    // The tile's own figures, read before opening: two late, €488.40 between them.
    expect(tile).toHaveTextContent("2");
    expect(tile).toHaveTextContent("€488.40");

    await userEvent.click(tile);
    const dialog = await screen.findByRole("dialog");

    // Most late first, and only the late ones — the phone is not due until the 28th.
    const names = within(dialog)
      .getAllByRole("button")
      .map((row) => row.textContent ?? "")
      .filter((text) => /Rent|Water|Phone/.test(text));
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/^Rent/);
    expect(names[1]).toMatch(/^Water/);

    // The list adds up to the tile. Second route: by hand, 420 + 68.40.
    expect(420 + 68.4).toBeCloseTo(488.4, 2);
    expect(within(dialog).getByText("€488.40 owed")).toBeInTheDocument();
  });

  it("leaves the tile inert when nothing is late", async () => {
    // Nothing to list, so nothing to press — a button that opens an empty
    // dialog is worse than no button.
    vi.setSystemTime(new Date(2026, 8, 1, 0, 1));
    render(<BillsPage />, { wrapper: MemoryRouter });

    expect(screen.queryByRole("button", { name: /overdue/i })).not.toBeInTheDocument();
    vi.setSystemTime(NOW);
  });
});

describe("status and cadence under each bill's name", () => {
  it("puts the status first, then the cadence, on every row of the list", () => {
    render(<BillsPage />, { wrapper: MemoryRouter });

    const rows = [...document.querySelectorAll("[class*=_stripTags_]")];
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.children[0].className).toMatch(/_statusChip_/);
      expect(row.children[1]).toHaveClass("badge");
      expect(row.children[1]).toHaveTextContent("Monthly");
    }
  });

  it("an old «list» choice shows the same list, the late ones' day in red", () => {
    localStorage.setItem("bills-view", JSON.stringify("list"));
    render(<BillsPage />, { wrapper: MemoryRouter });

    expect(document.querySelectorAll("[class*=_stripTags_]")).toHaveLength(3);
    expect(document.querySelectorAll("[class*=_stripDayLate_]").length).toBeGreaterThan(0);
    localStorage.removeItem("bills-view");
  });

  it("offers three views — the list, this month, the year — and the density only on the list, in its place", async () => {
    localStorage.removeItem("bills-view");
    localStorage.removeItem("bills-view-2");
    render(<BillsPage />, { wrapper: MemoryRouter });

    const views = screen.getByRole("group", { name: i18n.t("bills.viewLabel") });
    expect(within(views).getAllByRole("button").map((b) => b.textContent)).toEqual(["List", "This month", "The year"]);
    const density = screen.getByRole("group", { name: i18n.t("common.density") });
    expect(density.closest("[aria-hidden]")).toBeNull();

    await userEvent.click(within(views).getByRole("button", { name: /This month/ }));
    // Still there, keeping its room, but hidden and out of reach.
    const hidden = screen.getByRole("group", { name: i18n.t("common.density"), hidden: true }).parentElement!;
    expect(hidden).toHaveAttribute("aria-hidden", "true");
    expect(hidden.className).toMatch(/_viewBarHidden_/);
    // Remembered as the new value, under the new key.
    expect(JSON.parse(localStorage.getItem("bills-view-2")!)).toBe("month");
    localStorage.removeItem("bills-view-2");
  });

  it("opens an old «timeline» tree on the list", () => {
    localStorage.setItem("bills-view", JSON.stringify("tree"));
    render(<BillsPage />, { wrapper: MemoryRouter });
    expect(screen.getByRole("button", { name: /^List/, pressed: true })).toBeInTheDocument();
    localStorage.removeItem("bills-view");
  });

  it("says only the name, the figure and the dated lines in «Simple»", () => {
    localStorage.setItem("density:bills", JSON.stringify("simple"));
    render(<BillsPage />, { wrapper: MemoryRouter });

    expect(document.querySelectorAll("[class*=_stripCard_]")).toHaveLength(3);
    expect(document.querySelectorAll("[class*=_stripTags_]")).toHaveLength(0);
    localStorage.removeItem("density:bills");
  });
});
