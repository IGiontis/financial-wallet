import { describe, it, expect } from "vitest";
import type { Debt, DebtPayment, Transaction } from "../../shared/types/IndexTypes";
import type { MoneyAccount } from "../accounts/accountsUtils";
import { computeDebtStatus } from "./debtsUtils";
import { debtCashRecords, erasedByAccount } from "./debtCash";

// Deleting an OPEN debt takes its money records with it (owner, 2026-11-17),
// and the question says so first, with the amounts per card (R05). Every figure
// here is reconciled a second way: by hand in the comment, and by summing the
// records' own type and amount, not through the function's own route.

const JAN = new Date(2026, 0, 10);
const FEB = new Date(2026, 1, 10);
const MAR = new Date(2026, 2, 10);
const ACCOUNTS: MoneyAccount[] = [
  { id: "eurobank", name: "Eurobank", kind: "bank" },
  { id: "revolut", name: "Revolut", kind: "bank" },
  { id: "cash", name: "Μετρητά", kind: "cash" },
] as MoneyAccount[];

const debt = (over: Partial<Debt> = {}): Debt =>
  ({ id: "d1", userId: "u", person: "Νίκος", direction: "owed_by_me", amount: 1000, date: JAN, createdAt: JAN, updatedAt: JAN, ...over }) as Debt;
const pay = (id: string, amount: number, date: Date, accountId?: string): DebtPayment => ({ id, userId: "u", debtId: "d1", amount, date, createdAt: date, ...(accountId !== undefined ? { accountId } : {}) });
const asTx = (r: ReturnType<typeof debtCashRecords>["records"][number]) => ({ ...r, userId: "u", updatedAt: r.createdAt }) as Transaction;
const signed = (tx: Transaction) => (tx.type === "income" ? tx.amount : -tx.amount);

/** Borrowed 1.000 into Revolut; paid back 300 from Revolut and 200 in cash. */
function scene() {
  const payments = [pay("p1", 300, FEB, "revolut"), pay("p2", 200, MAR, "cash")];
  const status = computeDebtStatus(debt({ accountId: "revolut" }), payments, new Date(2026, 9, 7));
  const records = debtCashRecords(status).records.map(asTx);
  const other = { id: "t-coffee", userId: "u", type: "expense", amount: 3.5, accountId: "revolut", date: FEB, categoryId: "food", description: "Καφές", createdAt: FEB, updatedAt: FEB } as Transaction;
  return { status, records, transactions: [...records, other] };
}

describe("what deleting an open debt takes off each card", () => {
  it("one line per card, in the accounts' order, with its records' own sum", () => {
    const { status, transactions } = scene();
    const lines = erasedByAccount(status.id, status.payments.map((p) => p.id), transactions, ACCOUNTS);
    // By hand: Revolut had 1.000 come in and 300 go back out (2 records); cash 200 out (1 record).
    expect(lines).toEqual([
      { accountId: "revolut", cameIn: 1000, wentOut: 300, records: 2 },
      { accountId: "cash", cameIn: 0, wentOut: 200, records: 1 },
    ]);
  });

  it("agrees with the records summed by their own type and amount", () => {
    const { status, records, transactions } = scene();
    const lines = erasedByAccount(status.id, status.payments.map((p) => p.id), transactions, ACCOUNTS);
    for (const line of lines) {
      const own = records.filter((tx) => tx.accountId === line.accountId);
      expect(line.records).toBe(own.length);
      expect(line.cameIn).toBeCloseTo(own.filter((tx) => tx.type === "income").reduce((sum, tx) => sum + tx.amount, 0), 2);
      expect(line.wentOut).toBeCloseTo(own.filter((tx) => tx.type === "expense").reduce((sum, tx) => sum + tx.amount, 0), 2);
      expect(line.cameIn - line.wentOut).toBeCloseTo(own.reduce((sum, tx) => sum + signed(tx), 0), 2);
    }
    // And all together: 1.000 − 300 − 200 = 500, the debt's money still on the cards.
    expect(lines.reduce((sum, l) => sum + l.cameIn - l.wentOut, 0)).toBe(500);
  });

  it("never counts a record that is not the debt's — the coffee on Revolut stays out", () => {
    const { status, transactions } = scene();
    const lines = erasedByAccount(status.id, status.payments.map((p) => p.id), transactions, ACCOUNTS);
    expect(lines.reduce((n, l) => n + l.records, 0)).toBe(3);
  });

  it("puts a record that names no card on the main account, as the balances do", () => {
    const status = computeDebtStatus(debt({ accountId: "" }), [], new Date(2026, 9, 7));
    const records = debtCashRecords(status).records.map(asTx);
    expect(records[0].accountId).toBeUndefined();
    // No account marked main: the first bank — Eurobank — takes it.
    expect(erasedByAccount("d1", [], records, ACCOUNTS)).toEqual([{ accountId: "eurobank", cameIn: 1000, wentOut: 0, records: 1 }]);
  });

  it("a friend's payment of a goal: in and out on the main account, both said — never a bare 0,00", () => {
    // As the app writes it (`coveredFundingVars`): the loan on the main account (accountId ""),
    // the goal's expense naming no account — both land on the main one, Eurobank.
    const status = computeDebtStatus(debt({ amount: 550, accountId: "", forGoalId: "g1" }), [], new Date(2026, 9, 7));
    const loan = debtCashRecords(status).records.map(asTx);
    const goalExpense = { id: "t-goal", userId: "u", type: "expense", amount: 550, date: FEB, categoryId: "clothes", description: "Παπούτσια", createdAt: FEB, updatedAt: FEB } as Transaction;
    const lines = erasedByAccount("d1", [], [...loan, goalExpense], ACCOUNTS, ["t-goal"]);
    // By hand: 550 came in (the loan), 550 went out (the expense); net 0, two records.
    expect(lines).toEqual([{ accountId: "eurobank", cameIn: 550, wentOut: 550, records: 2 }]);
  });

  it("counts a loan's interest records too", () => {
    // 1.000 borrowed into Revolut at 7% for 12 months; one repayment of 100 from Revolut.
    const loanDebt = debt({ accountId: "revolut", interestRate: 7, termMonths: 12 });
    const status = computeDebtStatus(loanDebt, [pay("p1", 100, FEB, "revolut")], new Date(2026, 9, 7));
    const records = debtCashRecords(status).records.map(asTx);
    const interest = records.filter((r) => r.id.startsWith("debtint_"));
    expect(interest).toHaveLength(1);
    const [line] = erasedByAccount("d1", ["p1"], records, ACCOUNTS);
    // Everything that left Revolut for the repayment — principal AND interest — is the 100 paid.
    expect(line).toEqual({ accountId: "revolut", cameIn: 1000, wentOut: 100, records: 3 });
  });

  it("has nothing to say for a debt that moved no money", () => {
    const status = computeDebtStatus(debt(), [], new Date(2026, 9, 7));
    expect(debtCashRecords(status).records).toHaveLength(0);
    expect(erasedByAccount("d1", [], [], ACCOUNTS)).toEqual([]);
  });
});
