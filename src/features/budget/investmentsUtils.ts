import type { GoalPlace, InvestmentGoal, InvestmentContribution, InvestmentGoalWithStats, InvestmentGoalStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate as toDate, monthNumber, parseISODay, startOfDay } from "../../shared/utils/dates";
import { cleanLine, textKey } from "../../shared/utils/cleanText";
import { floorCents, round2 } from "../../shared/utils/rounding";
import { PUT_ASIDE } from "./goalCategory";
import { isSavingsGoal } from "./goalKinds";

/**
 * Every contribution's date read once, a month as one integer (`year × 12 + month`), so the carryover walks read a map
 * instead of scanning the list and parsing dates for every past month.
 */
interface DatedContribution {
  month: number;
  year: number;
  /** Midnight of its day: records of one day have no order among them. */
  day: number;
  time: number;
  deposit: boolean;
  amount: number;
}

function read(contributions: InvestmentContribution[]): DatedContribution[] {
  return contributions.map((c) => {
    const date = toDate(c.date);
    return {
      month: date.getFullYear() * 12 + date.getMonth(),
      year: date.getFullYear(),
      day: startOfDay(date).getTime(),
      time: date.getTime(),
      deposit: c.contributionType === "deposit",
      amount: c.amount,
    };
  });
}

/** Net per period — deposits less withdrawals — keyed by the given period, to the cent. */
function netBy(dated: DatedContribution[], key: (row: DatedContribution) => number): Map<number, number> {
  const totals = new Map<number, number>();
  for (const row of dated) {
    const at = key(row);
    totals.set(at, (totals.get(at) ?? 0) + (row.deposit ? row.amount : -row.amount));
  }
  for (const [at, total] of totals) totals.set(at, round2(total));
  return totals;
}

/**
 * What an investment made, by month: what came out beyond what was in it, which leaves it empty and never below. Settled at
 * the end of each day once something has gone in; before that at the end of the month, so a withdrawal typed days ahead of
 * its deposit is no gain. `netWorthSeries` settles it the same way.
 */
function gainsBy(dated: DatedContribution[]): Map<number, number> {
  const gains = new Map<number, number>();
  const netByDay = netBy(dated, (row) => row.day);
  const firstDeposit = Math.min(...dated.filter((row) => row.deposit).map((row) => row.day));
  let held = 0;
  let last: number | undefined;
  const settle = (month: number) => {
    if (held < 0) gains.set(month, round2((gains.get(month) ?? 0) - held));
    held = Math.max(held, 0);
  };
  for (const day of [...netByDay.keys()].sort((a, b) => a - b)) {
    const month = monthNumber(new Date(day));
    if (last !== undefined && month !== last) settle(last);
    held = round2(held + netByDay.get(day)!);
    if (day >= firstDeposit) settle(month);
    last = month;
  }
  if (last !== undefined) settle(last);
  return gains;
}

/** The net of each period without what was gain: taking a gain is not taking back what was put in. */
function withoutGains(net: Map<number, number>, gains: Map<number, number>, period: (month: number) => number): Map<number, number> {
  const own = new Map(net);
  for (const [month, gain] of gains) own.set(period(month), round2((own.get(period(month)) ?? 0) + gain));
  return own;
}

// ─── A deadline, in monthly slices ───────────────────────────────────────────

export interface DeadlinePace {
  /** Months still to save in, this one included. Zero once the deadline's month has gone. */
  monthsLeft: number;
  /** The level monthly figure: what each month from this one to the deadline's asks for. */
  perMonth: number;
  /** What this month still wants, after what has already gone in this month. */
  thisMonth: number;
}

/**
 * The one rule for a goal with a deadline (Goals, the Planner): a slice for this month and each up to the deadline's own; due
 * now or overdue, all of it now. Levelled from the start of the month: this month's deposits count towards its slice, extra
 * lowers the later ones, money taken out is spread. This month takes the rounding, so the slices add up to what is left.
 */
export function deadlinePace(remaining: number, deadline: Date, savedThisMonth = 0, now: Date = new Date()): DeadlinePace {
  const monthsAhead = (deadline.getFullYear() - now.getFullYear()) * 12 + (deadline.getMonth() - now.getMonth());
  const monthsLeft = Math.max(monthsAhead + 1, 0);
  const owed = Math.max(round2(remaining), 0);
  if (owed === 0) return { monthsLeft, perMonth: 0, thisMonth: 0 };

  // Due this month, or overdue: this month is the only one there is, so its
  // figure is simply what is still owed.
  if (monthsLeft <= 1) return { monthsLeft, perMonth: owed, thisMonth: owed };

  const already = Math.max(round2(savedThisMonth), 0);
  const level = (owed + already) / monthsLeft;

  // This month has already had its slice, and more: nothing more is asked of
  // it, and the months after it share what is left.
  if (already >= level) return { monthsLeft, perMonth: round2(owed / (monthsLeft - 1)), thisMonth: 0 };

  // To the nearest cent, unless that would promise the later months more than is left — €0.05 over seven months is not six
  // slices of a cent: then they take the cent below and this month the rest.
  const nearest = round2(level);
  const perMonth = nearest * (monthsLeft - 1) > owed ? floorCents(owed / (monthsLeft - 1)) : nearest;
  const thisMonth = Math.min(Math.max(round2(owed - perMonth * (monthsLeft - 1)), 0), owed);
  return { monthsLeft, perMonth, thisMonth };
}

/** The day a goal's saving is meant to start, when that is still ahead of today. */
export function goalPlanStart(goal: Pick<InvestmentGoal, "planFrom">, today: Date): Date | undefined {
  const start = goal.planFrom ? parseISODay(goal.planFrom) : null;
  return start && startOfDay(start) > startOfDay(today) ? startOfDay(start) : undefined;
}

/** The target level over the months from the goal's start — the month it was made, or its later `planFrom` — to its deadline's. */
function goalPlan(goal: Pick<InvestmentGoal, "createdAt" | "planFrom">, target: number, deadline: Date) {
  const plan = goal.planFrom ? parseISODay(goal.planFrom) : null;
  const first = Math.max(monthNumber(toDate(goal.createdAt)), plan ? monthNumber(plan) : 0);
  const months = Math.max(monthNumber(deadline) - first + 1, 1);
  /** What must be in once so many of the months are gone. */
  const by = (gone: number) => round2((target * Math.min(Math.max(gone, 0), months)) / months);
  return { first, months, by };
}

/**
 * Where a goal with a deadline should be by now, by its plan (`goalPlan`). Behind is short of the months gone by; ahead is past this month's share too, which has until
 * the month's end to come in. `should` is the figure `gap` is measured from: the months gone by, or this month's end.
 */
export function goalPlace(goal: Pick<InvestmentGoal, "createdAt" | "planFrom">, target: number, collected: number, deadline: Date, now: Date = new Date()): GoalPlace {
  const { first, by } = goalPlan(goal, target, deadline);
  const gone = monthNumber(now) - first;
  const [due, soon] = [by(gone), by(gone + 1)];
  if (collected < due) return { should: due, gap: round2(collected - due), collected };
  return { should: soon, gap: Math.max(round2(collected - soon), 0), collected };
}

export interface GoalStep {
  amount: number;
  /** The last day it can go in and still be on the plan: a month's end, or the deadline. */
  by: Date;
}

/**
 * What to put in next: up to the plan's figure for this month's end — the same `goalPlace` marks — or the first later one not
 * reached yet. A repeating goal: what it still wants for this month or year, with what it owes from before. Nothing for one full, ended, with no deadline or past it.
 */
export function goalNextStep(goal: InvestmentGoalWithStats, now: Date = new Date()): GoalStep | undefined {
  if (goal.ended || goal.isCompleted) return undefined;
  const [year, month] = [now.getFullYear(), now.getMonth()];
  if (goal.targetPeriod === "monthly" || goal.targetPeriod === "yearly") {
    if (!goal.remaining || goalPlanStart(goal, now)) return undefined;
    return { amount: goal.remaining, by: goal.targetPeriod === "yearly" ? new Date(year, 12, 0) : new Date(year, month + 1, 0) };
  }
  const deadline = toDate(goal.deadline);
  if (!goal.place || !goal.targetAmount || !deadline || startOfDay(deadline) < startOfDay(now)) return undefined;

  const { first, months, by } = goalPlan(goal, goal.targetAmount, deadline);
  let gone = Math.max(monthNumber(now) - first, 0) + 1;
  while (gone < months && by(gone) <= goal.place.collected) gone++;
  const amount = round2(by(gone) - goal.place.collected);
  if (amount <= 0) return undefined;
  // From this month, as `monthNumber` counts: day 0 of the month after.
  const monthEnd = new Date(year, month + (first + gone - monthNumber(now)), 0);
  return { amount, by: monthEnd < deadline ? monthEnd : startOfDay(deadline) };
}

/** What the goal paid of expenses while it ran — not what closing it wrote, which `ended` keeps. */
function spentBefore(goal: InvestmentGoal, contributions: InvestmentContribution[]): number {
  const closing = new Set(goal.ended?.contributionIds);
  return round2(contributions.reduce((sum, c) => (c.contributionType === "withdrawal" && c.paidExpenseId && !closing.has(c.id) ? sum + c.amount : sum), 0));
}

function goalStats(goal: InvestmentGoal, contributions: InvestmentContribution[]): InvestmentGoalWithStats {
  const dated = read(contributions);

  // ── Totals ────────────────────────────────────────────────────────────────
  let totalDeposited = 0;
  let totalWithdrawn = 0;
  let contributionCount = 0;
  let withdrawalCount = 0;
  // The newest, found by walking once: sorting would parse every date twice per comparison.
  let newest: number | undefined;

  for (const row of dated) {
    if (row.deposit) {
      totalDeposited += row.amount;
      contributionCount++;
    } else {
      totalWithdrawn += row.amount;
      withdrawalCount++;
    }
    if (newest === undefined || row.time > newest) newest = row.time;
  }

  totalDeposited = round2(totalDeposited);
  totalWithdrawn = round2(totalWithdrawn);
  // A savings goal has no gain to make: all that comes out of it had gone in.
  const gains = isSavingsGoal(goal) ? new Map<number, number>() : gainsBy(dated);
  const gained = round2([...gains.values()].reduce((sum, gain) => sum + gain, 0));
  const made = gained > 0 ? { totalGain: gained } : undefined;
  const totalSaved = round2(totalDeposited - totalWithdrawn + gained);
  const lastContributionDate = newest === undefined ? undefined : new Date(newest);

  // ── Open-ended goals ──────────────────────────────────────────────────────
  if (goal.goalType === "open_ended") {
    return { ...goal, ...made, totalDeposited, totalWithdrawn, totalSaved, contributionCount, withdrawalCount, lastContributionDate };
  }

  const targetAmount = goal.targetAmount ?? 0;

  // ── Recurring monthly goal ────────────────────────────────────────────────
  if (goal.targetPeriod === "monthly") {
    const now = new Date();
    const netByMonth = withoutGains(netBy(dated, (row) => row.month), gains, (month) => month);
    const currentMonth = now.getFullYear() * 12 + now.getMonth();

    // Raw net — can be negative when withdrawals exceed deposits this period.
    const currentPeriodNet = netByMonth.get(currentMonth) ?? 0;
    // Clamped only for display (stat cell, bar fill).
    const currentPeriodSaved = Math.max(currentPeriodNet, 0);

    // ── Carryover: walk every past month ─────────────────────────────────
    const goalCreated = toDate(goal.createdAt);
    const startMonth = goalCreated.getFullYear() * 12 + goalCreated.getMonth();

    // positive = credit (overpaid), negative = debt (underpaid)
    let accumulatedBalance = 0;
    let missedMonths = 0;

    // Every step rounded to the cent (see `round2`): a month paid to the cent is
    // not a missed month, and a balance that is level is not a hair behind.
    for (let month = startMonth; month < currentMonth; month++) {
      const diff = round2((netByMonth.get(month) ?? 0) - targetAmount);
      accumulatedBalance = round2(accumulatedBalance + diff);
      if (diff < 0) missedMonths++;
    }

    const arrears = accumulatedBalance < 0 ? Math.abs(accumulatedBalance) : 0;
    const credit = accumulatedBalance > 0 ? accumulatedBalance : 0;

    // totalDue: used only for bar display (how much is nominally owed this period
    // after credit/arrears are applied). NOT used for status.
    const totalDue = round2(Math.max(targetAmount - credit, 0) + arrears);

    // All past carryover + this period's net − this period's target: positive is ahead, zero on track, negative behind.
    // Target 200, nothing in yet: a credit of 200 gives 0, "on_track"; a credit of 400 gives 200, "ahead".
    const totalBalance = round2(accumulatedBalance + currentPeriodNet - targetAmount);

    const remaining = totalBalance < 0 ? Math.abs(totalBalance) : 0;
    const periodSurplus = totalBalance > 0 ? totalBalance : 0;

    let status: InvestmentGoalStatus;
    if (totalBalance > 0) status = "ahead";
    else if (totalBalance === 0) status = "on_track";
    else status = "behind";

    return {
      ...goal,
      ...made,
      totalDeposited,
      totalWithdrawn,
      totalSaved,
      // Clamped at both ends: a month with more taken out than put in gives a negative share, and progress bars hand it straight
      // to a width.
      percentageReached: totalDue > 0 ? Math.min(Math.max((currentPeriodNet / totalDue) * 100, 0), 100) : status !== "behind" ? 100 : 0,
      remaining,
      monthlyRequired: targetAmount,
      currentPeriodSaved,
      arrears,
      missedMonths,
      periodSurplus,
      periodCredit: credit,
      status,
      contributionCount,
      withdrawalCount,
      lastContributionDate,
    };
  }

  // ── Recurring yearly goal ─────────────────────────────────────────────────
  if (goal.targetPeriod === "yearly") {
    const now = new Date();
    const currentYear = now.getFullYear();

    const netByYear = withoutGains(netBy(dated, (row) => row.year), gains, (month) => Math.floor(month / 12));
    const currentPeriodNet = netByYear.get(currentYear) ?? 0;
    const currentPeriodSaved = Math.max(currentPeriodNet, 0);

    // ── Carryover: walk every past year ──────────────────────────────────
    const goalStartYear = toDate(goal.createdAt).getFullYear();
    let accumulatedBalance = 0;
    let missedMonths = 0;

    for (let y = goalStartYear; y < currentYear; y++) {
      const diff = round2((netByYear.get(y) ?? 0) - targetAmount);
      accumulatedBalance = round2(accumulatedBalance + diff);
      if (diff < 0) missedMonths++;
    }

    const arrears = accumulatedBalance < 0 ? Math.abs(accumulatedBalance) : 0;
    const credit = accumulatedBalance > 0 ? accumulatedBalance : 0;
    const totalDue = round2(Math.max(targetAmount - credit, 0) + arrears);

    // To the cent, as in the monthly walk above.
    const totalBalance = round2(accumulatedBalance + currentPeriodNet - targetAmount);
    const remaining = totalBalance < 0 ? Math.abs(totalBalance) : 0;
    const periodSurplus = totalBalance > 0 ? totalBalance : 0;

    let status: InvestmentGoalStatus;
    if (totalBalance > 0) status = "ahead";
    else if (totalBalance === 0) status = "on_track";
    else status = "behind";

    return {
      ...goal,
      ...made,
      totalDeposited,
      totalWithdrawn,
      totalSaved,
      // Clamped at both ends, as in the monthly walk above.
      percentageReached: totalDue > 0 ? Math.min(Math.max((currentPeriodNet / totalDue) * 100, 0), 100) : status !== "behind" ? 100 : 0,
      remaining,
      yearlyRequired: targetAmount,
      currentPeriodSaved,
      arrears,
      missedMonths,
      periodSurplus,
      periodCredit: credit,
      status,
      contributionCount,
      withdrawalCount,
      lastContributionDate,
    };
  }

  // ── One-time targeted goal ────────────────────────────────────────────────
  // What it paid was collected all the same: spending from it takes nothing off how far it has come.
  const spentSoFar = goal.categoryId === PUT_ASIDE ? 0 : spentBefore(goal, contributions);
  const collected = round2(totalSaved + spentSoFar);
  const spending = spentSoFar > 0 ? { spentSoFar } : undefined;
  // Same clamp: a goal can be drawn down below what went into it.
  const percentageReached = targetAmount > 0 ? Math.min(Math.max((collected / targetAmount) * 100, 0), 100) : 0;
  const remaining = round2(Math.max(targetAmount - collected, 0));

  const now = new Date();
  // What has gone in this month, net and never below nothing: the slice is levelled from the start of the month
  // (`deadlinePace`), so the Planner needs it to know how much of it is still to come.
  const currentMonth = now.getFullYear() * 12 + now.getMonth();
  const counted = spentSoFar > 0 ? read(contributions.filter((c) => !c.paidExpenseId)) : dated;
  const currentPeriodSaved = Math.max(netBy(counted, (row) => row.month).get(currentMonth) ?? 0, 0);

  let monthsLeft: number | undefined;
  let monthlyRequired: number | undefined;
  let yearlyRequired: number | undefined;

  // Ended: its money is out of it, and it stays as far as it had come — closed before it was full, it never reads 100%.
  if (goal.ended) {
    const came = targetAmount > 0 ? Math.min(((collected + goal.ended.saved) / targetAmount) * 100, 100) : 100;
    return { ...goal, ...spending, totalDeposited, totalWithdrawn, totalSaved, percentageReached: came, remaining: 0, currentPeriodSaved, status: "completed", contributionCount, withdrawalCount, lastContributionDate };
  }

  if (goal.deadline) {
    // The same slices the Planner charges, from the goal's later start when that is still ahead. A deadline this month or already
    // gone asks for everything left, now.
    const pace = deadlinePace(remaining, toDate(goal.deadline), currentPeriodSaved, now);
    monthsLeft = pace.monthsLeft;
    const start = goalPlanStart(goal, now);
    monthlyRequired = start ? deadlinePace(remaining, toDate(goal.deadline), 0, start).perMonth : pace.perMonth;
    yearlyRequired = round2(monthlyRequired * 12);
  }

  let status: InvestmentGoalStatus | undefined;
  let place: GoalPlace | undefined;

  // Compared to the cent: 256.02 + 333.33 + 410.65 is a completed €1,000 goal,
  // whatever the float sum says.
  if (collected >= round2(targetAmount)) {
    status = "completed";
  } else if (goal.deadline) {
    place = goalPlace(goal, targetAmount, collected, toDate(goal.deadline), now);
    status = place.gap > 0 ? "ahead" : place.gap < 0 ? "behind" : "on_track";
  }

  return {
    ...goal,
    ...spending,
    totalDeposited,
    totalWithdrawn,
    totalSaved,
    percentageReached,
    remaining,
    monthsLeft,
    monthlyRequired,
    yearlyRequired,
    currentPeriodSaved,
    status,
    ...(place && { place }),
    contributionCount,
    withdrawalCount,
    lastContributionDate,
  };
}

/**
 * A goal's figures. What someone covered counts in `totalSaved` like any deposit, but it is not set aside in your bank and
 * nobody holds it for you, so it is also listed on its own for what asks where the money is (`goalHolding`).
 */
export function computeGoalStats(goal: InvestmentGoal, contributions: InvestmentContribution[]): InvestmentGoalWithStats {
  const worked = goalStats(goal, contributions);
  // Level with its plan but with nothing in it: there is no track to be on yet.
  const empty = isSavingsGoal(goal) ? round2(worked.totalSaved + (worked.spentSoFar ?? 0)) <= 0 : contributions.length === 0;
  const stats: InvestmentGoalWithStats = worked.status === "on_track" && empty ? { ...worked, status: "not_started" } : worked;
  // Every debt of theirs, not the first: someone who paid twice for one goal is owed twice.
  const byPerson = new Map<string, { person: string; amount: number; debtIds: string[] }>();
  for (const c of contributions) {
    if (!c.coveredBy || c.contributionType !== "deposit") continue;
    const key = textKey(c.coveredBy);
    const entry = byPerson.get(key) ?? { person: cleanLine(c.coveredBy), amount: 0, debtIds: [] };
    entry.amount = round2(entry.amount + c.amount);
    if (c.debtId && !entry.debtIds.includes(c.debtId)) entry.debtIds.push(c.debtId);
    byPerson.set(key, entry);
  }
  if (byPerson.size === 0) return stats;
  const covered = [...byPerson.values()];
  return { ...stats, covered, totalCovered: round2(covered.reduce((sum, c) => sum + c.amount, 0)) };
}
