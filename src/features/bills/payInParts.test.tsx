import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import MarkPaidModal from "./MarkPaidModal";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// Paying a bill in instalments: the part handed over to be saved is the first one still owed of the period it is filed under,
// whichever way that period was reached. A wrong part leaves the right one owed, and one paid twice.

vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../accounts/useMoneyAccounts", () => ({
  useAccountList: () => [{ id: "alpha", name: "Alpha Bank", kind: "bank", main: true }],
  useMoneyAccounts: () => ({ accounts: [{ id: "alpha", name: "Alpha Bank", kind: "bank", main: true }], latest: undefined, transactions: [], checkIns: [], setCheckIns: vi.fn(), readings: [], isLoading: false }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR", symbol: "€" }),
}));

const NOW = new Date(2026, 11, 2, 12);
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => vi.setSystemTime(NOW));
afterAll(() => vi.useRealTimers());

/** €100 every month, in three parts: 33.33 · 33.33 · 33.34. */
const BILL = { id: "b", userId: "u", name: "Course", amount: 100, categoryId: "c", frequency: "monthly", dueDay: 28, installmentCount: 3, installmentIntervalMonths: 1, isActive: true, anchorDate: new Date(2026, 11, 1), createdAt: new Date(2026, 11, 1), updatedAt: NOW } as Bill;
const SHARES = [33.33, 33.33, 33.34];
const part = (periodKey: string, installmentIndex: number) =>
  ({ id: `${periodKey}-${installmentIndex}`, userId: "u", billId: "b", periodKey, installmentIndex, amount: SHARES[installmentIndex], paidDate: NOW, createdAt: NOW, transactionId: `t-${periodKey}-${installmentIndex}` }) as BillPayment;
const whole = (periodKey: string) => SHARES.map((_, i) => part(periodKey, i));

const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const amount = () => (screen.getByPlaceholderText("0,00") as HTMLInputElement).value;
const open = (payments: BillPayment[], preset: { presetPeriodKey?: string; presetInstallmentIndex?: number } = {}) => {
  const onConfirm = vi.fn();
  render(<MarkPaidModal bill={computeBillStatus(BILL, payments, NOW)} isSaving={false} {...preset} onClose={() => {}} onConfirm={onConfirm} />);
  return onConfirm;
};
const saved = (onConfirm: ReturnType<typeof vi.fn>) => {
  const [total, , periodKey, installmentIndex] = onConfirm.mock.calls[0];
  return { total, periodKey, installmentIndex };
};
const choose = async (period: RegExp) => {
  await userEvent.click(screen.getByRole("combobox"));
  await userEvent.click(screen.getByRole("option", { name: period }));
};

describe("a bill in instalments", () => {
  it("another period asks for ITS first unpaid part, at that part's own figure", async () => {
    // Two parts of December are in: it opens on the third. January has none.
    const onConfirm = open([part("2026-12", 0), part("2026-12", 1)]);
    await press(/^Next/);
    await choose(/Jan.*2027/);
    await press(/^Next/);
    expect(amount()).toBe("33.33");
    expect(screen.getByRole("dialog")).toHaveTextContent(/1 of 3/);
    await press(/^Next/);
    await press("Mark as paid");
    expect(saved(onConfirm)).toEqual({ total: 33.33, periodKey: "2027-01", installmentIndex: 0 });
  });

  it("back to the first period: its own part again", async () => {
    const onConfirm = open([part("2026-12", 0), part("2026-12", 1)]);
    await press(/^Next/);
    await choose(/Jan.*2027/);
    await choose(/Dec.*2026/);
    await press(/^Next/);
    expect(amount()).toBe("33.34");
    await press(/^Next/);
    await press("Mark as paid");
    expect(saved(onConfirm)).toEqual({ total: 33.34, periodKey: "2026-12", installmentIndex: 2 });
  });

  it("a part pressed on the year grid stays the one that is paid", async () => {
    const onConfirm = open([], { presetPeriodKey: "2026-12", presetInstallmentIndex: 1 });
    await press(/^Next/);
    await press(/^Next/);
    await press(/^Next/);
    await press("Mark as paid");
    expect(saved(onConfirm)).toEqual({ total: 33.33, periodKey: "2026-12", installmentIndex: 1 });
  });

  it("the four nearest periods all paid: it opens on the fifth, never on a part already paid", async () => {
    const onConfirm = open(["2026-12", "2027-01", "2027-02", "2027-03"].flatMap(whole));
    await press(/^Next/);
    expect(screen.getByRole("combobox")).toHaveTextContent(/Apr/);
    await press(/^Next/);
    await press(/^Next/);
    await press("Mark as paid");
    expect(saved(onConfirm)).toEqual({ total: 33.33, periodKey: "2027-04", installmentIndex: 0 });
  });
});
