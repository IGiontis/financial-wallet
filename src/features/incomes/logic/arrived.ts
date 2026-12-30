import { addDays, addMonths, differenceInCalendarDays, endOfMonth, startOfDay, startOfMonth, subMonths } from "date-fns";
import type { CreateTransactionDTO, Transaction } from "../../../shared/types/IndexTypes";
import { firestoreToDate, parseISODay } from "../../../shared/utils/dates";
import { AMOUNT_TOLERANCE, EARLY_DAYS, LOOKBACK_DAYS, type OccurrenceOverride } from "../../plannerPage/plannerActuals";
import { isPlainIncome } from "../../../shared/utils/moneyModel";
import { round2 } from "../../../shared/utils/rounding";
import { type Income, isActiveIncome, withoutUndefined } from "./shape";
import { ownDay, type IncomeOccurrence, incomeOccurrences } from "./occurrences";
import { incomeArrivals, expectedAmount } from "./amounts";

/**
 * One time that came, and what undoing it takes: its own records are deleted, or, when only a word settled it («ήρθε», said
 * from the Planner), the word is taken back.
 */
export interface ArrivalUndo {
  /** The occurrence's key, where a word about it is kept; absent for records older than the times on hand. */
  key?: string;
  /** The time it was for. */
  due: Date;
  /** When it came. */
  date: Date;
  amount: number;
  /** Its records, deleted on undo; empty when only a word settled it. */
  transactionIds: string[];
}

/**
 * Every time of this income that came, newest first: the settled times on hand, then any older «Ήρθε» records beyond them.
 */
export function undoableArrivals(income: Pick<Income, "id">, statuses: IncomeStatus[], transactions: Transaction[]): ArrivalUndo[] {
  const fromStatuses: ArrivalUndo[] = statuses
    .filter((s) => s.incomeId === income.id && s.state === "arrived" && s.arrival)
    .map((s) => ({ key: s.key, due: ownDay(s), date: s.arrival!.date, amount: s.arrival!.amount, transactionIds: s.arrival!.transactionIds }));
  const covered = new Set(fromStatuses.flatMap((u) => u.transactionIds));
  const older: ArrivalUndo[] = incomeArrivals(income, transactions)
    .filter((a) => !a.transactions.some((tx) => covered.has(tx.id)))
    .map((a) => ({ due: parseISODay(a.due) ?? a.date, date: a.date, amount: a.amount, transactionIds: a.transactions.map((tx) => tx.id) }));
  return [...fromStatuses, ...older].sort((a, b) => b.date.getTime() - a.date.getTime() || b.due.getTime() - a.due.getTime());
}

/** From this many days early, an arrival says so: «5 μέρες νωρίς». One day early is just on time. */
export const EARLY_LABEL_DAYS = 2;

export type IncomeState =
  /** A «Ήρθε» record — or the user said it came. */
  | "arrived"
  /** «Δεν θα έρθει αυτή τη φορά». */
  | "skipped"
  /** Nothing recorded, but the last bank reading may already hold it: «Ήταν ήδη στην τράπεζα;» */
  | "ask"
  /** Its day has passed, up to `LOOKBACK_DAYS`. */
  | "late"
  /** Past the look-back with nothing recorded — history's «δεν γράφτηκε». */
  | "missed"
  /** Within `EARLY_DAYS` of its day, or undated in its month: «Ήρθε» is offered. */
  | "due"
  /** Further off. */
  | "upcoming";

export interface IncomeStatus extends IncomeOccurrence {
  state: IncomeState;
  /** What this time is expected to bring: the figure, a variable's mean, or what was said for this time. */
  expected: number;
  /** When it is expected now: a day moved for this time only, or its own day. */
  expectedDate: Date;
  /** An estimate — a variable income nobody has given this time's figure for. */
  approximate: boolean;
  /** What settled it. */
  arrival?: { date: Date; amount: number; transactionIds: string[]; manual: boolean };
  /** Arrived this many days before its day — only from `EARLY_LABEL_DAYS`. */
  earlyDays?: number;
  /** "late": days past its day. "arrived": days after its day it came. */
  lateDays?: number;
  /** "due"/"upcoming": days to go. 0 is today. */
  daysUntil?: number;
  /** Something was said about this time (a moved day, another amount, "not this time", "wait"). */
  overridden: boolean;
  /** «Ήρθε» is offered on it. */
  canArrive: boolean;
}

export const isSettled = (status: Pick<IncomeStatus, "state">) => status.state === "arrived";
/** What the amber badge counts: late, and waiting for an answer about the bank. */
export const needsYou = (status: Pick<IncomeStatus, "state">) => status.state === "late" || status.state === "ask";

export interface IncomeContext {
  transactions: Transaction[];
  /** The words kept per occurrence (`planner-occurrences`), shared with the Planner. */
  overrides?: Record<string, OccurrenceOverride>;
  /** `useMoneyAccounts().latest?.at` — the last time the banks were read. */
  lastReadingAt?: Date;
  now?: Date;
}

export const closeTo = (amount: number, expected: number) => Math.abs(amount - expected) <= Math.abs(expected) * AMOUNT_TOLERANCE + 0.005;

/**
 * The function every occurrence is put through, in date order. First match wins: its own «Ήρθε» record; what the user said
 * about this time; the bank question (it counts nowhere until answered); late for 25 days, then missed; due within 10 days,
 * or upcoming. An untagged income record is never matched: a win or a refund close in size would settle it.
 */
export function createIncomeResolver(incomes: Income[], ctx: IncomeContext) {
  const today = startOfDay(ctx.now ?? new Date());
  const overrides = ctx.overrides ?? {};
  const byId = new Map(incomes.map((i) => [i.id, i]));
  const lastReading = ctx.lastReadingAt ? startOfDay(ctx.lastReadingAt) : undefined;

  // Only the records written with «Ήρθε»; an untagged income record is not ours.
  const tagged = new Map<string, Transaction[]>();
  for (const tx of ctx.transactions) {
    if (!isPlainIncome(tx) || !tx.incomeId) continue;
    const list = tagged.get(tx.incomeId) ?? [];
    list.push(tx);
    tagged.set(tx.incomeId, list);
  }

  const expectedById = new Map(incomes.map((i) => [i.id, expectedAmount(i, ctx.transactions)]));
  const usedTagged = new Set<string>();

  /**
   * The «Ήρθε» records for this time. Its own day first; failing that, for a monthly or yearly income, any record for the
   * same month, so moving a salary from the 30th to the 28th does not orphan September's record.
   */
  const recordsFor = (occurrence: IncomeOccurrence, income: Income | undefined): Transaction[] => {
    const mine = (tagged.get(occurrence.incomeId) ?? []).filter((tx) => !usedTagged.has(tx.id));
    let found = mine.filter((tx) => tx.incomeDue === occurrence.due);
    if (found.length === 0 && income && income.frequency !== "weekly") found = mine.filter((tx) => (tx.incomeDue ?? "").slice(0, 7) === occurrence.forMonth);
    for (const tx of found) usedTagged.add(tx.id);
    return found;
  };

  /** Early or late, against the day it was due — not a day moved for this time. With no day of its own, neither. */
  const timing = (arrived: Date, occurrence: IncomeOccurrence) => {
    if (occurrence.undated) return {};
    const early = differenceInCalendarDays(occurrence.date, arrived);
    return { earlyDays: early >= EARLY_LABEL_DAYS ? early : undefined, lateDays: early < 0 ? -early : undefined };
  };

  return (occurrence: IncomeOccurrence): IncomeStatus => {
    const income = byId.get(occurrence.incomeId);
    const override = overrides[occurrence.key];
    const plain = income ? (expectedById.get(income.id)?.amount ?? occurrence.amount) : occurrence.amount;
    const expected = round2(override?.amount ?? plain);
    const expectedDate = override?.state !== "received" ? (parseISODay(override?.date ?? "") ?? occurrence.date) : occurrence.date;
    const base = {
      ...occurrence,
      expected,
      expectedDate,
      approximate: !!income?.variable && override?.amount === undefined,
      overridden: !!override,
      canArrive: false,
    };

    // 1. Its own record.
    const records = recordsFor(occurrence, income);
    if (records.length > 0) {
      const date = records.map((tx) => startOfDay(firestoreToDate(tx.date))).reduce((a, b) => (b < a ? b : a));
      const amount = round2(records.reduce((sum, tx) => sum + Math.abs(tx.amount), 0));
      return { ...base, state: "arrived", arrival: { date, amount, transactionIds: records.map((tx) => tx.id), manual: false }, ...timing(date, occurrence) };
    }

    // 2. What was said about this time.
    if (override?.state === "skipped") return { ...base, state: "skipped" };
    if (override?.state === "received") {
      const date = parseISODay(override.date ?? "") ?? occurrence.date;
      return { ...base, state: "arrived", arrival: { date, amount: expected, transactionIds: [], manual: true }, ...timing(date, occurrence) };
    }

    // Undated: expected somewhere in its month and never late — there is no
    // day to be late against. Over once the month is.
    if (occurrence.undated) {
      const over = today > endOfMonth(occurrence.date);
      return { ...base, state: over ? "missed" : "due", canArrive: !over };
    }

    const past = differenceInCalendarDays(today, expectedDate);

    // 3. The bank question. Asked only while nothing has been said about this time; "not yet" is itself an answer. Only of the
    // salary, which is the pay that comes early: it can sit in a bank reading unrecorded and be counted twice. Every other
    // income is taken on its own day.
    if (!override && income?.isSalary && lastReading && expected > 0 && past <= LOOKBACK_DAYS && lastReading >= addDays(expectedDate, -EARLY_DAYS)) {
      return { ...base, state: "ask", canArrive: true };
    }

    // 4. Late, then given up on.
    if (past > LOOKBACK_DAYS) return { ...base, state: "missed", lateDays: past };
    if (past > 0) return { ...base, state: "late", lateDays: past, canArrive: true };

    // 5. Still to come.
    const until = differenceInCalendarDays(expectedDate, today);
    return { ...base, state: until <= EARLY_DAYS ? "due" : "upcoming", daysUntil: until, canArrive: until <= EARLY_DAYS };
  };
}

/**
 * Every occurrence of every active income between two days, resolved together in date order, so no record settles two of
 * them.
 */
export function resolveIncomes(incomes: Income[], ctx: IncomeContext, from: Date, to: Date): IncomeStatus[] {
  const active = incomes.filter(isActiveIncome);
  const order = new Map(active.map((i, index) => [i.id, index]));
  const occurrences = active.flatMap((income) => incomeOccurrences(income, from, to));
  occurrences.sort((a, b) => a.date.getTime() - b.date.getTime() || (order.get(a.incomeId) ?? 0) - (order.get(b.incomeId) ?? 0));
  const resolve = createIncomeResolver(active, ctx);
  return occurrences.map(resolve);
}

/** The stretch the page resolves: a year back, for the card's history and the calendar, to two months ahead. */
export function incomeWindow(now: Date): { from: Date; to: Date } {
  return { from: startOfMonth(subMonths(now, 12)), to: endOfMonth(addMonths(now, 2)) };
}

/** Late or waiting for an answer — what the amber badge in the menu counts. */
export function lateCount(statuses: IncomeStatus[]): number {
  return statuses.filter(needsYou).length;
}

export interface ArrivalInput {
  /** Base currency. */
  amount: number;
  date: Date;
  categoryId: string;
  accountId?: string;
  /** From the bank question, dated on the reading's own day — see `Transaction.inReading`. */
  inReading?: boolean;
}

/** The transaction «Ήρθε» writes: an ordinary income, plus the two fields that tie it to this income and this time. */
export function arrivalTransaction(income: Pick<Income, "id" | "name">, occurrence: Pick<IncomeOccurrence, "due">, input: ArrivalInput): CreateTransactionDTO {
  return withoutUndefined<CreateTransactionDTO>({
    amount: round2(input.amount),
    type: "income",
    categoryId: input.categoryId,
    date: input.date,
    description: income.name,
    incomeId: income.id,
    incomeDue: occurrence.due,
    accountId: input.accountId || undefined,
    inReading: input.inReading ? true : undefined,
  });
}

/**
 * The latest day «Ναι, ήταν μέσα» may be dated: the reading's own. The record goes in before the reading, so the money the
 * banks showed is not counted twice and the «χωρίς εγγραφή» gap shrinks by it instead.
 */
export function bankAnswerDate(status: Pick<IncomeStatus, "expectedDate">, readingAt: Date): Date {
  const readingDay = startOfDay(readingAt);
  return status.expectedDate < readingDay ? startOfDay(status.expectedDate) : readingDay;
}

/** Dated on the reading's own day: it has to be marked as already inside it. */
export const isOnReadingDay = (date: Date, readingAt: Date) => differenceInCalendarDays(date, readingAt) === 0;
