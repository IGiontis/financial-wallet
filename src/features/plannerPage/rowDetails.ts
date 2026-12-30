import type { TFunction } from "i18next";
import type { InvestmentGoalWithStats } from "../../shared/types/IndexTypes";
import { dateFormat } from "../../shared/utils/dates";
import { collected } from "../budget/goalHolding";
import { goalPlanStart } from "../budget/investmentsUtils";
import type { RowDate, RowFact } from "./components/PlanRowSheet";
import { lineWhenLabel } from "./lineWhen";
import type { BudgetLine, PlannerEvent, PlanRow } from "./plannerUtils";

// What the sheet of one of the plan's rows says (`PlanRowSheet`), from the plan's own rows and events.

interface RowContext {
  t: TFunction;
  lang: string;
  formatCurrency: (n: number) => string;
  goals: InvestmentGoalWithStats[];
  lines: BudgetLine[];
  /** The events of the months on screen, how many months those are, and how that is written. */
  events: PlannerEvent[];
  months: number;
  monthsLabel: string;
  today: Date;
}

/** What a row is made of, for its sheet. */
export function rowFacts(row: PlanRow, { t, lang, formatCurrency, goals, lines, events, months, monthsLabel, today }: RowContext): RowFact[] {
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;
  const facts: RowFact[] = [[t("planner.factTotal", { months: monthsLabel }), row.enabled ? signed(row.total) : t("planner.offRow")]];
  // A goal's figures come from the Goals page's own stats. Only a one-time goal has an amount to reach: on a monthly or
  // yearly one `targetAmount` is each period's, so nothing is "left", and an open-ended one has no amount at all.
  const goal = row.source === "goal" ? goals.find((g) => g.id === row.id) : undefined;
  if (goal) {
    const saved = collected(goal);
    const amount = goal.goalType === "targeted" && goal.targetAmount ? goal.targetAmount : undefined;
    const every = goal.targetPeriod === "monthly" || goal.targetPeriod === "yearly" ? goal.targetPeriod : undefined;
    if (amount !== undefined) facts.push([t("planner.factGoalTarget"), every ? t(`planner.factGoalEvery_${every}`, { amount: formatCurrency(amount) }) : formatCurrency(amount)]);
    facts.push([t("planner.factGoalSaved"), formatCurrency(saved)]);
    if (amount !== undefined && !every) facts.push([t("planner.factGoalLeft"), formatCurrency(Math.max(amount - saved, 0))]);
  }
  if (row.each !== undefined) facts.push([t("planner.factEach"), formatCurrency(row.each)]);
  else if (row.perMonth !== undefined) facts.push([t("planner.factPerMonth"), formatCurrency(Math.abs(row.perMonth))]);
  if (row.occurrences !== undefined) facts.push([t("planner.factTimes"), String(row.occurrences)]);
  // The monthly average, only over two months or more: half a month would turn 85 € of power into 163 € a month.
  if (row.enabled && row.total !== 0 && months >= 2) facts.push([t("planner.factAverage"), formatCurrency(Math.abs(row.total) / months)]);
  // A goal meant to start later says from when: the reason nothing is asked before it.
  const planStart = goal ? goalPlanStart(goal, today) : undefined;
  if (planStart) facts.push([t("goals.planFromShort"), dateFormat("day", lang).format(planStart)]);
  const season = row.source === "line" ? lineWhenLabel(lines.find((l) => l.id === row.id), t, lang) : undefined;
  if (season) facts.push([t("planner.factSeason"), season]);
  // A zero row says why it is zero. "×0" would be true and useless.
  if (row.note) facts.push([t("planner.factNote"), t(`planner.note_${row.note}`)]);
  const next = events.find((e) => (e.incomeId === row.id || e.billId === row.id) && !e.late && e.date >= today);
  if (next) facts.push([t("planner.factNext"), dateFormat("dayShort", lang).format(next.date)]);
  return facts;
}

/** Every day a row lands on in the window, from the plan's own events. */
export const rowDates = (row: PlanRow, events: PlannerEvent[]): RowDate[] =>
  events
    .filter((e) => {
      if (row.source === "income") return e.incomeId === row.id;
      if (row.source === "bill") return e.billId === row.id;
      if (row.source === "debt") return e.debtId === row.id || (e.occurrenceKey?.startsWith(`loan:${row.id}:`) ?? false);
      if (row.source === "oneoff") return e.occurrenceKey ? e.occurrenceKey.startsWith(`oneoff:${row.id}:`) : e.kind === "income" && e.label === row.label;
      if (row.source === "goal") return e.goalId === row.id;
      return false;
    })
    .map((e) => ({ date: (e.late && e.expected) || e.date, amount: e.amount, late: e.late }));

/** Its part of everything on its own side of the plan, in percent. */
export const rowShare = (row: PlanRow, rows: PlanRow[]): number | undefined => {
  const sameSide = rows.filter((r) => r.enabled && (row.total < 0 ? r.total < 0 : r.total > 0));
  const whole = sameSide.reduce((sum, r) => sum + Math.abs(r.total), 0);
  return whole > 0 && row.total !== 0 ? (Math.abs(row.total) / whole) * 100 : undefined;
};

/** The section of «Τα ποσά σου» it is listed under. */
export const rowGroup = (row: PlanRow, t: TFunction): string | undefined =>
  row.source === "bill" ? t("planner.groupBills") : row.source === "goal" ? t("planner.groupGoals") : row.source === "debt" ? t(row.kind === "income" ? "debts.plannerGroupIn" : "debts.plannerGroup") : row.source === "line" ? t("planner.groupMine") : undefined;
