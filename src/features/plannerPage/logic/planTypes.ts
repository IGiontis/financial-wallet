import type { Actuals, ResolvedOccurrence } from "../plannerActuals";
import type { Income } from "../../incomes/incomesUtils";
import type { BillWithStatus, DebtWithStatus, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import type { BudgetLine } from "./lines";
import type { PointStep, PlannerHorizon } from "./horizon";
import type { OneOff } from "./oneOffs";

export type PlannerEventKind = "income" | "bill" | "goal";

export interface PlannerEvent {
  kind: PlannerEventKind;
  label: string;
  /** Positive is money arriving, negative is money leaving. */
  amount: number;
  date: Date;
  billId?: string;
  /** The income from «Έσοδα» this is a time of. */
  incomeId?: string;
  /** The goal this puts money aside for — two goals can share a name. */
  goalId?: string;
  /** The debt this pays, or the money lent this brings back. */
  debtId?: string;
  /** Who paid a goal for you, when this pays them back (a debt with `forGoalId`): its label is then the goal's name. */
  paidBy?: string;
  /** The one-off this is a time of. */
  oneOffId?: string;
  /** A time of the salary: the plan is cut at pay day (`payCycles`), and "until pay day" runs to it (`paydayOutlook`). */
  pay?: boolean;
  /** Days of slack from the bill's own grace period. Zero means the due date is the hard limit. */
  graceDays?: number;
  /** Last day it can be paid. Only differs from `date` when there is grace. */
  deadline?: Date;
  /** Bill whose due date has already gone. */
  overdue?: boolean;
  /** Set when the plan checked this one against the records — see `plannerActuals`. */
  occurrenceKey?: string;
  /** Its day has passed and it has not come: held in the plan from today. */
  late?: boolean;
  /** The day it was expected, when it now sits on another. */
  expected?: Date;
}

/**
 * A row charged by the day over a run of day offsets, both ends included. `rate` is the month's signed figure; a day
 * takes `rate / days in its month`, as the walk adds it. Kept so one month can say what each such row cost in it.
 */
export interface RateStretch {
  rowId: string;
  from: number;
  to: number;
  rate: number;
}

/** "income": an income from «Έσοδα», the salary among them. */
export type PlanRowSource = "income" | "bill" | "goal" | "line" | "debt" | "oneoff";

/** One line of the plan as the page lists it: what it is, and what it costs over the window. */
export interface PlanRow {
  id: string;
  source: PlanRowSource;
  label: string;
  /** Signed total across the whole window. Zero when switched off. */
  total: number;
  /** Times it lands. Absent for the budget lines, which accrue by the day. */
  occurrences?: number;
  /** Signed monthly figure, for rows entered as a rate rather than as dates. */
  perMonth?: number;
  /** Which side a line was entered on. The sign of `perMonth` cannot say: at zero, while it is retyped, a line is neither. */
  kind?: BudgetLine["kind"];
  /** An income: what one time of it brings — its figure, or a variable one's mean. */
  each?: number;
  /** A budget line with categories: what this month has spent under them, against its `perMonth`. */
  spent?: number;
  /** The same line: what the plan still keeps for the rest of this month (`keptOfLimit`). */
  kept?: number;
  /** The income marked «ο μισθός μου». */
  pay?: boolean;
  /** Why a row costs nothing in this window: the row stays, or the bill would look as if it had gone missing. */
  note?: "paid" | "undated" | "undatedReturn" | "funded" | "outofseason" | "paused" | "later";
  enabled: boolean;
}

export interface ProjectionPoint {
  date: Date;
  balance: number;
  events: PlannerEvent[];
  /** Budget-line money accrued since the previous point, positive. The lines produce no events, so bars built from events alone miss it. */
  accruedIn: number;
  accruedOut: number;
}

/**
 * The walk itself, one entry per day of the window (index 0 is today), whatever the points are sampled at: the eve of a
 * pay day is one particular day, and at weekly sampling usually not a point.
 */
export interface DailyWalk {
  /** Balance at the end of each day, unrounded — the figure each point rounds. */
  balance: Float64Array;
  /** What the budget lines accrued on each day, each side, positive. */
  lineIn: Float64Array;
  lineOut: Float64Array;
}

export type PlannerVerdict = "ok" | "tight" | "short";

export interface PlannerPlan {
  start: Date;
  end: Date;
  /** Whole months the horizon asked for. */
  months: number;
  /** Days covered, today included. */
  days: number;
  /** Months of budget the window actually contains — the current one is part-spent. */
  monthsCovered: number;
  /** What the user says is in hand at the start. Nothing derives it. */
  openingBalance: number;
  rows: PlanRow[];
  events: PlannerEvent[];
  incomeTotal: number;
  billsTotal: number;
  goalsTotal: number;
  budgetTotal: number;
  debtsTotal: number;
  outgoingTotal: number;
  /** Income less outgoings across the window, before the opening balance. */
  net: number;
  endingBalance: number;
  points: ProjectionPoint[];
  /** How far apart those points are — the page labels them accordingly. */
  pointStep: PointStep;
  /** Every day of the walk, for the questions a sampled line cannot answer — see `DailyWalk`. */
  daily: DailyWalk;
  /** What the rows charged by the day run at, and over which days — see `RateStretch`. */
  stretches: RateStretch[];
  lowestBalance: number;
  /** The first day `lowestBalance` is reached. Rarely `breaksOn`, the first day under zero: never print one's figure beside the other's day. */
  lowestOn: Date;
  breaksOn?: Date;
  /** The outgoing that tipped it under, when one thing did it. */
  breakingEvent?: PlannerEvent;
  /** Every expected income, loan instalment and one-off near today, with what became of it. Empty when built without the records. */
  occurrences: ResolvedOccurrence[];
  /** Read off the running balance, money in hand included: `ok` never goes under zero, `tight` does but ends above, `short` ends under. */
  verdict: PlannerVerdict;
  /** `net` when it is positive, before the money you start with. Not the verdict's figure: say what it is when it is shown. */
  surplus: number;
  /** How far `net` falls short, before the money you start with. Secondary, like `surplus`. */
  shortfall: number;
  /** How deep the running line goes under zero, when it does. */
  dip: number;
  /** What is left per day on top of everything already budgeted. */
  safeDailySpend: number;
}

export interface PlanInput {
  bills: BillWithStatus[];
  goals: InvestmentGoalWithStats[];
  /** The user's monthly costs. A line of kind "income" left by an older Planner is passed by. */
  lines?: BudgetLine[];
  /** Dated arrivals — a fourteenth salary, a coupon every three months. */
  oneOffs?: OneOff[];
  /** Only what the user owes — see `plannableDebts`. */
  debts?: DebtWithStatus[];
  /** Money the user lent and is owed back — see `receivableDebts`. Counted as coming in on its due date. */
  owedToMe?: DebtWithStatus[];
  /** The regular money in, as «Έσοδα» keeps it, the salary included. Archived ones count nowhere. */
  incomes?: Income[];
  openingBalance?: number;
  /** Rows switched off: a bill's, goal's, debt's, line's or one-off's id, or an income's. */
  skipIds?: ReadonlySet<string>;
  horizon?: PlannerHorizon;
  now?: Date;
  /**
   * The records, and the user's word on single occurrences: one that has come is not counted again, one that is late is
   * not forgotten. Absent, every appointment is taken at its word.
   */
  actuals?: Actuals;
}
