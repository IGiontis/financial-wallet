import { getDaysInMonth, startOfDay, startOfMonth, subMonths } from "date-fns";
import { firestoreToDate, monthKey, toISODay } from "../../shared/utils/dates";
import { goalPaid, isEarning, isFromOtherGoal, isGoalContribution, isGoalWithdrawal, isInvestmentContribution, isMoneyMove, isSpending, isTransfer } from "../../shared/utils/moneyModel";
import type { Transaction } from "../../shared/types/IndexTypes";
import { round2 } from "../../shared/utils/rounding";
import { OTHER_CATEGORY_ID } from "../transactions/transactionInsights";

// Derived from transactions already fetched: the Analytics page costs no extra Firestore reads.
// What counts as money in and out lives in shared/utils/moneyModel.

export { isSpending };

const addMonth = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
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

// ─── Savings rate ─────────────────────────────────────────────────────────

/** Weighted by income, not a mean of the monthly rates: a month with €50 of income can't swing it like one with €2,000. */
export function averageSavingsRate(flows: MonthlyFlow[]): number | undefined {
  const income = flows.reduce((s, f) => s + f.income, 0);
  return savingsRate(income, flows.reduce((s, f) => s + f.kept, 0));
}

// ─── Which days the money goes on ─────────────────────────────────────────

export interface SpendingDays {
  /** Total per weekday, index 0 = Monday. */
  weekdayTotals: number[];
  /** The weekday that took the most; the earlier in the week of two equal ones. */
  busiest?: { weekday: number; amount: number };
  /** The single day most was spent on; the earlier of two equal ones. */
  dearest?: { date: Date; amount: number };
}

export function spendingDays(transactions: Transaction[]): SpendingDays {
  const byDay = new Map<string, { date: Date; amount: number }>();
  for (const tx of transactions.filter(isSpending)) {
    const date = startOfDay(firestoreToDate(tx.date));
    const key = toISODay(date);
    byDay.set(key, { date, amount: (byDay.get(key)?.amount ?? 0) + Math.abs(tx.amount) });
  }

  const days = [...byDay.values()].map((day) => ({ ...day, amount: round2(day.amount) })).sort((a, b) => b.amount - a.amount || a.date.getTime() - b.date.getTime());
  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];
  for (const day of days) weekdayTotals[(day.date.getDay() + 6) % 7] += day.amount;
  const rounded = weekdayTotals.map(round2);
  const most = Math.max(...rounded);

  return { weekdayTotals: rounded, busiest: most > 0 ? { weekday: rounded.indexOf(most), amount: most } : undefined, dearest: days[0]?.amount > 0 ? days[0] : undefined };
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
 * same "left" as the Overview's. Both halves of the goals' money are gross (see moneyModel).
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

export interface MonthShare {
  kind: "expense" | "goals" | "savings" | "left";
  amount: number;
  /** Whole; together the shares make 100. */
  percent: number;
}

/**
 * The steps as parts of one whole: what there was to share out or, when more went out than that, all that went out
 * (`short`: by how much).
 */
export function monthShares(steps: WaterfallStep[]): { shares: MonthShare[]; short: number } {
  const taken = (kind: WaterfallStep["kind"]) => round2(steps.filter((s) => s.kind === kind && stepTakes(s)).reduce((sum, s) => sum + Math.abs(s.amount), 0));
  const left = steps.find((s) => s.kind === "result")?.balance ?? 0;
  const parts = [
    { kind: "expense" as const, amount: taken("expense") },
    { kind: "goals" as const, amount: taken("goals") },
    { kind: "savings" as const, amount: taken("savings") },
    { kind: "left" as const, amount: Math.max(left, 0) },
  ].filter((part) => part.amount > 0);
  const whole = parts.reduce((sum, part) => sum + part.amount, 0);
  const exact = parts.map((part) => (part.amount / whole) * 100);
  // Rounded down, then the points missing go to those that lost the most, so they add up to 100.
  const missing = 100 - exact.reduce((sum, n) => sum + Math.floor(n), 0);
  const first = new Set(exact.map((n, i) => ({ i, lost: n - Math.floor(n) })).sort((a, b) => b.lost - a.lost).slice(0, missing).map(({ i }) => i));
  return { shares: parts.map((part, i) => ({ ...part, percent: Math.floor(exact[i]) + (first.has(i) ? 1 : 0) })), short: Math.max(-left, 0) };
}
