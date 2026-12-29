import { firestoreToDate } from "../../shared/utils/dates";
import { currentRate, isLoan, monthlyInstalment } from "../debts/debtsUtils";
import type { BillWithStatus, DebtWithStatus } from "../../shared/types/IndexTypes";
import { round2 } from "../../shared/utils/rounding";

// The cushion: how many months of fixed costs the money set aside would cover.

/**
 * What one debt claims from *this* month: a loan its instalment, anything else spread evenly over the months left until
 * it is due (all of it at once would make a solvent month look broke). With no due date it stands as owed now.
 */
export function debtMonthlyShare(debt: Pick<DebtWithStatus, "remaining" | "dueDate" | "amount" | "interestRate" | "termMonths" | "interestFreeMonths" | "rateType" | "baseRate" | "margin">, now: Date = new Date()): number {
  // A loan already has a monthly figure, set by whoever lent the money.
  if (isLoan(debt)) return monthlyInstalment(debt.amount, currentRate(debt), debt.termMonths ?? 0, debt.interestFreeMonths ?? 0);

  if (!debt.dueDate) return round2(debt.remaining);

  const due = firestoreToDate(debt.dueDate);
  const monthsLeft = (due.getFullYear() - now.getFullYear()) * 12 + (due.getMonth() - now.getMonth());

  // Due this month, or the day has gone: all of it, now.
  if (monthsLeft <= 0) return round2(debt.remaining);
  return round2(debt.remaining / (monthsLeft + 1));
}

/**
 * What a bad month still has to pay: the bills and the instalments. Not the goals' monthly figures: those stop the day
 * the income does.
 */
export function cushionMonthly(bills: BillWithStatus[], debts: DebtWithStatus[], now: Date = new Date()): number {
  const billTotal = round2(bills.filter((b) => b.isActive).reduce((sum, b) => sum + b.monthlyEquivalent, 0));
  // Only what you owe. Money owed *to* you is not income until it arrives.
  const debtTotal = round2(debts.filter((d) => d.direction === "owed_by_me" && !d.isSettled).reduce((sum, d) => sum + debtMonthlyShare(d, now), 0));
  return round2(billTotal + debtTotal);
}

/** Months of fixed costs worth holding in cash. A common convention, not advice. */
export const EMERGENCY_MONTHS = 3;

/** What a cushion would need to be, against the month's fixed costs (`cushionMonthly`), not income: a bad month has to cover the rent and the bills. */
export function emergencyTarget(monthly: number, months: number = EMERGENCY_MONTHS): number {
  return round2(monthly * Math.max(1, months));
}

/** How long the money set aside would carry the fixed costs: whole months from one up, days below it. Undefined with none. */
export function cushionLasts(saved: number, monthly: number): { months: number } | { days: number } | undefined {
  if (monthly <= 0) return undefined;
  const months = Math.max(saved, 0) / monthly;
  if (months >= 1) return { months: Math.floor(months * 10) / 10 };
  return { days: Math.floor(months * 30) };
}
