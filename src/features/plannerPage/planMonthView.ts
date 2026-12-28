import { differenceInCalendarDays, endOfMonth, getDaysInMonth, isSameMonth, startOfMonth } from "date-fns";
import { planMonths, sliceFlows, type PlanSlice } from "./payCycles";
import { MAX_HORIZON_MONTHS, THIS_MONTH, horizonEnd, type PlanRow, type PlannerEvent, type PlannerHorizon, type PlannerPlan, type ProjectionPoint } from "./plannerUtils";
import { calculateMetrics, filterTransactions } from "../overview/overviewUtils";
import { endOfDay } from "../../shared/utils/dates";
import { round2 } from "../../shared/utils/rounding";
import type { Transaction } from "../../shared/types/IndexTypes";

/** The shortest horizon whose window reaches the end of `month`; undefined past the longest window there is. */
export function horizonForMonth(month: Date, now: Date): PlannerHorizon | undefined {
  const last = endOfMonth(month);
  for (let horizon = THIS_MONTH; horizon <= MAX_HORIZON_MONTHS; horizon++) if (horizonEnd(horizon, now) >= last) return horizon;
  return undefined;
}

/** One calendar month of a plan: its figures, and a line of its own, a day at a time. */
export interface PlanMonth {
  /** Its slice — what it starts with, what comes and goes, what it ends with. */
  slice: PlanSlice;
  /** Money in over the month, positive: pay, one-offs and income lines. */
  in: number;
  /** Money out over the month, positive: bills, goals and instalments, the budget lines. */
  out: number;
  /** The plan cut to the month, drawn by the day whatever the window's own step. */
  view: PlannerPlan;
  /** The plan's rows with what each brings or costs in this month alone — «Τα ποσά σου» for the month. */
  rows: PlanRow[];
  /** How much of a month it is: under 1 for this one, which starts today. */
  monthsCovered: number;
}

/** The row an event is a time of. */
const rowIdOf = (event: PlannerEvent) => event.billId ?? event.incomeId ?? event.goalId ?? event.debtId ?? event.oneOffId;

/**
 * Figures rounded to the cent so that they add up to `target` exactly: each down, then the missing cents to the ones
 * that lost the most. On their own, two lines of 5,4838 print 5,48 + 5,48 under a total of 10,97.
 */
export function apportion(values: number[], target: number): number[] {
  const cents = values.map((v) => Math.floor(Math.round(v * 1e6) / 1e4));
  let missing = Math.round(target * 100) - cents.reduce((sum, c) => sum + c, 0);
  const byLoss = values.map((v, i) => ({ i, loss: v * 100 - cents[i] })).sort((a, b) => b.loss - a.loss);
  for (let k = 0; missing > 0 && byLoss.length > 0; k = (k + 1) % byLoss.length, missing--) cents[byLoss[k].i] += 1;
  for (let k = byLoss.length - 1; missing < 0 && byLoss.length > 0; k = (k - 1 + byLoss.length) % byLoss.length, missing++) cents[byLoss[k].i] -= 1;
  return cents.map((c) => c / 100);
}

/**
 * Each row of the plan cut to the days `from`–`to`: its events inside them, and for a row charged by the day, its days
 * at the walk's own share. The rows add up to that month's slice, to the cent when `totals` is given (`apportion`).
 */
export function rowsBetween(plan: PlannerPlan, from: number, to: number, totals?: { in: number; out: number }): PlanRow[] {
  const byRow = new Map<string, { total: number; count: number }>();
  const add = (id: string, amount: number, count: number) => {
    const entry = byRow.get(id) ?? { total: 0, count: 0 };
    entry.total += amount;
    entry.count += count;
    byRow.set(id, entry);
  };
  for (const event of plan.events) {
    const offset = differenceInCalendarDays(event.date, plan.start);
    const id = rowIdOf(event);
    if (id !== undefined && offset >= from && offset <= to) add(id, event.amount, 1);
  }
  for (const stretch of plan.stretches) {
    const first = Math.max(stretch.from, from);
    const last = Math.min(stretch.to, to);
    let sum = 0;
    for (let offset = first; offset <= last; offset++) {
      const day = new Date(plan.start.getFullYear(), plan.start.getMonth(), plan.start.getDate() + offset);
      sum += stretch.rate / getDaysInMonth(day);
    }
    if (last >= first) add(stretch.rowId, sum, 0);
  }
  const raw = plan.rows.map((row) => (row.enabled ? (byRow.get(row.id)?.total ?? 0) : 0));
  const cut = raw.map(round2);
  if (totals) {
    const side = (pick: (v: number) => boolean, target: number, sign: 1 | -1) => {
      const at = raw.flatMap((v, i) => (pick(v) ? [i] : []));
      apportion(
        at.map((i) => sign * raw[i]),
        target,
      ).forEach((v, k) => (cut[at[k]] = sign * v));
    };
    side((v) => v > 0, totals.in, 1);
    side((v) => v < 0, totals.out, -1);
  }
  return plan.rows.map(({ spent, kept, ...row }, index) => {
    const entry = byRow.get(row.id);
    return {
      ...row,
      total: cut[index],
      ...(row.occurrences !== undefined ? { occurrences: entry?.count ?? 0 } : {}),
      // What a limit has spent and keeps is this month's: a stretch that starts after today has neither.
      ...(spent !== undefined && from === 0 ? { spent, kept } : {}),
    };
  });
}

/**
 * The month `month` falls in, with the figures of `planMonths`. The line is read off the plan's daily walk, not its
 * points: a window of years has one point a month.
 */
export function planMonth(plan: PlannerPlan, month: Date): PlanMonth | undefined {
  const slice = planMonths(plan).find((s) => isSameMonth(s.start, month));
  if (!slice) return undefined;

  const byDay = new Map<number, PlannerEvent[]>();
  for (const event of plan.events) {
    const offset = differenceInCalendarDays(event.date, plan.start);
    if (offset < slice.from || offset > slice.to) continue;
    const bucket = byDay.get(offset);
    if (bucket) bucket.push(event);
    else byDay.set(offset, [event]);
  }
  const points: ProjectionPoint[] = [];
  for (let offset = slice.from; offset <= slice.to; offset++) {
    const date = new Date(plan.start.getFullYear(), plan.start.getMonth(), plan.start.getDate() + offset);
    points.push({ date, balance: round2(plan.daily.balance[offset]), events: byDay.get(offset) ?? [], accruedIn: plan.daily.lineIn[offset], accruedOut: plan.daily.lineOut[offset] } as ProjectionPoint);
  }

  const firstDay = differenceInCalendarDays(slice.start, startOfMonth(slice.start)) + 1;
  const flows = sliceFlows(slice);
  return {
    slice,
    rows: rowsBetween(plan, slice.from, slice.to, flows),
    monthsCovered: round2((getDaysInMonth(slice.start) - firstDay + 1) / getDaysInMonth(slice.start)),
    ...flows,
    view: {
      ...plan,
      start: slice.start,
      end: slice.end,
      points,
      pointStep: "day",
      breaksOn: slice.breaksOn,
      lowestBalance: slice.lowest,
      lowestOn: slice.lowestOn,
    },
  };
}

/** What the records brought and took over some days, both positive. */
export interface MoneySoFar {
  in: number;
  out: number;
}

/** What came and went from `from` to the end of today, as the Overview counts its month; nothing when neither did. */
export function moneySoFar(transactions: Transaction[], from: Date, now: Date): MoneySoFar | undefined {
  const { totalIncome, totalExpenses } = calculateMetrics(filterTransactions(transactions, { start: from, end: endOfDay(now) }));
  const soFar = { in: round2(totalIncome), out: round2(totalExpenses) };
  return soFar.in > 0 || soFar.out > 0 ? soFar : undefined;
}

/** The first month the window holds, and the last a plan can reach. */
export function monthRange(now: Date): { first: Date; last: Date } {
  return { first: startOfMonth(now), last: startOfMonth(horizonEnd(MAX_HORIZON_MONTHS, now)) };
}

/** What a line of a month's in / out list is. */
export type MonthFlowKind = "income" | "bill" | "goal" | "debt" | "oneoff" | "line";

/** One thing behind «Μπαίνουν» or «Βγαίνουν»: its name, its day, its amount. */
export interface MonthFlowItem {
  key: string;
  kind: MonthFlowKind;
  label: string;
  /** Positive, whichever side it is on. */
  amount: number;
  /** The day it lands; absent for a line that runs the whole month, a little a day. */
  date?: Date;
  /** The plan's own event, for a dated one. */
  event?: PlannerEvent;
}

const kindOf = (event: PlannerEvent): MonthFlowKind =>
  event.billId ? "bill" : event.debtId ? "debt" : event.goalId ? "goal" : event.oneOffId ? "oneoff" : event.kind === "income" ? "income" : event.kind;

/** What comes in and goes out in a month, one by one, from the slice of `planMonth`; each side lands on the tile's figure (`apportion`). */
export function monthFlows(month: PlanMonth): { in: MonthFlowItem[]; out: MonthFlowItem[] } {
  const { slice, view } = month;
  const dated = [...slice.payEvents, ...slice.items]
    .map((event, index) => ({ key: `e${index}`, kind: kindOf(event), label: event.label, amount: event.amount, date: event.date, event }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  // Each line's stretches over the month's days, at the walk's own daily share.
  const perRow = new Map<string, number>();
  for (const stretch of view.stretches ?? []) {
    const first = Math.max(stretch.from, slice.from);
    const last = Math.min(stretch.to, slice.to);
    let sum = 0;
    for (let offset = first; offset <= last; offset++) {
      const day = new Date(view.start.getFullYear(), view.start.getMonth(), view.start.getDate() + (offset - slice.from));
      sum += stretch.rate / getDaysInMonth(day);
    }
    if (last >= first) perRow.set(stretch.rowId, (perRow.get(stretch.rowId) ?? 0) + sum);
  }
  const labelOf = new Map(view.rows.map((row) => [row.id, row]));
  // Every item at its raw amount, then apportioned together: the fractions may be the lines' daily shares or a dated
  // amount converted from another currency.
  const side = (sign: 1 | -1, figure: number): MonthFlowItem[] => {
    const items: MonthFlowItem[] = [
      ...dated.filter((item) => sign * item.amount > 0).map((item) => ({ ...item, amount: sign * item.amount })),
      ...[...perRow.entries()]
        .filter(([, v]) => sign * v > 0.000001)
        .map(([rowId, v]) => {
          const row = labelOf.get(rowId);
          return { key: `l${rowId}`, kind: (row?.source === "income" ? "income" : "line") as MonthFlowKind, label: row?.label ?? "", amount: sign * v };
        }),
    ];
    const amounts = apportion(
      items.map((item) => item.amount),
      figure,
    );
    // Only what comes to nothing is left out; it adds nothing to the sum.
    return items.map((item, k) => ({ ...item, amount: amounts[k] })).filter((item) => item.amount !== 0);
  };
  return { in: side(1, month.in), out: side(-1, month.out) };
}
