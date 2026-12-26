import { getDaysInMonth, startOfDay, startOfMonth, startOfWeek, subMonths } from "date-fns";
import { firestoreToDate, monthKey, toISODay, plusDays } from "../../shared/utils/dates";
import { goalPaid, isEarning, isFromOtherGoal, isGoalContribution, isGoalWithdrawal, isInvestmentContribution, isMoneyMove, isSpending, isTransfer } from "../../shared/utils/moneyModel";
import type { Transaction } from "../../shared/types/IndexTypes";
import { round2 } from "../../shared/utils/rounding";

// Derived from transactions already fetched: the Analytics page costs no extra Firestore reads.
// What counts as money in and out lives in shared/utils/moneyModel.

export { isSpending };

const addMonth = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
/** Same day-of-month `n` months away, clamped so the 31st never rolls over. */
const shiftMonths = (d: Date, n: number) => {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), getDaysInMonth(target)), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
};

// ─── Range ───────────────────────────────────────────────────────────────────

export type AnalyticsRange = "1m" | "3m" | "6m" | "12m" | "all";

export const ANALYTICS_RANGES: readonly AnalyticsRange[] = ["1m", "3m", "6m", "12m", "all"] as const;

/** Inclusive lower bound, snapped to a month start so charts show whole months. `null` means "everything on record". */
export function rangeStart(range: AnalyticsRange, now: Date = new Date()): Date | null {
  if (range === "all") return null;
  const months = range === "1m" ? 1 : range === "3m" ? 3 : range === "6m" ? 6 : 12;
  return startOfMonth(subMonths(now, months - 1));
}

export function withinRange(transactions: Transaction[], from: Date | null, to: Date = new Date()): Transaction[] {
  const end = startOfDay(to);
  return transactions.filter((tx) => {
    const d = startOfDay(firestoreToDate(tx.date));
    return (!from || d >= startOfDay(from)) && d <= end;
  });
}

// ─── Monthly flows — the base every time series is built on ──────────────────

export interface MonthlyFlow {
  /** "2026-03" */
  key: string;
  start: Date;
  /** Plain income plus anything withdrawn back out of an investment. */
  income: number;
  /** Real spending only — transfers excluded. */
  expenses: number;
  /** How much of `expenses` goals paid. */
  fromGoals: number;
  /** Gross deposits into non-goal investments. */
  invested: number;
  /** Gross deposits into targeted goals. */
  goals: number;
  /** income − expenses + fromGoals: what you kept, whether it sits in cash or in a goal. */
  net: number;
  /**
   * What was saved: `net` less what went into goals, so invested or left in the bank. A goal's money is set aside
   * to be spent, and money a goal sets free was earned before: neither counts. See `savingsRate`.
   */
  kept: number;
}

/**
 * Percentage of income saved (invested or left in the bank, not set aside for a goal); `undefined` with no income.
 * 2,000 in, 1,200 spent, 300 into a goal, 200 invested, 300 left: 25%.
 */
export function savingsRate(income: number, kept: number): number | undefined {
  return income > 0 ? round2((kept / income) * 100) : undefined;
}

/** Transactions per calendar month. Dense: a quiet month appears with zeroes, or two distant months would be joined up. */
export function monthlyFlows(transactions: Transaction[], from: Date | null, to: Date = new Date()): MonthlyFlow[] {
  const rows = transactions.map((tx) => ({ tx, date: firestoreToDate(tx.date) }));
  const last = startOfMonth(to);

  let first = from ? startOfMonth(from) : undefined;
  if (!first) {
    const earliest = rows.reduce<Date | undefined>((min, r) => (!min || r.date < min ? r.date : min), undefined);
    first = earliest ? startOfMonth(earliest) : last;
  }
  if (first > last) first = last;

  const months: MonthlyFlow[] = [];
  for (let cursor = first; cursor <= last; cursor = addMonth(cursor, 1)) {
    months.push({ key: monthKey(cursor), start: cursor, income: 0, expenses: 0, fromGoals: 0, invested: 0, goals: 0, net: 0, kept: 0 });
  }

  const byKey = new Map(months.map((m) => [m.key, m]));

  for (const { tx, date } of rows) {
    const month = byKey.get(monthKey(date));
    if (!month) continue;
    const amount = Math.abs(tx.amount);

    // Borrowed or lent, or a repayment's principal: it moved a card, it did
    // not come in or go out — see `isMoneyMove`.
    if (isMoneyMove(tx)) continue;

    if (isGoalContribution(tx)) {
      if (!isGoalWithdrawal(tx) && !isFromOtherGoal(tx)) month.goals += amount;
    } else if (isInvestmentContribution(tx)) {
      if (tx.contributionType === "withdrawal") month.income += amount;
      else month.invested += amount;
    } else if (tx.type === "income") {
      month.income += amount;
    } else {
      month.expenses += amount;
      month.fromGoals += goalPaid(tx);
    }
  }

  for (const m of months) {
    m.income = round2(m.income);
    m.expenses = round2(m.expenses);
    m.invested = round2(m.invested);
    m.goals = round2(m.goals);
    m.fromGoals = round2(m.fromGoals);
    m.net = round2(m.income - m.expenses + m.fromGoals);
    m.kept = round2(m.net - m.goals);
  }

  return months;
}

// ─── Cumulative net position ──────────────────────────────────────────────

export interface CumulativePoint {
  key: string;
  start: Date;
  net: number;
  /** Running total of `net` from the start of the window. */
  cumulative: number;
}

export function cumulativeNet(flows: MonthlyFlow[]): CumulativePoint[] {
  let running = 0;
  return flows.map((f) => {
    running += f.net;
    return { key: f.key, start: f.start, net: f.net, cumulative: round2(running) };
  });
}

// ─── Savings rate ─────────────────────────────────────────────────────────

export interface SavingsPoint {
  key: string;
  start: Date;
  income: number;
  net: number;
  kept: number;
  /** Percentage of income saved — see `savingsRate`. `null` for a month with no income at all. */
  rate: number | null;
}

export function savingsRateSeries(flows: MonthlyFlow[]): SavingsPoint[] {
  return flows.map((f) => ({
    key: f.key,
    start: f.start,
    income: f.income,
    net: f.net,
    kept: f.kept,
    rate: savingsRate(f.income, f.kept) ?? null,
  }));
}

/** Weighted by income, not a mean of the monthly rates: a month with €50 of income can't swing it like one with €2,000. */
export function averageSavingsRate(flows: MonthlyFlow[]): number | undefined {
  const income = flows.reduce((s, f) => s + f.income, 0);
  return savingsRate(income, flows.reduce((s, f) => s + f.kept, 0));
}

// ─── Category mix over time ───────────────────────────────────────────────

export const OTHER_CATEGORY_ID = "__other__";

export interface CategoryTrend {
  /** Stack order, biggest spender first. Ends with `__other__` when folded. */
  categoryIds: string[];
  /** One row per month, with a total per id in `categoryIds` (zero when idle). */
  rows: { key: string; start: Date; totals: Record<string, number> }[];
  /** How many real categories `__other__` stands for. */
  otherCount: number;
}

/** Ranks categories over the whole window before splitting per month, so a band keeps its colour and position in every column. */
export function categoryTrend(transactions: Transaction[], flows: MonthlyFlow[], limit = 5): CategoryTrend {
  const spending = transactions.filter(isSpending);

  const overall = new Map<string, number>();
  for (const tx of spending) overall.set(tx.categoryId, (overall.get(tx.categoryId) ?? 0) + Math.abs(tx.amount));

  const ranked = Array.from(overall.entries()).sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, limit).map(([id]) => id);
  const rest = new Set(ranked.slice(limit).map(([id]) => id));
  const categoryIds = rest.size > 0 ? [...top, OTHER_CATEGORY_ID] : top;

  const rows = flows.map((f) => ({
    key: f.key,
    start: f.start,
    totals: Object.fromEntries(categoryIds.map((id) => [id, 0])) as Record<string, number>,
  }));
  const byKey = new Map(rows.map((r) => [r.key, r]));

  for (const tx of spending) {
    const row = byKey.get(monthKey(firestoreToDate(tx.date)));
    if (!row) continue;
    const id = rest.has(tx.categoryId) ? OTHER_CATEGORY_ID : tx.categoryId;
    if (id in row.totals) row.totals[id] += Math.abs(tx.amount);
  }

  for (const row of rows) for (const id of categoryIds) row.totals[id] = round2(row.totals[id]);

  return { categoryIds, rows, otherCount: rest.size };
}

// ─── Day-by-day heatmap ───────────────────────────────────────────────────

export interface HeatmapCell {
  date: Date;
  amount: number;
  count: number;
}

export interface HeatmapWeek {
  start: Date;
  /** Seven slots, index 0 = Monday. `null` outside the window. */
  days: (HeatmapCell | null)[];
}

export interface Heatmap {
  weeks: HeatmapWeek[];
  /** Busiest single day — the scale every cell's intensity is measured against. */
  max: number;
  /** Total per weekday across the window, index 0 = Monday. */
  weekdayTotals: number[];
}

export function spendingHeatmap(transactions: Transaction[], from: Date | null, to: Date = new Date()): Heatmap {
  const rows = transactions.filter(isSpending).map((tx) => ({ date: startOfDay(firestoreToDate(tx.date)), amount: Math.abs(tx.amount) }));

  const end = startOfDay(to);
  let start = from ? startOfDay(from) : undefined;
  if (!start) {
    const earliest = rows.reduce<Date | undefined>((min, r) => (!min || r.date < min ? r.date : min), undefined);
    start = earliest ?? end;
  }
  if (start > end) start = end;

  const totals = new Map<string, { amount: number; count: number }>();
  for (const r of rows) {
    if (r.date < start || r.date > end) continue;
    const k = toISODay(r.date);
    const entry = totals.get(k) ?? { amount: 0, count: 0 };
    entry.amount += r.amount;
    entry.count += 1;
    totals.set(k, entry);
  }

  const weeks: HeatmapWeek[] = [];
  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];
  let max = 0;

  // Start from the Monday on or before the window so every column is a full
  // week and the weekday rows line up.
  for (let cursor = startOfWeek(start, { weekStartsOn: 1 }); cursor <= end; cursor = plusDays(cursor, 7)) {
    const days: (HeatmapCell | null)[] = [];
    for (let i = 0; i < 7; i++) {
      const day = plusDays(cursor, i);
      if (day < start || day > end) {
        days.push(null);
        continue;
      }
      const entry = totals.get(toISODay(day)) ?? { amount: 0, count: 0 };
      days.push({ date: day, amount: round2(entry.amount), count: entry.count });
      weekdayTotals[i] += entry.amount;
      if (entry.amount > max) max = entry.amount;
    }
    weeks.push({ start: cursor, days });
  }

  return { weeks, max: round2(max), weekdayTotals: weekdayTotals.map(round2) };
}

// ─── This month's pace against last month's ───────────────────────────────

export interface PacePoint {
  day: number;
  /** Running total so far this month. `null` after today. */
  current: number | null;
  previous: number | null;
}

export interface MonthPace {
  points: PacePoint[];
  /** Spent so far this month. */
  currentTotal: number;
  /** What last month had reached by this same day — the like-for-like figure. */
  previousToDate: number;
  /** Last month's full-month total. */
  previousTotal: number;
}

export function monthPace(transactions: Transaction[], now: Date = new Date()): MonthPace {
  const spending = transactions.filter(isSpending);
  const currentStart = startOfMonth(now);
  const previousStart = subMonths(currentStart, 1);
  const today = now.getDate();

  const runningTotals = (start: Date): number[] => {
    const perDay = new Array<number>(getDaysInMonth(start)).fill(0);
    for (const tx of spending) {
      const d = firestoreToDate(tx.date);
      if (d.getFullYear() === start.getFullYear() && d.getMonth() === start.getMonth()) perDay[d.getDate() - 1] += Math.abs(tx.amount);
    }
    let run = 0;
    return perDay.map((v) => round2((run += v)));
  };

  const current = runningTotals(currentStart);
  const previous = runningTotals(previousStart);
  const length = Math.max(current.length, previous.length);

  const points: PacePoint[] = [];
  for (let i = 0; i < length; i++) {
    points.push({
      day: i + 1,
      // The line has to stop at today — carrying a flat running total to the end
      // of the month would read as "spent nothing since", not "hasn't happened yet".
      current: i < current.length && i + 1 <= today ? current[i] : null,
      previous: i < previous.length ? previous[i] : null,
    });
  }

  return {
    points,
    currentTotal: current[Math.min(today, current.length) - 1] ?? 0,
    previousToDate: previous[Math.min(today, previous.length) - 1] ?? 0,
    previousTotal: previous[previous.length - 1] ?? 0,
  };
}

// ─── Money flow ──────────────────────────────────────────────────────────

export const FLOW_HUB_ID = "hub";
/** Money put into investments — the one kind of saving. */
export const FLOW_SAVINGS_ID = "savings";
/** Money set aside for a goal: kept apart to be spent on it, so neither spending nor saving. */
export const FLOW_GOALS_ID = "goals";
export const FLOW_LEFTOVER_ID = "leftover";
export const FLOW_DEFICIT_ID = "deficit";
/** Money taken back out of an investment. */
export const FLOW_WITHDRAWALS_ID = "withdrawals";
/** Money taken out of a goal: a source of what was spent, not income. */
export const FLOW_FROM_GOALS_ID = "fromGoals";

export interface FlowNode {
  /** Unique across the whole diagram — see the prefixing note below. */
  id: string;
  kind: "income" | "hub" | "expense" | "savings" | "goals" | "leftover";
  /** Set when the node stands for a real category, for labelling. */
  categoryId?: string;
  value: number;
}

export interface FlowLink {
  source: string;
  target: string;
  value: number;
}

export interface MoneyFlow {
  nodes: FlowNode[];
  links: FlowLink[];
  /** Everything that came in, including any drawn from goals and reserves. */
  total: number;
  otherCount: number;
}

/**
 * Every euro that came in and where it ended up. Node ids are prefixed by side (`in:` / `out:`): a category used
 * on both would make a cycle, which a Sankey cannot lay out. When more went out than came in, the shortfall
 * enters as its own source, so the diagram balances.
 */
export function moneyFlow(transactions: Transaction[], limit = 6): MoneyFlow | undefined {
  const incomeByCategory = new Map<string, number>();
  const spendByCategory = new Map<string, number>();
  let withdrawals = 0;
  let fromGoals = 0;
  let invested = 0;
  let goals = 0;

  for (const tx of transactions) {
    const amount = Math.abs(tx.amount);
    if (isMoneyMove(tx)) continue;
    if (isTransfer(tx)) {
      if (isGoalWithdrawal(tx)) fromGoals += amount;
      else if (tx.contributionType === "withdrawal") withdrawals += amount;
      else if (isGoalContribution(tx)) goals += amount;
      else invested += amount;
    } else if (tx.type === "income") {
      incomeByCategory.set(tx.categoryId, (incomeByCategory.get(tx.categoryId) ?? 0) + amount);
    } else {
      spendByCategory.set(tx.categoryId, (spendByCategory.get(tx.categoryId) ?? 0) + amount);
    }
  }

  const rankedSpend = Array.from(spendByCategory.entries()).sort((a, b) => b[1] - a[1]);
  const topSpend = rankedSpend.slice(0, limit);
  const foldedSpend = rankedSpend.slice(limit);
  const otherSpend = foldedSpend.reduce((s, [, v]) => s + v, 0);

  const totalSpend = rankedSpend.reduce((s, [, v]) => s + v, 0);
  const earned = Array.from(incomeByCategory.values()).reduce((s, v) => s + v, 0) + withdrawals + fromGoals;
  const balance = earned - totalSpend - invested - goals;

  if (earned === 0 && totalSpend === 0 && invested === 0 && goals === 0) return undefined;

  const deficit = balance < 0 ? -balance : 0;
  const leftover = balance > 0 ? balance : 0;
  const total = earned + deficit;

  const nodes: FlowNode[] = [{ id: FLOW_HUB_ID, kind: "hub", value: round2(total) }];
  const links: FlowLink[] = [];

  const addSource = (id: string, value: number, categoryId?: string) => {
    if (value <= 0) return;
    nodes.push({ id, kind: "income", categoryId, value: round2(value) });
    links.push({ source: id, target: FLOW_HUB_ID, value: round2(value) });
  };

  for (const [categoryId, value] of Array.from(incomeByCategory.entries()).sort((a, b) => b[1] - a[1])) {
    addSource(`in:${categoryId}`, value, categoryId);
  }
  addSource(FLOW_WITHDRAWALS_ID, withdrawals);
  addSource(FLOW_FROM_GOALS_ID, fromGoals);
  addSource(FLOW_DEFICIT_ID, deficit);

  const addSink = (id: string, kind: FlowNode["kind"], value: number, categoryId?: string) => {
    if (value <= 0) return;
    nodes.push({ id, kind, categoryId, value: round2(value) });
    links.push({ source: FLOW_HUB_ID, target: id, value: round2(value) });
  };

  for (const [categoryId, value] of topSpend) addSink(`out:${categoryId}`, "expense", value, categoryId);
  addSink(`out:${OTHER_CATEGORY_ID}`, "expense", otherSpend, OTHER_CATEGORY_ID);
  // Apart: a goal's money is set aside to be spent, an investment's is saved.
  addSink(FLOW_GOALS_ID, "goals", goals);
  addSink(FLOW_SAVINGS_ID, "savings", invested);
  addSink(FLOW_LEFTOVER_ID, "leftover", leftover);

  return { nodes, links, total: round2(total), otherCount: foldedSpend.length };
}

export interface CategoryDelta {
  categoryId: string;
  current: number;
  previous: number;
  /** current − previous. Positive means you spent more this time. */
  delta: number;
}

/**
 * Every category's spend in `[from, to]` against the window of equal length just before it, sorted by the size
 * of the change, not of the category.
 */
export function categoryDeltas(transactions: Transaction[], from: Date | null, to: Date = new Date()): CategoryDelta[] {
  // "All time" has nothing before it to compare against.
  if (!from) return [];

  // Shifted by whole months, not elapsed days, which would straddle month boundaries and drop days. Both ends move,
  // so a window that stops today is compared with the same stretch of the earlier months.
  const months = (to.getFullYear() * 12 + to.getMonth()) - (from.getFullYear() * 12 + from.getMonth()) + 1;
  const previousFrom = shiftMonths(from, -months);
  const previousTo = shiftMonths(to, -months);

  const sum = (rows: Transaction[]) => {
    const totals = new Map<string, number>();
    for (const tx of rows.filter(isSpending)) totals.set(tx.categoryId, round2((totals.get(tx.categoryId) ?? 0) + Math.abs(tx.amount)));
    return totals;
  };

  const current = sum(withinRange(transactions, from, to));
  const previous = sum(withinRange(transactions, previousFrom, previousTo));

  const rows = Array.from(new Set([...current.keys(), ...previous.keys()]))
    .map((categoryId) => {
      const now = current.get(categoryId) ?? 0;
      const before = previous.get(categoryId) ?? 0;
      return { categoryId, current: now, previous: before, delta: round2(now - before) };
    })
    .filter((row) => row.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  // Nothing at all in the earlier window is no comparison, not "everything went up".
  return rows.every((row) => row.previous === 0) ? [] : rows;
}

// ─── Small multiples ─────────────────────────────────────────────────────────

export interface CategorySeries {
  categoryId: string;
  total: number;
  /** One figure per month of `flows`, in the same order. */
  points: number[];
  /** Last month against the mean of the ones before it, as a share. */
  trend: number;
}

/** A short series per category, for drawing side by side. */
export function categorySeries(transactions: Transaction[], flows: MonthlyFlow[], limit = 12, now: Date = new Date()): CategorySeries[] {
  const index = new Map(flows.map((flow, i) => [flow.key, i]));
  const byCategory = new Map<string, number[]>();

  for (const tx of transactions.filter(isSpending)) {
    const at = index.get(monthKey(firestoreToDate(tx.date)));
    if (at === undefined) continue;

    const points = byCategory.get(tx.categoryId) ?? Array.from({ length: flows.length }, () => 0);
    points[at] = round2(points[at] + Math.abs(tx.amount));
    byCategory.set(tx.categoryId, points);
  }

  // The month in progress is only part spent: the line draws it, but the percentage is read off the last finished month.
  const currentKey = monthKey(now);
  const complete = flows.length > 0 && flows[flows.length - 1].key === currentKey ? flows.length - 1 : flows.length;

  return Array.from(byCategory, ([categoryId, points]) => {
    const total = round2(points.reduce((sum, n) => sum + n, 0));
    const settled = points.slice(0, complete);
    const last = settled[settled.length - 1] ?? 0;
    const earlier = settled.slice(0, -1);
    const baseline = earlier.length > 0 ? earlier.reduce((sum, n) => sum + n, 0) / earlier.length : 0;

    return { categoryId, total, points, trend: baseline > 0 ? round2((last - baseline) / baseline) : 0 };
  })
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

// ─── Waterfall ───────────────────────────────────────────────────────────────

/** The steps that are not categories: the page labels them itself, as the category lookup would say "Uncategorised". */
export const WATERFALL_INCOME_ID = "income";
export const WATERFALL_LEFTOVER_ID = "leftover";
/** Money put into investments. Underscored like `OTHER_CATEGORY_ID`, so no category id can collide with it. */
export const WATERFALL_SAVINGS_ID = "__savings__";
/** Money set aside for goals — its own step, not saving. */
export const WATERFALL_GOALS_ID = "__goals__";
/** Money taken out of goals — beside the income, never part of it. */
export const WATERFALL_FROM_GOALS_ID = "__from_goals__";

export interface WaterfallStep {
  id: string;
  /** Signed: income and what goals gave are positive, each cost negative. */
  amount: number;
  /** Running total after this step. */
  balance: number;
  /** "savings" is money moved into investments, "goals" money moved for goals: neither is spending. */
  kind: "income" | "expense" | "savings" | "goals" | "result";
}

/** Whether a step comes off the running total: a cost, or money put away. */
export const stepTakes = (step: WaterfallStep) => step.kind === "expense" || ((step.kind === "savings" || step.kind === "goals") && step.amount < 0);

/**
 * Income, what came out of goals, each large category taken off, then goals, investments, and what is left: the
 * same "left" as the Sankey's and the Overview's. Both halves of the goals' money are gross (see moneyModel).
 */
export function spendingWaterfall(transactions: Transaction[], limit = 6): WaterfallStep[] {
  const deposits = transactions.filter((tx) => isTransfer(tx) && !isMoneyMove(tx) && tx.contributionType !== "withdrawal");
  const sum = (rows: Transaction[]) => round2(rows.reduce((total, tx) => total + Math.abs(tx.amount), 0));
  const income = sum(transactions.filter(isEarning));
  const fromGoals = sum(transactions.filter(isGoalWithdrawal));
  const goals = sum(deposits.filter(isGoalContribution));
  const savings = sum(deposits.filter((tx) => !isGoalContribution(tx)));

  const totals = new Map<string, number>();
  for (const tx of transactions.filter(isSpending)) totals.set(tx.categoryId, round2((totals.get(tx.categoryId) ?? 0) + Math.abs(tx.amount)));

  const ranked = Array.from(totals, ([categoryId, amount]) => ({ categoryId, amount })).sort((a, b) => b.amount - a.amount);
  const top = ranked.slice(0, limit);
  const rest = round2(ranked.slice(limit).reduce((sum, row) => sum + row.amount, 0));

  const steps: WaterfallStep[] = [];
  let balance = income;
  steps.push({ id: WATERFALL_INCOME_ID, amount: income, balance, kind: "income" });
  if (fromGoals > 0) {
    balance = round2(balance + fromGoals);
    steps.push({ id: WATERFALL_FROM_GOALS_ID, amount: fromGoals, balance, kind: "goals" });
  }

  for (const row of top) {
    balance = round2(balance - row.amount);
    steps.push({ id: row.categoryId, amount: -row.amount, balance, kind: "expense" });
  }
  if (rest > 0) {
    balance = round2(balance - rest);
    steps.push({ id: OTHER_CATEGORY_ID, amount: -rest, balance, kind: "expense" });
  }
  if (goals > 0) {
    balance = round2(balance - goals);
    steps.push({ id: WATERFALL_GOALS_ID, amount: -goals, balance, kind: "goals" });
  }
  if (savings > 0) {
    balance = round2(balance - savings);
    steps.push({ id: WATERFALL_SAVINGS_ID, amount: -savings, balance, kind: "savings" });
  }

  steps.push({ id: WATERFALL_LEFTOVER_ID, amount: balance, balance, kind: "result" });
  return steps;
}

// ─── Committed against free ──────────────────────────────────────────────────

export interface CommittedMonth {
  key: string;
  start: Date;
  /** Bills and money put into goals — decided before the month began. */
  committed: number;
  /** Everything else you spent. */
  free: number;
  /** Share of the month's outgoings that was already spoken for. */
  share: number;
}

/** How much of each month's spending was already decided before the month started. */
export function committedSplit(transactions: Transaction[], flows: MonthlyFlow[]): CommittedMonth[] {
  const index = new Map(flows.map((flow, i) => [flow.key, i]));
  const rows = flows.map((flow) => ({ key: flow.key, start: flow.start, committed: 0, free: 0, share: 0 }));

  for (const tx of transactions) {
    const at = index.get(monthKey(firestoreToDate(tx.date)));
    if (at === undefined) continue;

    // Bills are committed by contract, goal deposits by intention. Both are
    // decided ahead of the month rather than inside it.
    if (isFromOtherGoal(tx)) continue;
    if (isGoalContribution(tx) && tx.contributionType !== "withdrawal") rows[at].committed += Math.abs(tx.amount);
    else if (isSpending(tx)) {
      if (tx.billId) rows[at].committed += Math.abs(tx.amount);
      else rows[at].free += Math.abs(tx.amount);
    }
  }

  return rows.map((row) => {
    const committed = round2(row.committed);
    const free = round2(row.free);
    const total = committed + free;
    return { ...row, committed, free, share: total > 0 ? round2(committed / total) : 0 };
  });
}
