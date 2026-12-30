import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { BillPayments } from "./BillPayments";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// Where a bill's payments are changed: a month pressed is paid or opens its payment, a row pressed is corrected or deleted.
// What a card that is short says to a correction: `accounts/refusedAtAmount`.

const NOW = new Date(2026, 9, 5, 10); // 5 October 2026
const money = (n: number) => `€${n.toFixed(2)}`;

vi.mock("../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ accounts: [], latest: undefined, transactions: [] }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

const paid = (key: string, amount = 60, extra: Partial<BillPayment> = {}) => {
  const [y, m] = key.split("-").map(Number);
  return { id: key, userId: "u", billId: "b", periodKey: key, amount, paidDate: new Date(y, m - 1, 8), transactionId: `t-${key}`, createdAt: new Date(y, m - 1, 8), ...extra } as BillPayment;
};
/** Every month from the first to the last. */
const months = (from: [number, number], count: number) => Array.from({ length: count }, (_, i) => new Date(from[0], from[1] - 1 + i, 1)).map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);

const status = (bill: Partial<Bill>, payments: BillPayment[]) =>
  computeBillStatus({ id: "b", userId: "u", name: "Water", amount: 60, categoryId: "c", frequency: "monthly", dueDay: 10, isActive: true, anchorDate: new Date(2025, 9, 1), createdAt: new Date(2025, 9, 1), updatedAt: NOW, ...bill } as Bill, payments, NOW);

const show = (bill: ReturnType<typeof status>, on: Partial<Parameters<typeof BillPayments>[0]> = {}) => {
  const none = () => {};
  render(<BillPayments bill={bill} formatCurrency={money} onClose={none} onPayPeriod={none} onEditPayment={none} onDeletePayment={none} {...on} />);
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => vi.setSystemTime(NOW));
afterAll(() => {
  vi.useRealTimers();
});

describe("a bill's payments, to be changed", () => {
  const kept = months([2025, 10], 12).map((k) => paid(k));

  it("one pressed opens to be corrected, and is deleted from there after asking", async () => {
    const onDeletePayment = vi.fn();
    show(status({}, kept), { onDeletePayment });
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    await userEvent.click(document.getElementById("payment-2026-08")!);
    expect((screen.getByRole("textbox", { name: "Amount" }) as HTMLInputElement).value).toBe("60");
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDeletePayment).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDeletePayment).toHaveBeenCalledWith(expect.objectContaining({ id: "2026-08" }));
  });

  it("a month a final bill closed has nothing of its own to press", () => {
    show(status({}, [...kept.slice(0, 10), paid("2026-08", 0, { coveredBy: "2026-09", transactionId: undefined }), paid("2026-09", 90, { covers: ["2026-08"] })]));
    expect(document.getElementById("payment-2026-08")!.tagName).toBe("DIV");
    expect(document.getElementById("payment-2026-09")!.tagName).toBe("BUTTON");
  });

  it("among its payments, a paid one brings its payment and an unpaid one is paid", async () => {
    const onPayPeriod = vi.fn();
    const bill = status({}, months([2025, 10], 12).map((k) => paid(k)));
    show(bill, { onPayPeriod });
    await userEvent.click(screen.getByRole("button", { name: /^Oct 2026/ }));
    expect(onPayPeriod).toHaveBeenCalledExactlyOnceWith(bill, expect.objectContaining({ periodKey: "2026-10" }));
    expect(document.getElementById("payment-2026-02")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Feb 2026/ }));
    expect(document.getElementById("payment-2026-02")!.querySelector("input")).not.toBeNull();
  });

  it("a corrected amount says that alone, and nothing is saved while nothing changed", async () => {
    const onEditPayment = vi.fn();
    show(status({}, kept), { onEditPayment });
    await userEvent.click(document.getElementById("payment-2026-09")!);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    const amount = screen.getByRole("textbox", { name: "Amount" });
    await userEvent.clear(amount);
    await userEvent.type(amount, "64.5");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onEditPayment).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "2026-09" }), { amount: 64.5, paidDate: undefined });
  });
});
