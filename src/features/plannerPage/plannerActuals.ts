import type { DebtWithStatus, Transaction } from "../../shared/types/IndexTypes";
import { firestoreToDate, parseISODay, toISODay, startOfDay, daysBetween, plusDays } from "../../shared/utils/dates";
import { isPlainIncome } from "../../shared/utils/moneyModel";

// What the plan expected against what happened. A loan's instalment near today is looked for among that loan's own
// repayments; found it is done, not found and past its day it is late. Money in is never matched to a record: the user
// says it came. Bills and goals know what is paid, and incomes have their own resolver (`createIncomeResolver`).

// Ten days either side: two would miss a salary due on the 30th that lands on the 25th. The ±15% fits a month with
// overtime but not a small refund. A wrong match is worse than a missed one, which costs one tap.

/** An arrival up to this many days before its day still counts as it. */
export const EARLY_DAYS = 10;
/** …and up to this many days after. */
export const LATE_DAYS = 10;
/** How far the amount may differ and still be the same thing. */
export const AMOUNT_TOLERANCE = 0.15;
/** How long an item that has not come stays "late"; past this it happened unrecorded or is not coming, so it stops adding to today. */
export const LOOKBACK_DAYS = 25;
/** The stretch in which records of the same kind prove that it is recorded at all. */
export const EVIDENCE_DAYS = 75;

/** "income": one time of an income from «Έσοδα» — resolved by `planIncomes`, not here. */
export type OccurrenceSource = "income" | "oneoff" | "loan";

/** One expected arrival or payment, on the day the plan expects it. */
export interface PlannedOccurrence {
  key: string;
  source: OccurrenceSource;
  /** The income's id, the one-off's id, or the debt's id. */
  refId: string;
  label: string;
  /** Signed: positive arrives, negative leaves. */
  amount: number;
  date: Date;
  /** A time of the income marked «ο μισθός μου» — the pay day the plan is cut at. */
  pay?: boolean;
}

/** What the user said about one occurrence, overriding what the records suggest. */
export interface OccurrenceOverride {
  /** "received": it came. "skipped": it is not coming this time. "waiting": ignore what was matched, it has not come yet. */
  state?: "received" | "skipped" | "waiting";
  /** For a received one, when it came; otherwise the day it is now expected. ISO day. */
  date?: string;
  /** This time only. Unsigned. */
  amount?: number;
}

/** `unconfirmed`: money in with no record, that a bank reading may already hold (`mayBeInReading`). Left out of the plan and asked about. */
export type OccurrenceStatus = "due" | "late" | "received" | "skipped" | "assumed" | "unconfirmed";

export interface ResolvedOccurrence extends PlannedOccurrence {
  status: OccurrenceStatus;
  /** Where it sits in the plan now, when it still does: today for a late one, the moved day for a moved one. */
  plannedDate?: Date;
  /** Signed, like `amount`. */
  plannedAmount: number;
  /**
   * The record that settled it, or the user's word for it. `recorded`: a record written for this very time with «Ήρθε»;
   * only undoing it on «Έσοδα» takes it back, so "that wasn't it" is not offered.
   */
  matched?: { date: Date; amount: number; label: string; manual: boolean; recorded?: boolean };
  overridden: boolean;
}

export interface Actuals {
  transactions: Transaction[];
  debts: DebtWithStatus[];
  overrides: Record<string, OccurrenceOverride>;
  /** When the banks were last read. The plan starts from that reading, so what had landed by then is in it, recorded or not. */
  lastReadingAt?: Date;
}

const keyPrefix = (source: OccurrenceSource, refId: string) => `${source}:${refId}:`;
export const occurrenceKey = (source: OccurrenceSource, refId: string, date: Date) => `${keyPrefix(source, refId)}${toISODay(date)}`;

/** The own days of the times something is said about, for one income, extra income or loan. */
export function saidDays(overrides: Actuals["overrides"], source: OccurrenceSource, refId: string): Date[] {
  const prefix = keyPrefix(source, refId);
  return Object.keys(overrides).flatMap((key) => {
    const day = key.startsWith(prefix) ? parseISODay(key.slice(prefix.length)) : undefined;
    return day ? [day] : [];
  });
}

/** Times said to come between `from` and `to` whose own day is outside it, earliest first: a window read by due day misses them. */
export function movedInto(overrides: Actuals["overrides"], source: OccurrenceSource, refId: string, from: Date, to: Date): Date[] {
  const within = (day: Date) => day >= from && day <= to;
  const days = saidDays(overrides, source, refId).filter((due) => {
    const said = overrides[occurrenceKey(source, refId, due)];
    if (!said?.date || said.state === "received" || said.state === "skipped") return false;
    const moved = parseISODay(said.date);
    return !!moved && !within(due) && within(moved);
  });
  return days.sort((a, b) => a.getTime() - b.getTime());
}

/** Money in that is ordinary income — not savings coming back. */
// Borrowed money is never the salary arriving, however close the figure.

const close = (amount: number, expected: number) => Math.abs(Math.abs(amount) - Math.abs(expected)) <= Math.abs(expected) * AMOUNT_TOLERANCE + 0.005;

interface Candidate {
  id: string;
  date: Date;
  amount: number;
  label: string;
}

/**
 * The function the plan asks about each occurrence, in date order. Stateful on purpose: a record settles one occurrence
 * at most. `settled` are records already accounted for before it starts; they matter only for loans.
 */
export function createResolver(actuals: Actuals, now: Date = new Date(), settled: Iterable<string> = []) {
  const today = startOfDay(now);
  const used = new Set<string>(settled);
  for (const tx of actuals.transactions) if (tx.incomeId) used.add(tx.id);

  const incomes: Candidate[] = actuals.transactions.filter(isPlainIncome).map((tx) => ({ id: tx.id, date: startOfDay(firestoreToDate(tx.date)), amount: tx.amount, label: tx.description }));
  const repayments = new Map<string, Candidate[]>();
  for (const debt of actuals.debts) {
    repayments.set(
      debt.id,
      (debt.payments ?? []).map((p, i) => ({ id: `${debt.id}#${p.id ?? i}`, date: startOfDay(firestoreToDate(p.date)), amount: p.amount, label: debt.label || debt.person })),
    );
  }

  const candidatesFor = (occurrence: PlannedOccurrence) => (occurrence.source === "loan" ? (repayments.get(occurrence.refId) ?? []) : incomes);

  /** Whether this kind of thing is written down at all: otherwise it would be "late" every month, on top of a balance that already holds it. */
  const isRecorded = (occurrence: PlannedOccurrence) => {
    const since = plusDays(today, -EVIDENCE_DAYS);
    const recent = candidatesFor(occurrence).filter((c) => c.date >= since && c.date <= today);
    // A one-off is irregular, so any recorded income will do; a loan, any
    // repayment of that loan.
    return recent.length > 0;
  };

  const findMatch = (occurrence: PlannedOccurrence): Candidate | undefined => {
    // Money in is never guessed from the records: the user settles it. Only a loan's own repayments are looked for.
    if (occurrence.source !== "loan") return undefined;
    // Moved to another day, it may have been paid on either.
    const moved = parseISODay(actuals.overrides[occurrence.key]?.date ?? "");
    const days = moved ? [occurrence.date, moved] : [occurrence.date];
    const near = (date: Date) => days.some((day) => date >= plusDays(day, -EARLY_DAYS) && date <= plusDays(day, LATE_DAYS));
    const away = (date: Date) => Math.min(...days.map((day) => Math.abs(daysBetween(date, day))));
    let best: Candidate | undefined;
    for (const c of candidatesFor(occurrence)) {
      if (used.has(c.id) || !near(c.date) || c.date > today || !close(c.amount, occurrence.amount)) continue;
      const better =
        !best ||
        away(c.date) < away(best.date) ||
        (away(c.date) === away(best.date) &&
          Math.abs(Math.abs(c.amount) - Math.abs(occurrence.amount)) < Math.abs(Math.abs(best.amount) - Math.abs(occurrence.amount)));
      if (better) best = c;
    }
    return best;
  };

  /**
   * Whether the last bank reading may already hold this arrival: pay that came early and unrecorded is in that figure
   * only, and would be counted again on its day. It can be early by `EARLY_DAYS`, counted by the day. Only for money in:
   * a payment planned twice is just careful, pay planned twice is money that does not exist.
   */
  const lastReading = actuals.lastReadingAt ? startOfDay(actuals.lastReadingAt) : undefined;
  // Only the salary is asked about, as on «Έσοδα»: any other income is taken on its own day.
  const mayBeInReading = (occurrence: PlannedOccurrence) =>
    occurrence.pay === true && occurrence.amount > 0 && !!lastReading && lastReading >= plusDays(occurrence.date, -EARLY_DAYS);

  return (occurrence: PlannedOccurrence): ResolvedOccurrence => {
    const override = actuals.overrides[occurrence.key];
    const sign = occurrence.amount < 0 ? -1 : 1;
    const base = { ...occurrence, overridden: !!override };

    if (override?.state === "skipped") return { ...base, status: "skipped", plannedAmount: 0 };
    if (override?.state === "received") {
      const amount = sign * (override.amount ?? Math.abs(occurrence.amount));
      return { ...base, status: "received", plannedAmount: 0, matched: { date: parseISODay(override.date ?? "") ?? occurrence.date, amount, label: occurrence.label, manual: true } };
    }

    const match = override?.state === "waiting" ? undefined : findMatch(occurrence);
    if (match) {
      used.add(match.id);
      return { ...base, status: "received", plannedAmount: 0, matched: { date: match.date, amount: sign * Math.abs(match.amount), label: match.label, manual: false } };
    }

    // Not found, nothing said, and the banks were read since it could have come: left out until answered, as counting it
    // twice is worse. Either answer is an override, so it is not asked again. Not asked for a past day of a kind never
    // recorded: "assumed" below already leaves it out.
    const assumedAnyway = occurrence.date < today && !isRecorded(occurrence);
    if (!override && mayBeInReading(occurrence) && !assumedAnyway) return { ...base, status: "unconfirmed", plannedAmount: 0 };

    const amount = sign * (override?.amount ?? Math.abs(occurrence.amount));
    const when = parseISODay(override?.date ?? "") ?? occurrence.date;
    if (when < today) {
      // Nothing said and nothing of the kind ever recorded: taken as having happened. Once the user has spoken about it, even
      // only to say "still waiting", it is late.
      if (!override && !isRecorded(occurrence)) return { ...base, status: "assumed", plannedAmount: 0 };
      return { ...base, status: "late", plannedDate: today, plannedAmount: amount };
    }
    return { ...base, status: "due", plannedDate: startOfDay(when), plannedAmount: amount };
  };
}

export type OccurrenceResolver = ReturnType<typeof createResolver>;

/** The first day an unfinished occurrence is still looked at. */
export const lookbackStart = (now: Date) => plusDays(startOfDay(now), -LOOKBACK_DAYS);

/** Days an occurrence is past its expected day, for "late by N days". */
export const daysLate = (occurrence: Pick<PlannedOccurrence, "date">, now: Date = new Date()) => Math.max(0, daysBetween(occurrence.date, now));
