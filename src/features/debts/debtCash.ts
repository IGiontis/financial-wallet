import type { Transaction } from "../../shared/types/IndexTypes";
import { accountOf, mainAccount, realDelta, type MoneyAccount } from "../accounts/accountsUtils";
import { firestoreToDate, sameDay } from "../../shared/utils/dates";
import type { DebtCashPart, DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";
import { computeDebtStatus, isLoan, loanSplits } from "./debtsUtils";
import { DEBT_CATEGORY_ID, DEBT_INTEREST_CATEGORY_ID } from "../../shared/utils/categories";
import { round2 } from "../../shared/utils/rounding";
import { sameValues } from "../../shared/utils/sameValues";

// The money a debt moves through a card (`accountId`, "" for the main account): the sum and each repayment are transfers —
// nothing earned or spent (`isDebtTransfer`); a loan's interest is a second record, a real cost or, on money lent, income.
// Derived, never edited by hand: written under fixed ids together with the debt's own save (`commitWithDebtCash`), so it needs no reads.

/** Every transaction a debt's money is written as, ready to save. */
export interface DebtCashRecord {
  id: string;
  type: "income" | "expense";
  amount: number;
  date: Date;
  /** Absent for the main account, as on any transaction. */
  accountId?: string;
  debtId: string;
  debtPaymentId?: string;
  debtPart: DebtCashPart;
  categoryId: string;
  description: string;
  createdAt: Date;
  /** Carried from the debt or repayment written while reading the banks — see `Transaction.inReading`. */
  inReading?: boolean;
  /** What a goal's money paid of it — see `DebtPayment.fromGoalId`. */
  fromGoalId?: string;
  fromGoalName?: string;
  fromGoalAmount?: number;
}

export { DEBT_CATEGORY_ID, DEBT_INTEREST_CATEGORY_ID };

export const debtCashIds = {
  loan: (debtId: string) => `debt_${debtId}`,
  principal: (paymentId: string) => `debtpay_${paymentId}`,
  interest: (paymentId: string) => `debtint_${paymentId}`,
};

/** The ids a repayment could have written. */
export const repaymentCashIds = (paymentId: string) => [debtCashIds.principal(paymentId), debtCashIds.interest(paymentId)];

/** Every id a debt and these repayments could have written. */
export function allDebtCashIds(debtId: string, paymentIds: string[]): string[] {
  return [debtCashIds.loan(debtId), ...paymentIds.flatMap(repaymentCashIds)];
}

const asDate = (value: unknown, fallback: Date) => (value ? firestoreToDate(value as Date) : fallback);

/**
 * What a debt's money should be as transactions, and which of its possible ids should not exist — so interest that came to
 * nothing, or a card taken off, leaves nothing behind.
 */
export function debtCashRecords(debt: DebtWithStatus, now: Date = new Date()): { records: DebtCashRecord[]; remove: string[] } {
  // I borrowed: the money came into the card, repayments leave it. I lent: the other way.
  const borrowed = debt.direction === "owed_by_me";
  const out: "income" | "expense" = borrowed ? "expense" : "income";
  const description = debt.label?.trim() || debt.person;
  const records: DebtCashRecord[] = [];
  const account = (id: string | undefined) => (id ? id : undefined);

  if (debt.accountId !== undefined && debt.amount > 0) {
    records.push({
      id: debtCashIds.loan(debt.id),
      type: borrowed ? "income" : "expense",
      amount: round2(debt.amount),
      date: firestoreToDate(debt.date),
      accountId: account(debt.accountId),
      debtId: debt.id,
      debtPart: "loan",
      categoryId: DEBT_CATEGORY_ID,
      description,
      createdAt: asDate(debt.createdAt, now),
      ...(debt.inReading ? { inReading: true } : {}),
    });
  }

  // On a loan, each repayment divides into interest and what came off the debt, as the loan's page shows. Between people, all of
  // it is the debt.
  const splits = isLoan(debt) ? loanSplits(debt, now) : undefined;
  for (const payment of debt.payments) {
    if (payment.accountId === undefined) continue;
    const amount = round2(Math.abs(payment.amount));
    const interest = round2(splits?.get(payment.id)?.interest ?? 0);
    const principal = round2(amount - interest);
    const base = {
      date: firestoreToDate(payment.date),
      accountId: account(payment.accountId),
      debtId: debt.id,
      debtPaymentId: payment.id,
      description,
      createdAt: asDate(payment.createdAt, now),
      ...(payment.inReading ? { inReading: true } : {}),
    };
    // What a goal gave goes to the interest first, the only part of a repayment that is spending.
    const byGoal = Math.min(payment.fromGoalAmount ?? 0, amount);
    const ofGoal = (paid: number) => (payment.fromGoalId && paid > 0.005 ? { fromGoalId: payment.fromGoalId, fromGoalName: payment.fromGoalName, fromGoalAmount: round2(paid) } : {});
    if (principal > 0) records.push({ ...base, id: debtCashIds.principal(payment.id), type: out, amount: principal, debtPart: "principal", categoryId: DEBT_CATEGORY_ID, ...ofGoal(byGoal - Math.min(interest, byGoal)) });
    if (interest > 0) records.push({ ...base, id: debtCashIds.interest(payment.id), type: out, amount: interest, debtPart: "interest", categoryId: DEBT_INTEREST_CATEGORY_ID, ...ofGoal(Math.min(interest, byGoal)) });
  }

  const wanted = new Set(records.map((r) => r.id));
  const remove = allDebtCashIds(
    debt.id,
    debt.payments.map((p) => p.id),
  ).filter((id) => !wanted.has(id));
  return { records, remove };
}

/**
 * What repayments not saved yet will write: the whole debt worked out with them in, so the interest split is the one its page
 * shows. Only their own rows.
 */
export function repaymentCash(debt: DebtWithStatus, added: readonly DebtPayment[], now: Date = new Date()): DebtCashRecord[] {
  const fresh = new Set(added.map((payment) => payment.id));
  return debtCashRecords(computeDebtStatus(debt, [...debt.payments, ...added], now), now).records.filter((r) => r.debtPaymentId && fresh.has(r.debtPaymentId));
}

/** Of a debt's money after a change, what was not there `before` or was otherwise: the only records the change may write. */
export function changedCash(after: DebtCashRecord[], before: DebtCashRecord[]): DebtCashRecord[] {
  const had = new Map(before.map((record) => [record.id, record]));
  const told = (record: DebtCashRecord | undefined) => ({ ...record, createdAt: undefined });
  return after.filter((record) => !sameValues(told(had.get(record.id)), told(record)));
}

const DEBT_CASH_ID = /^debt(pay|int)?_/;

/**
 * Where the transactions on hand have drifted from what the debts say (a save made from an old list, a delete that was refused),
 * and the writes that put them back. No reads. Compared on side, amount,
 * card, day, part; a transaction whose debt is gone is removed, unless its money was kept (`debtKept`).
 */
export function debtCashDrift(debts: DebtWithStatus[], transactions: Pick<TransactionLike, "id" | "type" | "amount" | "accountId" | "date" | "debtId" | "debtPart" | "debtKept">[], now: Date = new Date()): { records: DebtCashRecord[]; remove: string[] } {
  // Money kept when its debt was deleted from «Αρχείο» (`debtKept`) is the
  // user's own record now: never rewritten, never removed as an orphan.
  const have = new Map(transactions.filter((tx) => DEBT_CASH_ID.test(tx.id) && !tx.debtKept).map((tx) => [tx.id, tx]));
  const records: DebtCashRecord[] = [];
  const wanted = new Set<string>();

  for (const debt of debts) {
    for (const record of debtCashRecords(debt, now).records) {
      wanted.add(record.id);
      const tx = have.get(record.id);
      const same =
        tx &&
        tx.type === record.type &&
        round2(Math.abs(tx.amount)) === record.amount &&
        (tx.accountId || undefined) === record.accountId &&
        tx.debtPart === record.debtPart &&
        sameDay(firestoreToDate(tx.date), firestoreToDate(record.date));
      if (!same) records.push(record);
    }
  }

  const remove = [...have.keys()].filter((id) => !wanted.has(id));
  return { records, remove };
}

type TransactionLike = { id: string; type: string; amount: number; accountId?: string; date: unknown; debtId?: string; debtPart?: DebtCashPart; debtKept?: boolean };

/** What deleting an OPEN debt takes off one card or cash: its records there, summed as they read in Συναλλαγές. */
export interface ErasedOnAccount {
  /** The account the records count on (`accountOf`); undefined for a deleted one's, and when the user has none at all. */
  accountId: string | undefined;
  /** What those records had put ON that account (≥ 0). */
  cameIn: number;
  /** What those records had taken OFF it (≥ 0). Kept apart from `cameIn`: a friend's
   *  goal payment writes both on the main account, and a net of 0 told the reader nothing. */
  wentOut: number;
  /** How many records go from it. */
  records: number;
}

/**
 * The money records an OPEN debt takes with it when deleted, one line per card or cash: its own, each repayment's
 * (`allDebtCashIds`) and the expense a friend's payment of a goal wrote (`extraIds`) — only those really in the list. Each counts
 * on the account the balances use (`accountOf`), by the sign of its `realDelta`, so the card's own sum agrees.
 */
export function erasedByAccount(
  debtId: string,
  paymentIds: readonly string[],
  transactions: readonly Transaction[],
  accounts: MoneyAccount[],
  extraIds: readonly string[] = [],
): ErasedOnAccount[] {
  const ids = new Set([...allDebtCashIds(debtId, [...paymentIds]), ...extraIds]);
  const main = mainAccount(accounts);
  const byAccount = new Map<string | undefined, ErasedOnAccount>();
  for (const tx of transactions) {
    if (!ids.has(tx.id)) continue;
    const accountId = accountOf(tx, accounts, main);
    const line = byAccount.get(accountId) ?? { accountId, cameIn: 0, wentOut: 0, records: 0 };
    const delta = realDelta(tx);
    if (delta >= 0) line.cameIn += delta;
    else line.wentOut -= delta;
    line.records += 1;
    byAccount.set(accountId, line);
  }
  const order = (id: string | undefined) => {
    const at = accounts.findIndex((a) => a.id === id);
    return at === -1 ? accounts.length : at;
  };
  return [...byAccount.values()].map((line) => ({ ...line, cameIn: round2(line.cameIn), wentOut: round2(line.wentOut) })).sort((a, b) => order(a.accountId) - order(b.accountId));
}
