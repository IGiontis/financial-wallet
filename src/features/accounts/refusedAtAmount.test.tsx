import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import MarkPaidModal from "../bills/MarkPaidModal";
import RepaymentWizard from "../debts/RepaymentWizard";
import BillDetailModal from "../bills/BillDetailModal";
import { DebtPayments } from "../debts/DebtPayments";
import TransferWizard from "../transactions/components/TransferWizard";
import { computeBillStatus } from "../bills/billsUtils";
import type { Bill, BillPayment, DebtWithStatus, Transaction } from "../../shared/types/IndexTypes";

// More than the card holds never leaves the amount step (rule 22): the form
// goes on only with an amount the card has, or once its balance is updated.

const card = vi.hoisted(() => ({ holds: 5832.98, records: [] as unknown[], at: new Date(2026, 9, 12), seen: 0, screens: new Set<() => void>() }));
vi.mock("./useMoneyAccounts", async () => {
  const { useSyncExternalStore } = await import("react");
  const accounts = [
    { id: "eb", name: "Eurobank", kind: "bank", main: true },
    { id: "rev", name: "Revolut", kind: "bank" },
  ];
  const watch = (tell: () => void) => {
    card.screens.add(tell);
    return () => void card.screens.delete(tell);
  };
  const setCheckIns = (add: (prev: unknown[]) => { at: string; amounts: Record<string, number> }[]) => {
    const written = add([])[0];
    card.holds = written.amounts.eb;
    card.at = new Date(written.at);
    card.seen++;
    card.screens.forEach((tell) => tell());
  };
  return {
    useAccountList: () => accounts,
    useMoneyAccounts: () => {
      useSyncExternalStore(watch, () => card.seen);
      return { accounts, latest: { at: card.at, checkIn: { id: "c", at: card.at.toISOString(), amounts: { eb: card.holds, rev: 0 } } }, transactions: card.records, setCheckIns, isLoading: false };
    },
  };
});
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
const repay = vi.hoisted(() => vi.fn());
vi.mock("../debts/useDebts", () => ({
  useRecordRepayment: () => ({ mutateAsync: async (vars: unknown) => void repay(vars) }),
  useUpdateRepayment: () => ({ mutateAsync: async (vars: unknown) => void repay(vars) }),
  useDeleteRepayment: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("../transactions/hooks/useTransfers", () => ({ useSaveTransfer: () => ({ mutateAsync: async (vars: unknown) => void repay(vars) }) }));
vi.mock("../../firebase/firestore", () => ({ newDocId: () => "T1" }));

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  card.holds = 5832.98;
  card.records = [];
  card.at = new Date(2026, 9, 12);
  repay.mockClear();
});

const eurobank = () => userEvent.click(screen.getByRole("button", { name: /^Eurobank/ }));
/** Past the card and the day, to the amount. */
const toAmount = async () => {
  await eurobank();
  await next();
  await next();
};
const next = () => userEvent.click(screen.getByRole("button", { name: /Next/ }));
const amount = () => screen.queryByPlaceholderText("0,00");
const debt = (direction: "owed_by_me" | "owed_to_me") =>
  ({ id: "d1", userId: "u", person: "Nikos", direction, amount: 5905.23, date: new Date(2026, 7, 1), payments: [], paid: 0, remaining: 5905.23, isSettled: false }) as unknown as DebtWithStatus;
const wizard = (direction: "owed_by_me" | "owed_to_me") => <RepaymentWizard debt={debt(direction)} suggested={5905.23} formatCurrency={(n) => `€${n.toFixed(2)}`} onClose={() => {}} />;

describe("paying a debt back", () => {
  it("stays on the amount while the card is short, and goes on once its balance is updated", async () => {
    const { rerender } = render(wizard("owed_by_me"));
    await userEvent.click(screen.getByRole("radio", { name: /^Yes,/ }));
    await toAmount();
    // 5,905.23 − 5,832.98 = 72.25
    expect(screen.getByRole("dialog")).toHaveTextContent("€72.25");
    await next();
    expect(amount()).toBeInTheDocument();
    // Nor by the rail.
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(i18n.t("debts.wizard.stepShort4")) }));
    expect(amount()).toBeInTheDocument();
    expect(repay).not.toHaveBeenCalled();

    card.holds = 6000;
    rerender(wizard("owed_by_me"));
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repay).toHaveBeenCalledWith(expect.objectContaining({ amount: 5905.23, accountId: "eb" }));
  });

  it("money coming back to me takes nothing out: never held", async () => {
    render(wizard("owed_to_me"));
    await userEvent.click(screen.getByRole("radio", { name: /^Yes,/ }));
    await toAmount();
    await next();
    expect(amount()).toBeNull();
  });
});

describe("«Update balance», without leaving the payment", () => {
  const openStep = async () => {
    render(wizard("owed_by_me"));
    await userEvent.click(screen.getByRole("radio", { name: /^Yes,/ }));
    await toAmount();
    await userEvent.click(screen.getByRole("button", { name: "Update balance" }));
    return within(screen.getByRole("group", { name: "Update balance" }));
  };
  const shows = (step: ReturnType<typeof within>, figure: string) => userEvent.type(step.getByLabelText(/^What does the bank show now/), figure);

  it("already left: what the bank shows is what stays, and the payment goes on with everything typed", async () => {
    const step = await openStep();
    expect(step.getByText("Balance · Eurobank")).toBeInTheDocument();
    await shows(step, "120");
    expect(step.getByText("Will be left").parentElement).toHaveTextContent("€120.00");
    await userEvent.click(step.getByRole("button", { name: "Update" }));

    expect(screen.queryByRole("group", { name: "Update balance" })).toBeNull();
    // 120 + the 5,905.23 about to be taken off.
    expect(card.holds).toBe(6025.23);
    expect(amount()).toHaveValue("5905.23");
    expect(repay).not.toHaveBeenCalled();
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repay).toHaveBeenCalledWith(expect.objectContaining({ amount: 5905.23, accountId: "eb" }));
  });

  it("not left yet, and the bank has less than it: refused there too, nothing written", async () => {
    const step = await openStep();
    await userEvent.click(step.getByRole("radio", { name: "No" }));
    await shows(step, "5900");
    expect(step.getByRole("alert")).toHaveTextContent("€5.23");
    await userEvent.click(step.getByRole("button", { name: "Update" }));
    expect(card.holds).toBe(5832.98);
  });

  it("an empty field says what it needs; Back and Escape return to the payment, not out of it", async () => {
    const step = await openStep();
    await userEvent.click(step.getByRole("button", { name: "Update" }));
    expect(step.getByText("Type the amount you see now.")).toBeInTheDocument();
    await userEvent.click(step.getByRole("button", { name: /Back/ }));
    expect(screen.queryByRole("group", { name: "Update balance" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Update balance" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Update balance" })).toBeNull();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(amount()).toHaveValue("5905.23");
  });
});

describe("paying a bill", () => {
  it("stays on the amount while the card is short, and goes on with one it has", async () => {
    card.holds = 30;
    const onConfirm = vi.fn();
    const bill = { id: "b", userId: "u", name: "Power", amount: 50, categoryId: "c", frequency: "monthly", dueDay: 1, isActive: true, createdAt: new Date(2026, 0, 1) } as unknown as Bill;
    render(<MarkPaidModal bill={computeBillStatus(bill, [], new Date())} isSaving={false} onClose={() => {}} onConfirm={onConfirm} />);
    await toAmount();
    await next();
    expect(screen.getByRole("dialog")).toHaveTextContent("€20.00");
    expect(amount()).toBeInTheDocument();

    await userEvent.clear(amount()!);
    await userEvent.type(amount()!, "30");
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Mark as paid" }));
    expect(onConfirm.mock.calls[0][0]).toBe(30);
  });
});

// Written since the reading: 200 out of the 300 it said, so 100 is left on the card.
const PAID = new Date(2026, 9, 13);
const expense = { id: "t1", userId: "u", type: "expense", amount: 200, accountId: "eb", date: PAID, createdAt: PAID } as unknown as Transaction;
const typeAmount = async (figure: string) => {
  await userEvent.clear(screen.getByLabelText("Amount"));
  await userEvent.type(screen.getByLabelText("Amount"), figure);
};

describe("correcting money that already left", () => {
  beforeEach(() => {
    card.holds = 300;
    card.records = [expense];
  });

  it("a debt's payment: the difference is asked, and refused past what the card has", async () => {
    const payment = { id: "p1", userId: "u", debtId: "d1", amount: 200, date: PAID, accountId: "eb", createdAt: PAID };
    render(<DebtPayments debt={{ ...debt("owed_by_me"), payments: [payment] }} formatCurrency={(n) => `€${n.toFixed(2)}`} locale="en" />);
    await userEvent.click(screen.getByRole("button", { name: /€200\.00/ }));
    await typeAmount("301");
    expect(screen.getByText(/€1\.00/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repay).not.toHaveBeenCalled();
    await typeAmount("300");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(repay).toHaveBeenCalledWith(expect.objectContaining({ paymentId: "p1", amount: 300 }));
  });

  it("a bill's payment, the same", async () => {
    const bill = { id: "b", userId: "u", name: "Power", amount: 200, categoryId: "c", frequency: "monthly", dueDay: 1, isActive: true, createdAt: new Date(2026, 9, 1) } as unknown as Bill;
    const payment = { id: "p1", userId: "u", billId: "b", periodKey: "2026-10", amount: 200, paidDate: PAID, transactionId: "t1", createdAt: PAID } as BillPayment;
    const onEditPayment = vi.fn();
    const none = () => {};
    render(
      <BillDetailModal bill={computeBillStatus(bill, [payment], new Date(2026, 9, 14))} categoryLabel="Power" formatCurrency={(n) => `€${n.toFixed(2)}`} isBusy={false}
        onClose={none} onMarkPaid={none} onUndoPayment={none} onEditPayment={onEditPayment} onDeletePayment={none} onPayPeriod={none} onSettleOverdue={none} onEdit={none} onDelete={none} onToggle={none} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await typeAmount("301");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await typeAmount("300");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onEditPayment).toHaveBeenCalledWith(payment, expect.objectContaining({ amount: 300 }));
  });

  it("a transfer's correction points at the balance page instead: updating one side would freeze the other", async () => {
    render(<TransferWizard initial={{ id: "T0", from: "eb", to: "rev", amount: 200, date: PAID, createdAt: PAID }} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /^3/ }));
    await typeAmount("301");
    expect(screen.getByText(/update the card's balance first/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update balance" })).toBeNull();
  });

  it("a transfer: a new note on 200 is not refused because only 100 is left", async () => {
    render(<TransferWizard initial={{ id: "T0", from: "eb", to: "rev", amount: 200, date: PAID, createdAt: PAID }} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /^3/ }));
    await userEvent.type(screen.getByLabelText(/^Note/), "rent");
    await next();
    await userEvent.click(screen.getByRole("button", { name: /Confirm/ }));
    expect(repay).toHaveBeenCalledTimes(1);
  });
});
