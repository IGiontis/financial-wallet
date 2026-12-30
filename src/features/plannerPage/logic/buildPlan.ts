import { addDays, addMonths, differenceInCalendarDays, differenceInCalendarMonths, endOfMonth, getDaysInMonth, startOfDay, startOfMonth } from "date-fns";
import { createResolver, lookbackStart, movedInto, occurrenceKey, type PlannedOccurrence, type ResolvedOccurrence } from "../plannerActuals";
import { planIncomes } from "../plannerIncomes";
import { firestoreToDate, monthNumber, clampDay } from "../../../shared/utils/dates";
import { currentRate, isLoan, loanPayoff, monthlyInstalment } from "../../debts/debtsUtils";
import { goalPlanStart } from "../../budget/investmentsUtils";
import { daysOfLimit, keptOfLimit, lineSpentThisMonth } from "../lineSpending";
import { currentPause, expectedAmount, getGraceDays, getPeriodDueDate } from "../../bills/billsUtils";
import { round2 } from "../../../shared/utils/rounding";
import { MIN_HORIZON_MONTHS, horizonEnd, MAX_HORIZON_MONTHS, pointStepFor, isPointBoundary, horizonMonths } from "./horizon";
import type { PlanInput, PlannerPlan, PlanRow, PlannerEvent, RateStretch, ProjectionPoint, DailyWalk, PlannerVerdict } from "./planTypes";
import { billOccurrences, lineRanges, billsInsideLimit, withBillsInside, monthsBetween } from "./lines";
import { plannableGoals, goalStartSlices, goalMonthlyNeed, goalMonthlyTarget, goalMonthsAhead } from "./goalNeeds";
import { oneOffDates } from "./oneOffs";

// The planner is a forward budget, never inferred from past spending: an average cannot tell a decision from a quiet
// week. The lines are the user's own; bills and goals are commitments already made, and the money in is typed on
// «Έσοδα» (`planIncomes`): the Planner keeps no copy of it.

/** Rounded and negated, without turning a zero row into `-0` and "−0,00 €". */
const negate = (n: number) => (n === 0 ? 0 : -round2(n));

export function buildPlan({ bills, goals, lines = [], oneOffs = [], debts = [], owedToMe = [], incomes = [], openingBalance = 0, skipIds = new Set(), horizon = MIN_HORIZON_MONTHS, now = new Date(), actuals }: PlanInput): PlannerPlan {
  const today = startOfDay(now);
  const end = horizonEnd(horizon, now);
  const days = Math.max(differenceInCalendarDays(end, today), 0);

  // Incomes first, through the Incomes page's own resolver (`planIncomes`). What they find is handed on as settled, so a
  // one-off cannot claim the salary's record as well.
  const incomePlan = planIncomes(incomes, { today, end, days, skipIds, now, actuals });

  // Checking against the records looks back a little: something due last week
  // that has not come is still owed, and the plan has to see it to say so.
  const resolve = actuals ? createResolver(actuals, now, incomePlan.claimed) : undefined;
  const lookFrom = resolve ? lookbackStart(now) : today;
  const occurrences: ResolvedOccurrence[] = [...incomePlan.occurrences];
  /** Each expected item, checked when there is something to check it against; what is left to plan. */
  const settle = (planned: PlannedOccurrence[]): { date: Date; amount: number; key?: string; late?: boolean; expected?: Date }[] => {
    if (!resolve) return planned.map((o) => ({ date: o.date, amount: o.amount }));
    const resolved = planned.map(resolve);
    occurrences.push(...resolved);
    return resolved.flatMap((r) => (r.plannedDate ? [{ date: r.plannedDate, amount: r.plannedAmount, key: r.key, late: r.status === "late", expected: r.date }] : []));
  };

  // How much of a month's budget the window holds: the current month counts only for its days left. By the month, not by
  // the day, which cost 1,100 `addDays` allocations over three years.
  let monthsCovered = 0;
  for (let cursor = startOfMonth(today); cursor <= end; cursor = addMonths(cursor, 1)) {
    const inMonth = getDaysInMonth(cursor);
    const first = Math.max(differenceInCalendarDays(cursor, today), 0);
    const last = Math.min(differenceInCalendarDays(addDays(cursor, inMonth - 1), today), days);
    if (last >= first) monthsCovered += (last - first + 1) / inMonth;
  }

  // The incomes lead the rows, the salary first: what arrives is read before
  // what leaves.
  const rows: PlanRow[] = [...incomePlan.rows];
  const events: PlannerEvent[] = [...incomePlan.events];
  const isOn = (id: string) => !skipIds.has(id);

  // ── Bills ─────────────────────────────────────────────────────────────────

  for (const bill of bills.filter((b) => b.isActive)) {
    const occurrences = billOccurrences(bill, today, end);
    const enabled = isOn(bill.id);
    const windowTotal = occurrences.reduce((sum, o) => sum + o.amount, 0);

    rows.push({
      id: bill.id,
      source: "bill",
      label: bill.name,
      total: enabled ? negate(windowTotal) : 0,
      occurrences: occurrences.length,
      perMonth: negate(round2(expectedAmount(bill))),
      // Listed even at zero, or the plan looks as if it forgot the bill. One switched off for the whole window says "paused",
      // as "paid" would be a lie.
      note: occurrences.length > 0 ? undefined : currentPause(bill, today)?.state === "paused" || currentPause(bill, today)?.state === "ended" ? "paused" : getPeriodDueDate(bill, today) ? "paid" : "undated",
      enabled,
    });
    if (!enabled) continue;

    for (const occurrence of occurrences) {
      const overdue = occurrence.date < today;
      events.push({
        kind: "bill",
        label: bill.name,
        amount: -occurrence.amount,
        // On the due date, not the deadline: the last possible day would flatter the answer. Anything already past lands on day one.
        date: overdue ? today : occurrence.date,
        billId: bill.id,
        overdue,
        graceDays: getGraceDays(bill),
        deadline: occurrence.deadline,
        // In its days of grace it is owed but not late; past them, late from the deadline, as Bills and the Overview count it.
        ...(occurrence.deadline < today ? { late: true, expected: occurrence.deadline } : {}),
      });
    }
  }

  // ── Goals ─────────────────────────────────────────────────────────────────

  const laterMonths: Date[] = [];
  for (let cursor = startOfMonth(addMonths(today, 1)); cursor <= end; cursor = addMonths(cursor, 1)) laterMonths.push(startOfDay(cursor));

  for (const goal of plannableGoals(goals)) {
    const enabled = isOn(goal.id);

    // A goal set to start later: nothing before that month, then what is left spread to the deadline (`goalStartSlices`).
    const later = goalStartSlices(goal, today, end, now);
    if (later) {
      const total = round2(later.reduce((sum, slice) => sum + slice.amount, 0));
      // Nothing in the window is either "it starts after it" or "it needs nothing more" — not the same news.
      const startsAfter = (goalPlanStart(goal, today) ?? end) > end;
      rows.push({ id: goal.id, source: "goal", label: goal.name, total: enabled ? negate(total) : 0, occurrences: later.length, perMonth: negate(later[1]?.amount ?? later[0]?.amount ?? 0), note: total > 0 ? undefined : startsAfter ? "later" : "funded", enabled });
      if (enabled) for (const slice of later) events.push({ kind: "goal", label: goal.name, goalId: goal.id, amount: -slice.amount, date: slice.date });
      continue;
    }

    // This month wants whatever is still outstanding; later months want the full
    // target again, since nothing has been paid into them yet.
    const need = goalMonthlyNeed(goal, now);
    const target = goalMonthlyTarget(goal, now);
    // Only the months the goal actually reaches — see `goalMonthsAhead`.
    const months = goalMonthsAhead(goal, laterMonths);
    const total = need + target * months.length;

    rows.push({
      id: goal.id,
      source: "goal",
      label: goal.name,
      total: enabled ? negate(total) : 0,
      occurrences: (need > 0 ? 1 : 0) + (target > 0 ? months.length : 0),
      perMonth: negate(target),
      // Same reasoning as the bills: a goal you are keeping up with reports
      // zero rather than disappearing.
      note: total > 0 ? undefined : "funded",
      enabled,
    });
    if (!enabled || total <= 0) continue;

    if (need > 0) events.push({ kind: "goal", label: goal.name, goalId: goal.id, amount: -need, date: today });
    if (target > 0) for (const month of months) events.push({ kind: "goal", label: goal.name, goalId: goal.id, amount: -target, date: month });
  }

  // Debts owed: on the agreed date, or on day one when there is none, as an undated debt is owed now.

  for (const debt of debts) {
    const enabled = isOn(debt.id);
    const label = debt.label || debt.person;

    // A loan is paid a month at a time, never as the whole balance on its final due date.
    if (isLoan(debt)) {
      const instalment = monthlyInstalment(debt.amount, currentRate(debt), debt.termMonths ?? 0, debt.interestFreeMonths ?? 0);
      const payoff = loanPayoff(debt, 0, today);
      if (!payoff || instalment <= 0) continue;

      // Paid on the same day of the month the loan started on, stepped from the
      // month index so a loan taken on the 31st does not walk back to the 28th.
      const startDay = firestoreToDate(debt.date).getDate();
      const dates: Date[] = [];
      const placed: ReturnType<typeof settle> = [];
      // Counted in instalments still owed (`payoff.months`), not months from this one, whose instalment may already be paid:
      // otherwise the last one is lost. When checking, last month's too, as an unpaid one is still due. One moved in from
      // outside counts too; those passed after the end hold their place and add nothing. The month ceiling is only a guard.
      const moved = actuals ? movedInto(actuals.overrides, "loan", debt.id, lookFrom, end) : [];
      const isMoved = (date: Date) => moved.some((day) => day.getTime() === date.getTime());
      const lastDay = moved.reduce((latest, day) => (day > latest ? day : latest), end);
      const firstMonth = Math.min(resolve ? -1 : 0, moved.length > 0 ? differenceInCalendarMonths(moved[0], today) : 0);
      let passed = 0;
      const owed = () => (enabled ? placed.length : dates.length) + passed;
      for (let month = firstMonth; owed() < payoff.months && month <= MAX_HORIZON_MONTHS + 1; month++) {
        const date = clampDay(today.getFullYear(), today.getMonth() + month, startDay);
        if (date < lookFrom && !isMoved(date)) continue;
        if (date > lastDay) break;
        if (date > end && !isMoved(date)) {
          const said = actuals?.overrides[occurrenceKey("loan", debt.id, date)]?.state;
          if (said !== "skipped" && said !== "received") passed++;
          continue;
        }
        dates.push(date);
        // What the loan's own schedule says each payment is: the last one is smaller, for whatever is left.
        const amount = -(payoff.schedule[placed.length + passed]?.payment ?? instalment);
        // One at a time: whether this instalment is still to pay decides if the walk needs another month. Switched off, nothing
        // is checked against the records, and every date stands for one instalment of the count.
        if (enabled) placed.push(...settle([{ key: occurrenceKey("loan", debt.id, date), source: "loan", refId: debt.id, label, amount, date }]));
      }

      // One moved past the end is still owed, and not in this window.
      const inside = placed.filter((p) => p.date <= end);
      rows.push({
        id: debt.id,
        source: "debt",
        label: debt.person,
        total: enabled ? negate(inside.reduce((sum, p) => sum - p.amount, 0)) : 0,
        occurrences: enabled ? inside.length : dates.length,
        perMonth: -instalment,
        enabled,
      });
      for (const p of inside) events.push({ kind: "goal", label, amount: p.amount, date: p.date, debtId: debt.id, occurrenceKey: p.key, late: p.late, expected: p.expected });
      continue;
    }

    const dueDate = debt.dueDate ? startOfDay(firestoreToDate(debt.dueDate)) : today;
    const date = dueDate < today ? today : dueDate;
    if (date > end) continue;

    rows.push({ id: debt.id, source: "debt", label: debt.person, total: enabled ? negate(debt.remaining) : 0, occurrences: 1, enabled });
    if (enabled) events.push({ kind: "goal", label, amount: -debt.remaining, date, debtId: debt.id, ...(debt.forGoalId && debt.person ? { paidBy: debt.person } : {}) });
  }

  // Money lent, coming back: what is still owed, on its agreed day, held on today and marked late once that has gone. With
  // no agreed day it is listed and counted nowhere.
  for (const debt of owedToMe) {
    const enabled = isOn(debt.id);
    const label = debt.label || debt.person;
    const remaining = round2(debt.remaining);
    if (remaining <= 0) continue;
    if (!debt.dueDate) {
      rows.push({ id: debt.id, source: "debt", kind: "income", label: debt.person, total: 0, occurrences: 0, note: "undatedReturn", enabled });
      continue;
    }
    const due = startOfDay(firestoreToDate(debt.dueDate));
    const late = due < today;
    const date = late ? today : due;
    if (date > end) continue;
    rows.push({ id: debt.id, source: "debt", kind: "income", label: debt.person, total: enabled ? remaining : 0, occurrences: 1, enabled });
    if (enabled) events.push({ kind: "income", label, amount: remaining, date, debtId: debt.id, ...(late ? { late: true, expected: due } : {}) });
  }

  // Dated one-offs land on their own day rather than spread.

  for (const oneOff of oneOffs) {
    // A repeat lands on every date its cadence reaches inside the window, plus any moved into it from outside if the entry
    // still has that date.
    const moved = actuals ? movedInto(actuals.overrides, "oneoff", oneOff.id, lookFrom, end).filter((day) => oneOffDates(oneOff, day, day).length > 0) : [];
    const dates = [...oneOffDates(oneOff, lookFrom, end), ...moved];
    if (!dates.length) continue;

    const enabled = isOn(oneOff.id);
    const amount = round2(oneOff.amount);
    const placed = enabled ? settle(dates.map((date) => ({ key: occurrenceKey("oneoff", oneOff.id, date), source: "oneoff" as const, refId: oneOff.id, label: oneOff.label, amount, date }))).filter((p) => p.date <= end) : [];

    rows.push({ id: oneOff.id, source: "oneoff", label: oneOff.label, total: enabled ? round2(placed.reduce((sum, p) => sum + p.amount, 0)) : 0, occurrences: enabled ? placed.length : dates.length, kind: "income", enabled });
    for (const p of placed) events.push({ kind: "income", label: oneOff.label, amount: p.amount, date: p.date, oneOffId: oneOff.id, occurrenceKey: p.key, late: p.late, expected: p.expected });
  }

  // The user's own budget lines: accrued by the day, as "€200 of food a month" is a rate, not an appointment.

  // Difference arrays: two entries per stretch and a running sum in the walk, rather than re-testing every line on every
  // day. Two rather than one net rate, as the chart shows what arrives and what leaves apart.
  const rateIn = new Float64Array(days + 2);
  const rateOut = new Float64Array(days + 2);
  const stretches: RateStretch[] = [];

  // An income with no day yet runs the same way: its month's figure spread over the month's days.
  for (const spread of incomePlan.spreads) {
    rateIn[spread.from] += spread.amount;
    rateIn[spread.to + 1] -= spread.amount;
    stretches.push({ rowId: spread.incomeId, from: spread.from, to: spread.to, rate: spread.amount });
  }

  // Money in is the incomes' now; an income line an older Planner stored is
  // passed by rather than counted a second time beside the income it became.
  const costLines = lines.filter((l) => l.kind !== "income");
  // What each line with categories has spent this month — from the records the
  // plan is checked against, so the Planner and the Overview read the same.
  const spentOn = actuals ? lineSpentThisMonth(costLines, actuals.transactions, today) : new Map<string, number>();
  const billsPaidOn = actuals ? lineSpentThisMonth(costLines, actuals.transactions.filter((tx) => tx.billId), today) : new Map<string, number>();
  // The last day of the month we are in, as an offset into the walk.
  const monthEnd = differenceInCalendarDays(endOfMonth(today), today);
  const daysThisMonth = getDaysInMonth(today);

  for (const line of costLines) {
    const enabled = isOn(line.id);
    // One stretch, or one per winter for a season that comes back every year.
    const seasons = lineRanges(line, today, days);
    const spent = spentOn.get(line.id);
    // A limit running this month: the rest of the month is charged what is kept of it, nothing once it is used up. Seasons
    // are whole months, so one running today starts at offset 0.
    const current = spent !== undefined ? seasons.find((season) => season.from === 0) : undefined;
    const restEnd = current ? Math.min(current.to, monthEnd) : -1;
    // Its bills not paid yet come out of what is left too: they are charged on their own days.
    const billsInside = billsInsideLimit(line, bills, isOn, today, end);
    const kept = current ? keptOfLimit({ limit: line.amount, spent: spent!, billsPaid: billsPaidOn.get(line.id) ?? 0, billsToPay: billsInside.get(monthNumber(today)) ?? 0, daysLeft: restEnd + 1, daysCounted: daysOfLimit(line, today) }) : 0;
    const charged = seasons.flatMap((season) => {
      const from = season === current ? restEnd + 1 : season.from;
      return from > season.to ? [] : withBillsInside(today, { from, to: season.to }, line.amount, billsInside);
    });

    // A season entirely outside the horizon costs nothing here, and says so
    // with a note rather than vanishing from the list.
    const total = enabled ? negate(round2(kept + charged.reduce((sum, part) => sum + part.amount * monthsBetween(today, part.from, part.to), 0))) : 0;

    rows.push({
      id: line.id,
      source: "line",
      label: line.label,
      total,
      perMonth: -line.amount,
      kind: "expense",
      // Only for a month it runs in: a season still to come has spent nothing of its own.
      ...(current ? { spent, kept } : {}),
      note: seasons.length ? undefined : "outofseason",
      enabled,
    });
    if (!enabled) continue;

    const run = (from: number, to: number, rate: number) => {
      rateOut[from] += rate;
      rateOut[to + 1] -= rate;
      stretches.push({ rowId: line.id, from, to, rate: -rate });
    };
    // The walk spreads a monthly rate over the month's days; the rest of this
    // month's is the one that lands exactly what is kept over the days that are left.
    if (current) run(0, restEnd, (kept * daysThisMonth) / (restEnd + 1));
    for (const part of charged) run(part.from, part.to, part.amount);
  }

  events.sort((a, b) => a.date.getTime() - b.date.getTime());

  // ── Walk the days ─────────────────────────────────────────────────────────

  // Kept unrounded and rounded only into a point: rounding each daily slice would drift a cent a day from the row totals.
  let balance = openingBalance;
  const points: ProjectionPoint[] = [];
  let lowestBalance = Number.POSITIVE_INFINITY;
  let lowestOn = today;
  let breaksOn: Date | undefined;
  let breakingEvent: PlannerEvent | undefined;

  // Events bucketed by day once: a filter inside the loop is O(days × events), 220,000 date comparisons for three years.
  const byDay = new Map<number, PlannerEvent[]>();
  for (const event of events) {
    const key = differenceInCalendarDays(event.date, today);
    const bucket = byDay.get(key);
    if (bucket) bucket.push(event);
    else byDay.set(key, [event]);
  }

  const step = pointStepFor(days);
  // Events since the last point was emitted, so a coarse point still knows
  // everything that happened inside it.
  let pending: PlannerEvent[] = [];

  // The deepest day since the last point. Sampling by month keeps the last day, with a late pay the best one, and would
  // hide weeks under zero.
  let lowBalance = Number.POSITIVE_INFINITY;
  let lowOffset = -1;
  // How much of `pending` had already happened by that day, so the two points
  // split the events between them instead of both claiming all of them.
  let lowPending = 0;
  let lastKept = openingBalance;

  // One mutable cursor, not a fresh Date per day; the month length is recomputed only when the month turns.
  const cursor = new Date(today);
  let daysInMonth = getDaysInMonth(cursor);
  // The budget lines running on the day being walked, each side kept apart.
  let monthlyIn = 0;
  let monthlyOut = 0;
  // Accrued since the last point was kept, for the bars.
  let accruedIn = 0;
  let accruedOut = 0;
  const daily: DailyWalk = { balance: new Float64Array(days + 1), lineIn: new Float64Array(days + 1), lineOut: new Float64Array(days + 1) };

  for (let offset = 0; offset <= days; offset++) {
    if (offset > 0) {
      cursor.setDate(cursor.getDate() + 1);
      if (cursor.getDate() === 1) daysInMonth = getDaysInMonth(cursor);
    }
    monthlyIn += rateIn[offset];
    monthlyOut += rateOut[offset];
    const inToday = monthlyIn / daysInMonth;
    const outToday = monthlyOut / daysInMonth;
    balance += inToday - outToday;
    accruedIn += inToday;
    accruedOut += outToday;

    const dayEvents = byDay.get(offset) ?? [];
    for (const event of dayEvents) balance += event.amount;
    if (dayEvents.length > 0) pending = pending.concat(dayEvents);
    daily.balance[offset] = balance;
    daily.lineIn[offset] = inToday;
    daily.lineOut[offset] = outToday;

    // Compared to the cent, like everything the page prints: the daily fractions can leave a balance of −0.0000001, 0,00 €
    // on screen, which must not count as going under or move the lowest day.
    if (round2(balance) < round2(lowestBalance)) {
      lowestBalance = balance;
      lowestOn = new Date(cursor);
    }
    if (balance < lowBalance) {
      lowBalance = balance;
      lowOffset = offset;
      lowPending = pending.length;
    }
    if (round2(balance) < 0 && !breaksOn) {
      breaksOn = new Date(cursor);
      const outgoings = dayEvents.filter((e) => e.amount < 0);
      breakingEvent = outgoings.length > 0 ? outgoings.reduce((big, e) => (e.amount < big.amount ? e : big)) : undefined;
    }

    // The balance is still walked one day at a time — it has to be, or a bill
    // landing mid-period would be lost — but only the boundaries are kept.
    if (offset === days || isPointBoundary(step, cursor, offset)) {
      // Only a dip that goes under zero earns a point of its own: the low of every stretch is an unreadable saw-tooth. Not one
      // where the stretch began, nor the boundary day itself.
      const dips = lowOffset >= 0 && lowOffset < offset && round2(lowBalance) < 0 && round2(lowBalance) < Math.min(round2(lastKept), round2(balance));
      if (dips) {
        // The accrual is flushed with the boundary point below: both fall inside the same period, so its total is the same.
        points.push({ date: addDays(today, lowOffset), balance: round2(lowBalance), events: pending.slice(0, lowPending), accruedIn: 0, accruedOut: 0 });
        pending = pending.slice(lowPending);
      }

      // Kept unrounded: summed a period at a time and rounded there, or the bars drift from the totals the rows report.
      points.push({ date: new Date(cursor), balance: round2(balance), events: pending, accruedIn, accruedOut });
      pending = [];
      accruedIn = 0;
      accruedOut = 0;
      lastKept = balance;
      lowBalance = Number.POSITIVE_INFINITY;
      lowOffset = -1;
      lowPending = 0;
    }
  }

  // ── Totals ────────────────────────────────────────────────────────────────

  const sumOf = (match: (row: PlanRow) => boolean) => round2(rows.filter(match).reduce((sum, row) => sum + Math.abs(row.total), 0));

  const incomeTotal = sumOf((r) => r.total > 0);
  const billsTotal = sumOf((r) => r.source === "bill");
  const goalsTotal = sumOf((r) => r.source === "goal");
  const budgetTotal = sumOf((r) => r.source === "line" && r.total < 0);
  const debtsTotal = sumOf((r) => r.source === "debt" && r.kind !== "income");
  const outgoingTotal = round2(billsTotal + goalsTotal + budgetTotal + debtsTotal);

  const endingBalance = points.length > 0 ? points[points.length - 1].balance : round2(openingBalance);
  const net = round2(incomeTotal - outgoingTotal);

  // The verdict is read off the running balance, which includes the money in hand; `net` leaves it out and answers only
  // "do the months pay for themselves". Under zero but back above by the end is a matter of timing (`tight`).
  const dip = round2(lowestBalance) < 0 ? round2(-lowestBalance) : 0;
  const surplus = Math.max(net, 0);
  const shortfall = net < 0 ? round2(-net) : 0;
  const verdict: PlannerVerdict = endingBalance < 0 ? "short" : dip > 0 ? "tight" : "ok";

  return {
    start: today,
    end,
    months: horizonMonths(horizon),
    days,
    monthsCovered: round2(monthsCovered),
    openingBalance: round2(openingBalance),
    rows,
    events,
    incomeTotal,
    billsTotal,
    goalsTotal,
    budgetTotal,
    debtsTotal,
    outgoingTotal,
    net,
    endingBalance,
    points,
    pointStep: pointStepFor(days),
    daily,
    stretches,
    lowestBalance: round2(lowestBalance),
    lowestOn,
    breaksOn,
    breakingEvent,
    occurrences,
    verdict,
    surplus,
    shortfall,
    dip,
    safeDailySpend: days > 0 ? round2(Math.max(round2(openingBalance) + incomeTotal - outgoingTotal, 0) / (days + 1)) : 0,
  };
}
