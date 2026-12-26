import { differenceInCalendarDays, endOfMonth, getDaysInMonth, startOfDay, startOfMonth } from "date-fns";
import type { Transaction } from "../../shared/types/IndexTypes";
import { expectedAmount, incomeOccurrences, incomeWindow, isActiveIncome, resolveIncomes, type Income, type IncomeStatus } from "../incomes/incomesUtils";
import { lookbackStart, movedInto, type Actuals, type ResolvedOccurrence } from "./plannerActuals";
import type { PlannerEvent, PlanRow } from "./plannerUtils";
import { round2 } from "../../shared/utils/rounding";

// The plan's money in, read from «Έσοδα» through that page's own resolver (`resolveIncomes`). Arrived is already in the
// starting money, and not coming or asked about is left out; late is held on today; the rest on its day (or the day
// said), at its figure. An income with no day yet is spread over the days of its month.

/** One undated time, spread over the days of its month inside the window — day offsets, both included. */
export interface IncomeSpread {
  /** The income it is a time of. */
  incomeId: string;
  from: number;
  to: number;
  /** The month's figure; the walk adds a day's share of it. */
  amount: number;
}

export interface IncomePlan {
  rows: PlanRow[];
  events: PlannerEvent[];
  occurrences: ResolvedOccurrence[];
  spreads: IncomeSpread[];
  /** Records an income found as its own, which no one-off may claim again. */
  claimed: Set<string>;
}

export interface IncomePlanWindow {
  /** Local midnight of the first day. */
  today: Date;
  end: Date;
  /** Day offset of `end`. */
  days: number;
  skipIds: ReadonlySet<string>;
  now: Date;
  actuals?: Actuals;
}

/** The salary first, then the rest as «Έσοδα» lists them. */
const salaryFirst = (incomes: Income[]) => [...incomes.filter((i) => i.isSalary), ...incomes.filter((i) => !i.isSalary)];

/** The last day a time still matters on: its own, or for an undated one the end of its month, though its "date" is the 1st. */
const lastDayOf = (occurrence: { date: Date; undated?: boolean }) => (occurrence.undated ? endOfMonth(occurrence.date) : occurrence.date);

/** The times from today to the end, taken at their word — this month's undated one included. */
const timesAhead = (income: Income, today: Date, end: Date) => incomeOccurrences(income, startOfMonth(today), end).filter((o) => lastDayOf(o) >= today);

/** What the plan does with one time, by what the Incomes page says about it. */
function toResolved(status: IncomeStatus, income: Income, plain: number, today: Date, transactions: Transaction[]): ResolvedOccurrence {
  const base = { key: status.key, source: "income" as const, refId: income.id, label: income.name, amount: plain, date: status.date, pay: income.isSalary ? true : undefined, overridden: status.overridden };
  switch (status.state) {
    case "arrived": {
      const arrival = status.arrival!;
      const record = arrival.transactionIds.length > 0 ? transactions.find((tx) => tx.id === arrival.transactionIds[0]) : undefined;
      return {
        ...base,
        status: "received",
        plannedAmount: 0,
        matched: { date: arrival.date, amount: arrival.amount, label: record?.description || income.name, manual: arrival.manual, recorded: !arrival.manual ? true : undefined },
      };
    }
    case "skipped":
      return { ...base, status: "skipped", plannedAmount: 0 };
    case "ask":
      return { ...base, status: "unconfirmed", plannedAmount: 0 };
    case "missed":
      // Past the look-back with nothing said: given up on, as the plan has
      // always given up on what is that old.
      return { ...base, status: "assumed", plannedAmount: 0 };
    case "late":
      return { ...base, status: "late", plannedDate: today, plannedAmount: status.expected };
    case "due":
    case "upcoming": {
      const when = startOfDay(status.expectedDate);
      return { ...base, status: "due", plannedDate: when < today ? today : when, plannedAmount: status.expected };
    }
  }
}

/**
 * Every active income as a row of the plan, with each time still owed. With `actuals`, times from the look-back on are
 * resolved and overrides (`income:{id}:{YYYY-MM-DD}`) honoured; without, each is taken at its word. One switched off
 * adds nothing but is still resolved, so what it found is not handed to a one-off.
 */
export function planIncomes(incomes: Income[], { today, end, days, skipIds, now, actuals }: IncomePlanWindow): IncomePlan {
  const active = incomes.filter(isActiveIncome);
  const rows: PlanRow[] = [];
  const events: PlannerEvent[] = [];
  const occurrences: ResolvedOccurrence[] = [];
  const spreads: IncomeSpread[] = [];
  const claimed = new Set<string>();
  const transactions = actuals?.transactions ?? [];
  const lookFrom = actuals ? lookbackStart(now) : today;

  // Resolved together and from the Incomes page's own first day, in its own
  // order, so a record goes to the same time here as there.
  const byIncome = new Map<string, IncomeStatus[]>();
  if (actuals) {
    // Times moved into the window from outside it are the plan's too; one from after its end needs a longer look.
    const isMovedIn = (status: IncomeStatus) => !status.undated && status.state !== "arrived" && status.state !== "skipped" && status.expectedDate >= lookFrom && status.expectedDate <= end;
    const until = active.flatMap((income) => movedInto(actuals.overrides, "income", income.id, lookFrom, end)).reduce((latest, day) => (day > latest ? day : latest), end);
    const statuses = resolveIncomes(active, { transactions, overrides: actuals.overrides, lastReadingAt: actuals.lastReadingAt, now }, incomeWindow(now).from, until);
    for (const status of statuses) {
      if (status.arrival && !status.arrival.manual) for (const id of status.arrival.transactionIds) claimed.add(id);
      if ((lastDayOf(status) < lookFrom || status.date > end) && !isMovedIn(status)) continue;
      const list = byIncome.get(status.incomeId) ?? [];
      list.push(status);
      byIncome.set(status.incomeId, list);
    }
  }

  for (const income of salaryFirst(active)) {
    const enabled = !skipIds.has(income.id);
    const plain = expectedAmount(income, transactions).amount;
    const pay = income.isSalary ? true : undefined;
    let total = 0;
    let count = 0;

    /** Its month's figure spread over the days of that month the window holds. */
    const spread = (date: Date, amount: number) => {
      const monthStart = startOfMonth(date);
      const from = Math.max(differenceInCalendarDays(monthStart, today), 0);
      const to = Math.min(differenceInCalendarDays(endOfMonth(monthStart), today), days);
      if (to < from) return;
      spreads.push({ incomeId: income.id, from, to, amount });
      // Summed unrounded, rounded once below — as a budget line's total is.
      total += (amount * (to - from + 1)) / getDaysInMonth(monthStart);
      count += 1;
    };

    const place = (event: PlannerEvent) => {
      if (event.date > end) return;
      events.push(event);
      total += event.amount;
      count += 1;
    };

    if (enabled && actuals) {
      for (const status of byIncome.get(income.id) ?? []) {
        const resolved = toResolved(status, income, plain, today, transactions);
        occurrences.push(resolved);
        if (resolved.status !== "due" && resolved.status !== "late") continue;
        if (status.undated) spread(status.date, resolved.plannedAmount);
        else place({ kind: "income", label: income.name, amount: resolved.plannedAmount, date: resolved.plannedDate!, occurrenceKey: resolved.key, late: resolved.status === "late", expected: status.date, pay, incomeId: income.id });
      }
    } else if (enabled) {
      for (const occurrence of timesAhead(income, today, end)) {
        if (occurrence.undated) spread(occurrence.date, plain);
        else place({ kind: "income", label: income.name, amount: plain, date: occurrence.date, pay, incomeId: income.id });
      }
    }

    rows.push({
      id: income.id,
      source: "income",
      label: income.name,
      total: enabled ? round2(total) : 0,
      // Switched off, the times it would have brought from today on.
      occurrences: enabled ? count : timesAhead(income, today, end).length,
      each: plain,
      kind: "income",
      pay,
      enabled,
    });
  }

  return { rows, events, occurrences, spreads, claimed };
}
