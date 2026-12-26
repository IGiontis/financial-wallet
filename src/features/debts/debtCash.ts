import type { Transaction } from "../../shared/types/IndexTypes";
import { accountOf, mainAccount, realDelta, type MoneyAccount } from "../accounts/accountsUtils";
import { firestoreToDate, sameDay } from "../../shared/utils/dates";
import type { DebtCashPart, DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";
import { computeDebtStatus, isLoan, loanSplits } from "./debtsUtils";
import { DEBT_CATEGORY_ID, DEBT_INTEREST_CATEGORY_ID } from "../../shared/utils/categories";
import { round2 } from "../../shared/utils/rounding";

// The money a debt moves through a card, as the transactions it writes.
//
// A debt that names where its money went (`accountId`, "" for the main
// account) writes one transaction for the sum borrowed or lent, and each
// repayment that names one writes its own: the part that came off the debt,
// and on a loan with interest, the interest as a second record. The first two
// are transfers — a card goes up or down, nothing is earned or spent (see
// `isDebtTransfer`); the interest is a real cost, or on money lent, income.
//
// Derived, never edited by hand: every write to a debt or a repayment ends
// with `syncDebtCash`, which makes the transactions match this list. Their ids
// are fixed by what they stand for, so keeping them in step needs no reads —
// the same ids are simply written again, and the ones no longer wanted deleted.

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

/** Every id a debt and these repayments could have written — the ones to clear on delete. */
export function allDebtCashIds(debtId: string, paymentIds: string[]): string[] {
  return [debtCashIds.loan(debtId), ...paymentIds.flatMap((id) => [debtCashIds.principal(id), debtCashIds.interest(id)])];
}

const asDate = (value: unknown, fallback: Date) => (value ? firestoreToDate(value as Date) : fallback);

/**
 * What a debt's money should be as transactions, and which of its possible
 * ids should not exist — so a repayment whose interest came to nothing, or a
 * debt whose card was taken off, leaves nothing behind.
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

  // On a loan, each repayment divides into interest and what came off the
  // debt — the same split the loan sheet shows. Between people, all of it is
  // the debt.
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
 * What repayments not saved yet will write, as the debt's own sync writes it: the whole debt worked out with them in, so
 * the interest split is the one its page shows. Only their own rows; what the debt already wrote is there.
 */
export function repaymentCash(debt: DebtWithStatus, added: readonly DebtPayment[], now: Date = new Date()): DebtCashRecord[] {
  const fresh = new Set(added.map((payment) => payment.id));
  return debtCashRecords(computeDebtStatus(debt, [...debt.payments, ...added], now), now).records.filter((r) => r.debtPaymentId && fresh.has(r.debtPaymentId));
}

const DEBT_CASH_ID = /^debt(pay|int)?_/;

/**
 * Where the transactions on hand have drifted from what the debts say they
 * should be — and the writes that put them back.
 *
 * Every debt write is two writes: the debt or repayment, then its money (see
 * `syncDebtCash`). A phone that loses its signal between the two leaves a loan
 * with no money in the card, a corrected repayment with the old figure, or the
 * money of a deleted loan still sitting in an account. Nothing re-ran the
 * second write afterwards. This finds every such difference from what is
 * already loaded — no reads — so opening the Debts page puts it right.
 *
 * Compared on what a figure depends on: side, amount, card, day, part. A
 * transaction whose debt no longer exists is removed, as deleting the debt
 * would have done — unless its money was kept (`debtKept`).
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
 * The money records an OPEN debt takes with it when deleted (owner,
 * 2026-11-17: «σβήνονται και οι κινήσεις του… με τα ποσά ανά κάρτα»), one line
 * per card or cash, in the accounts' own order: the debt's own record, each
 * repayment's principal and interest (`allDebtCashIds`), and the expense a
 * friend's payment of a goal wrote (`extraIds`). Only records that are really
 * in the list count — an id the debt could have written but did not is no money.
 *
 * Each record counts on the account it names, or the main one when it names
 * none — the same rule the balances use (`accountOf`); each record's balance
 * delta (`realDelta`) goes to `cameIn` or `wentOut` by its sign, so a figure
 * here and the card's own sum agree.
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
