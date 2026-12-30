import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import BillsPage from "./BillsPage";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";

// A bill paid for many periods at once: how far it is paid on the card, one row in the history, and the one payment behind
// every month, corrected, undone or deleted whole, whichever month it is reached from.

const NOW = new Date(2026, 11, 25, 12);
const PAID_ON = new Date(2026, 11, 25);
const RENT = { id: "rent", userId: "u1", name: "Rent", amount: 500, categoryId: "c1", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: new Date(2026, 11, 1), createdAt: new Date(2026, 11, 1), updatedAt: new Date(2026, 11, 1) } as Bill;
const KEYS = ["2026-12", ...Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}`)];
/** December 2026 to December 2027 for 6.500. */
const YEAR: BillPayment[] = KEYS.map((periodKey, i) => ({
  id: i === 12 ? "pre" : `c${i}`,
  userId: "u1",
  billId: "rent",
  periodKey,
  amount: i === 12 ? 6500 : 0,
  paidDate: PAID_ON,
  createdAt: PAID_ON,
  together: true,
  ...(i === 12 ? { transactionId: "tx", covers: KEYS.slice(0, 12).map((_, n) => `c${n}`) } : { coveredBy: "pre" }),
}));

const page = vi.hoisted(() => ({
  bills: [] as BillWithStatus[],
  clear: vi.fn(),
  undo: vi.fn(),
  paid: vi.fn(),
  idle: () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false }),
}));
vi.mock("../layout/SectionTabs", () => ({ SectionTabs: () => null }));
vi.mock("./useBills", () => {
  const told = (tell: (vars: unknown) => void) => ({ ...page.idle(), mutateAsync: async (vars: unknown) => tell(vars) });
  return {
    useBills: () => ({ data: page.bills, isLoading: false, isError: false }),
    useCreateBill: () => page.idle(),
    useUpdateBill: () => page.idle(),
    useDeleteBill: () => page.idle(),
    useMarkBillPaid: () => told(page.paid),
    useUnmarkBillPaid: () => told(page.undo),
    useUpdateBillPayment: () => page.idle(),
    useSettleOverdue: () => page.idle(),
    useClearBill: () => told(page.clear),
  };
});
vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }), useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("../incomes/useSalaryIncome", () => ({ useSalaryIncome: () => ({ monthly: 0, thisMonth: undefined, isLoading: false }) }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ accounts: [], latest: undefined, transactions: [] }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView = () => {};
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  page.bills = [computeBillStatus(RENT, YEAR, NOW)];
  for (const spy of [page.clear, page.undo, page.paid]) spy.mockClear();
});
afterAll(() => {
  vi.useRealTimers();
  localStorage.clear();
});

const card = () => [...document.querySelectorAll("[class*=_stripCard_]")].find((el) => el.textContent?.includes("Rent")) as HTMLElement;
const openBill = async () => {
  render(<BillsPage view="all" />, { wrapper: MemoryRouter });
  await userEvent.click(card());
  return screen.findByRole("dialog");
};

const toActions = (dialog: HTMLElement) => userEvent.click(within(dialog).getByRole("button", { name: "Actions" }));
const toPayments = async (dialog: HTMLElement) => {
  await toActions(dialog);
  await userEvent.click(within(dialog).getByRole("button", { name: "Payments" }));
};

describe("a bill paid for thirteen months at once", () => {
  it("on its card: how far it is paid, what was paid and for how long, and the next one with its year", () => {
    render(<BillsPage view="all" />, { wrapper: MemoryRouter });
    expect(card()).toHaveTextContent("Paid through Dec 2027");
    expect(card()).toHaveTextContent("€6500.00for 13 months");
    expect(card()).toHaveTextContent("Coming · 2028");
    // This month's own share: 6.500 / 13.
    expect(card().querySelector("[class*=_stripCardHead_]")).toHaveTextContent("€500.00");
  });

  it("in its window: one payment that names its months, never the word of a clearing", async () => {
    const dialog = await openBill();
    expect(dialog).toHaveTextContent("€6500.00 for 13 months");
    expect(dialog).toHaveTextContent("Paid through Dec 2027");
    expect(dialog).toHaveTextContent("for 13 months: Dec 2026 – Dec 2027");
    expect(dialog.querySelectorAll("[id^=payment-]")).toHaveLength(1);
    expect(dialog.textContent).not.toMatch(/final bill|clearing/i);
  });

  it("a month pressed on the calendar opens the payment behind it, at its whole amount", async () => {
    const dialog = await openBill();
    await toPayments(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "All years" }));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Mar 2027/ }));
    expect((within(dialog).getByRole("textbox", { name: "Amount" }) as HTMLInputElement).value).toBe("6500");
  });

  it("deleted from the history: says every month that opens again, and takes the rows with it", async () => {
    const dialog = await openBill();
    const press = () => userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await toPayments(dialog);
    await userEvent.click(dialog.querySelector("#payment-pre")!);
    await press();
    expect(dialog).toHaveTextContent("Its expense goes too, and these are unpaid again: Dec 2026 – Dec 2027.");
    await press();
    expect(page.undo).toHaveBeenCalledWith({ paymentId: "pre", transactionId: "tx", covers: KEYS.slice(0, 12).map((_, n) => `c${n}`) });
  });

  it("undone from this month, whose own row holds no money: the whole payment, at its amount", async () => {
    const dialog = await openBill();
    await toActions(dialog);
    const undo = within(dialog).getByRole("button", { name: "Undo payment" });
    expect(undo).toHaveAccessibleDescription("Unpaid again, and its expense goes too");
    await userEvent.click(undo);
    const ask = (await screen.findByText("Undo payment?")).closest("[role=dialog]") as HTMLElement;
    expect(ask).toHaveTextContent("€6500.00");
    expect(ask).toHaveTextContent("these will be unpaid again: Dec 2026 – Dec 2027");
    await userEvent.click(within(ask).getByRole("button", { name: "Undo payment" }));
    expect(page.undo).toHaveBeenCalledWith(expect.objectContaining({ paymentId: "pre", transactionId: "tx" }));
  });

  it("with no connection it is neither deleted nor undone, and both say why", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const why = i18n.t("common.offlineDelete");
    try {
      const dialog = await openBill();
      const last = () => within(dialog).getByRole("button", { name: "Delete" });
      await toPayments(dialog);
      await userEvent.click(dialog.querySelector("#payment-pre")!);
      await userEvent.click(last());
      expect(dialog.querySelector("#payment-pre")).toHaveTextContent(why);
      expect(last()).toBeDisabled();
      await userEvent.click(within(dialog).getByRole("button", { name: "Back" }));
      await userEvent.click(within(dialog).getByRole("button", { name: "Undo payment" }));
      const ask = (await screen.findByText("Undo payment?")).closest("[role=dialog]") as HTMLElement;
      expect(ask).toHaveTextContent(why);
      expect(within(ask).getByRole("button", { name: "Undo payment" })).toBeDisabled();
      expect(page.undo).not.toHaveBeenCalled();
    } finally {
      online.mockRestore();
    }
  });
});

describe("saving it from the page", () => {
  const pay = async (length: string) => {
    page.bills = [computeBillStatus(RENT, [], new Date(2026, 11, 1))];
    const dialog = await openBill();
    await userEvent.click(within(dialog).getByRole("button", { name: "Pay" }));
    const form = await screen.findByRole("dialog");
    const next = () => userEvent.click(within(form).getByRole("button", { name: /^Next/ }));
    await next();
    await next();
    await userEvent.click(within(form).getByRole("button", { name: length }));
    await next();
    await next();
    await userEvent.click(within(form).getByRole("button", { name: "Mark as paid" }));
  };

  it("many months are one write marked as paid together", async () => {
    await pay("3 months");
    expect(page.paid).not.toHaveBeenCalled();
    expect(page.clear).toHaveBeenCalledTimes(1);
    expect(page.clear.mock.calls[0][0]).toMatchObject({ periodKeys: ["2026-12", "2027-01", "2027-02"], amount: 1500, together: true });
  });

  it("one month is the ordinary payment", async () => {
    await pay("1 month");
    expect(page.clear).not.toHaveBeenCalled();
    expect(page.paid.mock.calls[0][0]).toMatchObject({ periodKey: "2026-12", paidAmount: 500 });
  });
});
