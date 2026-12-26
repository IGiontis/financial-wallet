import type { CreateDebtPaymentDTO, DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate } from "../../shared/utils/dates";
import { round2 } from "../../shared/utils/rounding";
import type { GapWrites } from "../accounts/gapRecords";
import { repaymentCash } from "./debtCash";
import { currentRate, plannableDebts } from "./debtsUtils";

// One amount given over several debts to the same person or bank: the smallest is paid off first, what is left of the
// money goes to the next. Only what I owe, is open and is charged no interest.

/** Of one person's debts, the ones a single payment can go over, in the order it fills them: smallest first, then the older. */
export function payableTogether(debts: DebtWithStatus[]): DebtWithStatus[] {
  return plannableDebts(debts)
    .filter((debt) => currentRate(debt) <= 0)
    .sort((a, b) => a.remaining - b.remaining || firestoreToDate(a.date).getTime() - firestoreToDate(b.date).getTime() || a.id.localeCompare(b.id));
}

/** What the payment does to one debt. */
export interface DebtShare {
  debt: DebtWithStatus;
  /** The reader took it out: nothing goes to it. */
  out: boolean;
  paid: number;
  /** Owed after it. */
  left: number;
  closes: boolean;
}

export interface PaySplit {
  /** One per debt, the ones left out too. */
  shares: DebtShare[];
  /** Given, less what no debt needed. */
  paid: number;
  /** More than the debts need: nothing is saved while there is any. */
  over: number;
  /** How many it pays off. */
  closed: number;
  owedBefore: number;
  owedAfter: number;
}

/** Shares `amount` out over `debts`, in their order (`payableTogether`), passing over the ones in `out`. */
export function splitPayment(debts: readonly DebtWithStatus[], amount: number, out: ReadonlySet<string> = new Set()): PaySplit {
  const given = Number.isFinite(amount) ? Math.max(round2(amount), 0) : 0;
  let money = given;
  const shares = debts.map((debt): DebtShare => {
    const owed = round2(debt.remaining);
    const isOut = out.has(debt.id);
    const paid = isOut ? 0 : Math.min(money, owed);
    money = round2(money - paid);
    const left = round2(owed - paid);
    return { debt, out: isOut, paid, left, closes: paid > 0 && left === 0 };
  });
  const sum = (of: (share: DebtShare) => number) => round2(shares.reduce((total, share) => total + of(share), 0));
  return {
    shares,
    paid: round2(given - money),
    over: money,
    closed: shares.filter((share) => share.closes).length,
    owedBefore: sum((share) => share.debt.remaining),
    owedAfter: sum((share) => share.left),
  };
}

/**
 * What the shares are written as, for one batch (`saveGapRecords`): an ordinary repayment on every debt that got money,
 * with the rows its debt would write for it — nothing says they were given together, so each is corrected or deleted alone.
 */
export function payManyWrites(shares: readonly DebtShare[], { date, accountId }: { date: Date; accountId: string }, idFor: (debtId: string) => string, now: Date = new Date()): GapWrites {
  const writes: GapWrites = { transactions: [], transfers: [], debts: [], payments: [], debtCash: [] };
  for (const { debt, paid } of shares) {
    if (paid <= 0) continue;
    const id = idFor(debt.id);
    const data: CreateDebtPaymentDTO = { debtId: debt.id, amount: paid, date, accountId };
    writes.payments.push({ id, data });
    writes.debtCash.push(...repaymentCash(debt, [{ ...data, id, userId: debt.userId, createdAt: now } as DebtPayment], now));
  }
  return writes;
}
