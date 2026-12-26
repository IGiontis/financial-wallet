import type { Transaction } from "../types/IndexTypes";
import { firestoreToDate, startOfDay } from "./dates";
import { round2 } from "./rounding";

// A POSITION, how much there is right now, not a period's total: the opening figure already contains everything before it,
// so records older than it are ignored. Counted, a backfilled rent of last spring would be subtracted twice.

export interface OpeningBalance {
  amount: number;
  /** Transactions from this day onward move the balance; earlier ones don't. */
  date: Date;
  /**
   * The exact moment the banks were read. A day is too coarse: on the reading's own day a record counts only if it was written
   * afterwards, or a lunch logged before the reading would be deducted twice.
   */
  at?: Date;
  /** The cards that reading was of: a record of one deleted since moves nothing here (`ofDeletedCard`). */
  cards?: ReadonlySet<string>;
}

/**
 * The record names a card that is no longer there: the money went with the card, so it counts on no other. One that names no
 * card is not this, and with no cards at all nothing is left out.
 */
export function ofDeletedCard(tx: Pick<Transaction, "accountId">, cards: ReadonlySet<string> | undefined): boolean {
  return !!tx.accountId && !!cards?.size && !cards.has(tx.accountId);
}

/** Money into or out of a savings goal that sits in your own bank — not handed to someone to keep (`heldBy`). */
export const goalInBank = (tx: Transaction): boolean => !!tx.isGoalTransaction && !tx.heldBy;

/**
 * True when a record is newer than a reading taken at `at`, so the reading does not include it. A later day is newer; an
 * earlier one is not, even if typed in after the reading. On the reading's own day the time it was written decides (not yet
 * stamped = newer), except one marked `inReading`, which the reading already holds.
 */
export function isAfterReading(tx: Transaction, at: Date): boolean {
  const txDay = startOfDay(firestoreToDate(tx.date)).getTime();
  const readingDay = startOfDay(at).getTime();
  if (txDay !== readingDay) return txDay > readingDay;
  if (tx.inReading) return false;
  const created = tx.createdAt ? firestoreToDate(tx.createdAt) : undefined;
  if (!created || Number.isNaN(created.getTime())) return true;
  return created.getTime() > at.getTime();
}

/**
 * `isAfterReading` as sort keys, day then time: a record is after a reading exactly when its key is the greater. For holding
 * many records against many readings by searching. Keep the two in step: an unreadable day is never after anything, and a
 * record without a server stamp is after everything on its own day.
 */
export function recordReadingKey(tx: Transaction): [day: number, time: number] {
  const day = startOfDay(firestoreToDate(tx.date)).getTime();
  // Before every reading on its own day, as `isAfterReading` has it.
  if (tx.inReading) return [Number.isNaN(day) ? -Infinity : day, -Infinity];
  const created = tx.createdAt ? firestoreToDate(tx.createdAt).getTime() : Number.NaN;
  return [Number.isNaN(day) ? -Infinity : day, Number.isNaN(created) ? Infinity : created];
}

/** The key of a reading taken at `at`, to compare with `recordReadingKey`. */
export function readingTimeKey(at: Date): [day: number, time: number] {
  return [startOfDay(at).getTime(), at.getTime()];
}

/**
 * True when this transaction is one the balance should count. `tx.date` is typed as a Date but arrives from Firestore as a
 * Timestamp (the read casts the raw document), so it must be normalised.
 */
export function affectsBalance(tx: Transaction, opening: OpeningBalance | undefined): boolean {
  if (!opening) return true; // no opening figure — every record is all we know
  if (opening.at) return isAfterReading(tx, opening.at) && (goalInBank(tx) || !ofDeletedCard(tx, opening.cards));
  return startOfDay(firestoreToDate(tx.date)) >= startOfDay(firestoreToDate(opening.date));
}

/**
 * Signed effect of one transaction on the money available. Goal and investment contributions count as expenses: the cash has
 * left what can be spent. A withdrawal comes back the other way.
 */
export function balanceDelta(tx: Transaction): number {
  if (tx.isGoalTransaction || tx.isInvestmentTransaction) {
    return tx.contributionType === "withdrawal" ? tx.amount : -tx.amount;
  }
  return tx.type === "income" ? tx.amount : -tx.amount;
}

/**
 * Money available now: the opening figure plus everything that has moved since; without one, the net of every record.
 * Rounded to the cent, as a float sum that cancels lands a hair off zero and would print a red "-0,00 €"; the `+ 0` turns a
 * rounded `-0` into a plain zero.
 */
export function currentBalance(transactions: Transaction[], opening?: OpeningBalance): number {
  const base = opening?.amount ?? 0;
  const raw = transactions.filter((tx) => affectsBalance(tx, opening)).reduce((sum, tx) => sum + balanceDelta(tx), base);
  return round2(raw);
}
