import type { Transaction } from "../../shared/types/IndexTypes";
import { firestoreToDate } from "../../shared/utils/dates";
import { isMoneyMove, isTransfer } from "../../shared/utils/moneyModel";
import { nameKey } from "../../shared/utils/nameMatch";

// What a record's details add from the records around it.

const cents = (n: number) => Math.round(n * 100) / 100;

/** Named by the user or by its bill or income: a loan's, a goal's, a transfer's and a closing's name is the app's own. */
const hasOwnName = (tx: Transaction) => !!tx.description?.trim() && !tx.debtId && !tx.businessEntryId && !isTransfer(tx) && !isMoneyMove(tx);

export interface YearWithName {
  year: number;
  count: number;
  total: number;
}

/**
 * How often, and for how much, the same name comes up in the record's own year — «BP φέτος: 14 φορές, 641,20 €».
 * Same way only (a refund from a shop is not a purchase there). Nothing when the record is the only one.
 */
export function yearWithName(tx: Transaction, records: readonly Transaction[]): YearWithName | undefined {
  if (!hasOwnName(tx)) return undefined;
  const year = firestoreToDate(tx.date).getFullYear();
  const key = nameKey(tx.description);
  const same = records.filter((r) => r.type === tx.type && hasOwnName(r) && nameKey(r.description) === key && firestoreToDate(r.date).getFullYear() === year);
  if (same.length < 2) return undefined;
  return { year, count: same.length, total: cents(same.reduce((sum, r) => sum + r.amount, 0)) };
}

export interface RepaymentParts {
  /** The other half of the same repayment: the interest beside the principal, or the other way round. */
  other: { part: "principal" | "interest"; amount: number };
  whole: number;
}

/** A repayment that carried interest is two records: what the one being read leaves out. */
export function repaymentParts(tx: Transaction, records: readonly Transaction[]): RepaymentParts | undefined {
  if (!tx.debtPaymentId || (tx.debtPart !== "principal" && tx.debtPart !== "interest")) return undefined;
  const part = tx.debtPart === "principal" ? "interest" : "principal";
  const other = records.find((r) => r.debtPaymentId === tx.debtPaymentId && r.debtPart === part);
  return other && { other: { part, amount: other.amount }, whole: cents(tx.amount + other.amount) };
}
