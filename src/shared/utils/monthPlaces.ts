import { monthKey, startOfDay } from "./dates";

// A dated list by month: the ones past their day first, then every month that has any, the undated after it, the finished last.

/** A month is its `monthKey`. */
export type MonthPlace = "overdue" | "none" | "done" | (string & {});

export interface MonthGroup<T> {
  id: MonthPlace;
  /** The first of the month; only on a month's own group. */
  month?: Date;
  rows: T[];
}

/** Today is still in hand: it is past from tomorrow. */
export function monthPlace(date: Date | undefined, now: Date): MonthPlace {
  if (!date) return "none";
  return date < startOfDay(now) ? "overdue" : monthKey(date);
}

const RANK: Record<string, number> = { overdue: 0, none: 2, done: 3 };
const rank = (id: MonthPlace) => RANK[id] ?? 1;

/** The rows by where they stand, in reading order, no empty group; within one, as they were given. `done`: finished, whatever its date. */
export function byMonth<T>(rows: readonly T[], dateOf: (row: T) => Date | undefined, now: Date, done: (row: T) => boolean = () => false): MonthGroup<T>[] {
  const groups = new Map<MonthPlace, MonthGroup<T>>();
  for (const row of rows) {
    const date = dateOf(row);
    const id = done(row) ? "done" : monthPlace(date, now);
    const group = groups.get(id);
    if (group) group.rows.push(row);
    else groups.set(id, { id, ...(date && rank(id) === 1 && { month: new Date(date.getFullYear(), date.getMonth(), 1) }), rows: [row] });
  }
  return [...groups.values()].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}
