import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import BillsPage from "./BillsPage";
import { stripCard } from "./billStrip";
import { billAsks, computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";

// €25.50 of water every two months, due on 15 December with 30 more days to pay it. On 30 December its day has gone by and it is
// not late: the card, its chip and its window all say it waits, and until when.

const NOW = new Date(2026, 11, 30, 10);
const KEPT = ["2026-02", "2026-04", "2026-06", "2026-08", "2026-10"];

const water = (now: Date, extra: Partial<Bill> = {}, keys = KEPT): BillWithStatus =>
  computeBillStatus(
    { id: "water", userId: "u1", name: "Water", amount: 25.5, categoryId: "c1", frequency: "monthly", intervalCount: 2, dueDay: 15, graceDays: 30, isActive: true, anchorDate: new Date(2026, 1, 15), createdAt: new Date(2026, 1, 1), updatedAt: new Date(2026, 1, 1), ...extra } as Bill,
    keys.map((key) => ({ id: `water-${key}`, userId: "u1", billId: "water", periodKey: key, amount: 25.5, paidDate: new Date(2026, Number(key.slice(5)) - 1, 16), createdAt: new Date(2026, 1, 1) }) as BillPayment),
    now,
  );

const page = vi.hoisted(() => ({ bills: [] as BillWithStatus[], idle: () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false }) }));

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
vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }), useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("../incomes/useSalaryIncome", () => ({ useSalaryIncome: () => ({ monthly: 0, thisMonth: undefined, isLoading: false }) }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ accounts: [], latest: undefined, transactions: [] }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

const at = (now: Date, extra?: Partial<Bill>) => {
  vi.setSystemTime(now);
  page.bills = [water(now, extra)];
  render(<BillsPage />, { wrapper: MemoryRouter });
};
const card = () => document.querySelector("[class*=_stripTags_]")!.closest("[role=button]") as HTMLElement;
const chip = () => document.querySelector("[class*=_stripTags_]")!.children[0];
const line = () => card().querySelector("[class*=_stripRow_]")!;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => localStorage.setItem("density:bills", JSON.stringify("normal")));
afterAll(() => {
  vi.useRealTimers();
});

describe("a bill past its day, inside its grace days", () => {
  it("the card says it waits to be paid and until when, beside the day it fell due", () => {
    at(NOW);
    expect(line()).toHaveTextContent("15DecWaiting to be paid · €25.50You have until 14 Jan");
    expect(line().querySelector("[class*=_stripDayWaiting_]")).not.toBeNull();
    // 1 day of December and 14 of January.
    expect(chip()).toHaveTextContent(`${1 + 14} days left`);
    // Neither the card's foot nor its line says it is still coming.
    expect(card()).not.toHaveTextContent("Coming");
    expect(card()).not.toHaveTextContent("in 15 days");
  });

  it("its window says the same", async () => {
    at(NOW);
    await userEvent.click(card());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Waiting to be paid · You have until 14 Jan 2027/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Fell due 15 Dec 2026/)).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent("Not paid this period");
  });

  it("on the day it falls due the window says today, and until when", async () => {
    at(new Date(2026, 11, 15, 10));
    await userEvent.click(card());
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("You have until 14 Jan 2027");
    expect(dialog).toHaveTextContent("Due today");
    expect(dialog).not.toHaveTextContent("Fell due");
  });

  it("a monthly one's window gives the last day to pay, not the day gone by as its next", async () => {
    vi.setSystemTime(NOW);
    page.bills = [water(NOW, { intervalCount: 1 }, ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"])];
    render(<BillsPage />, { wrapper: MemoryRouter });
    await userEvent.click(card());
    const label = within(await screen.findByRole("dialog")).getByText("Grace until");
    expect(label.parentElement).toHaveTextContent("14 Jan 2027");
  });

  it("on the last day it says so; the day after, it is late", () => {
    at(new Date(2027, 0, 14, 10));
    expect(chip()).toHaveTextContent("last day");
    const after = new Date(2027, 0, 15, 10);
    expect(billAsks(water(after), after)).toBe("late");
  });

  it("before its day, and with no grace days, nothing changes", () => {
    const kind = (now: Date, extra?: Partial<Bill>) => stripCard(water(now, extra), "outstanding", now).lines.map((l) => [l.kind, l.until]);
    expect(kind(new Date(2026, 11, 14, 10))).toEqual([["next", undefined]]);
    expect(kind(new Date(2026, 11, 15, 0, 1))).toEqual([["waiting", new Date(2027, 0, 14)]]);
    expect(kind(new Date(2026, 11, 15, 10), { graceDays: 0 })).toEqual([["next", undefined]]);
  });

  it("the menu's number has it from the day it falls due", () => {
    const asks = (day: number) => billAsks(water(new Date(2026, 11, day, 10)), new Date(2026, 11, day, 10));
    expect([14, 15, 16, 30].map(asks)).toEqual([undefined, "soon", "soon", "soon"]);
  });
});
