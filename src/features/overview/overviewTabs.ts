import { amountDueNext, billAsks, billOverdue, daysUntilDeadline, isInGracePeriod } from "../bills/billsUtils";
import type { PlannerPlan } from "../plannerPage/plannerUtils";
import type { NetWorthPoint } from "../analytics/netWorthUtils";
import { isPay } from "../plannerPage/payCycles";
import { collected } from "../budget/goalHolding";
import { firestoreToDate, startOfDay } from "../../shared/utils/dates";
import { floorCents, wholePercent, round2 } from "../../shared/utils/rounding";
import { isPlainExpense } from "./overviewUtils";
import type { BillWithStatus, DebtWithStatus, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";

// Every figure is read off the same helpers as the page it comes from (the bills' urgency, the debts' remaining), so the
// overview never contradicts the page one tap later.

export interface AttentionItem {
  kind: "bill" | "debt";
  id: string;
  name: string;
  amount: number;
  /** Negative when it is already late. */
  days: number;
  late: boolean;
  /** A bill past its due day and inside its grace days: `days` are the ones left to pay it. */
  grace?: boolean;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * What wants doing, late, past its day or due within the week, most urgent first. Bills by `billAsks`, the rule behind the menu's badge,
 * so the two always count the same. Debts by their "back by" date, only what you owe.
 */
export function attentionItems(bills: BillWithStatus[], debts: DebtWithStatus[], now: Date = new Date(), soonDays = 7): AttentionItem[] {
  const items: AttentionItem[] = [];

  for (const bill of bills) {
    const urgency = billAsks(bill, now);
    if (!urgency) continue;
    // Late: counted from the oldest payment still owed and asking for all of them, as the Bills page does (July to September
    // open is €180 since July, not €60 since September). Coming up: what is due by that date, which for a bill paid in parts
    // is the part and not the year.
    const days = daysUntilDeadline(bill, now) ?? 0;
    const amount = urgency === "late" ? billOverdue(bill, now).total : amountDueNext(bill, now);
    items.push({ kind: "bill", id: bill.id, name: bill.name, amount, days, late: urgency === "late", grace: isInGracePeriod(bill, now) });
  }

  const today = startOfDay(now);
  for (const debt of debts) {
    if (debt.direction !== "owed_by_me" || debt.isSettled || !debt.dueDate) continue;
    const days = Math.round((startOfDay(firestoreToDate(debt.dueDate)).getTime() - today.getTime()) / DAY);
    if (days > soonDays) continue;
    items.push({ kind: "debt", id: debt.id, name: debt.label || debt.person, amount: debt.remaining, days, late: days < 0 });
  }

  return items.sort((a, b) => Number(b.late) - Number(a.late) || a.days - b.days);
}

/**
 * "Will I make it to pay day?", from the Planner's own plan: its day-by-day balance up to the last day before the pay,
 * taken apart into what made it. Pay day is the plan's next salary, wherever the plan has put it: one already in is gone
 * from it, a late one sits on today. With none planned the window runs to the month's end, and `known` says so.
 */
export interface PaydayOutlook {
  /** Pay day, or the month's last day when no pay is planned. */
  date: Date;
  known: boolean;
  /** Days in the window, today included — what "a day" divides by. */
  days: number;
  /** The plan's starting figure: the money there is now. */
  start: number;
  /** Money out before pay day, positive: bills, goals & instalments, the budget lines. */
  bills: number;
  commitments: number;
  lines: number;
  /** Anything arriving before pay day that is not the pay itself. */
  incoming: number;
  /** At the end of the last day before pay day. */
  left: number;
  lowest: number;
  /** The first day the balance goes under zero, and what tipped it, when one outgoing did. */
  breaksOn?: Date;
  breaksAt?: string;
  /** What is left per day of the window, never below zero. */
  perDay: number;
  /**
   * The money day by day, from today to the eve of pay day, and pay day itself when one is planned (`pay`). The same walk as
   * `left` and `lowest`, so the line and the figures agree.
   */
  path: { date: Date; balance: number; pay?: boolean }[];
}

/**
 * Two months: enough to reach the next pay day even when this month's came early. The Overview and the Planner both read
 * the answer off a plan this long: points are daily up to four months, and a year's plan, sampled weekly, has none on the eve.
 */
export const PAYDAY_HORIZON = 2;

type PlanWalk = Pick<PlannerPlan, "openingBalance" | "points" | "events">;

export function paydayOutlook(plan: PlanWalk, now: Date): PaydayOutlook {
  const today = startOfDay(now);
  const nextPay = plan.events
    .filter(isPay)
    .map((e) => startOfDay(e.date))
    .filter((d) => d.getTime() >= today.getTime())
    .sort((a, b) => a.getTime() - b.getTime())[0];

  const date = nextPay ?? new Date(today.getFullYear(), today.getMonth() + 1, 0);
  // Pay day itself is outside the window: the pay lands that day. Without one,
  // the month's last day is inside it.
  const endExclusive = nextPay ? nextPay.getTime() : new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();

  let bills = 0;
  let commitments = 0;
  let lines = 0;
  let incoming = 0;
  let left = plan.openingBalance;
  let lowest = plan.openingBalance;
  let breaksOn: Date | undefined;
  let breaksAt: string | undefined;
  const path: PaydayOutlook["path"] = [];

  for (const point of plan.points) {
    if (point.date.getTime() >= endExclusive) {
      // Pay day: the one point past the window, to show the pay landing.
      if (nextPay && startOfDay(point.date).getTime() === nextPay.getTime()) path.push({ date: point.date, balance: round2(point.balance), pay: true });
      break;
    }
    path.push({ date: point.date, balance: round2(point.balance) });
    for (const event of point.events) {
      if (event.amount >= 0) incoming += event.amount;
      else if (event.kind === "bill") bills -= event.amount;
      else commitments -= event.amount;
    }
    lines += point.accruedOut;
    incoming += point.accruedIn;
    left = point.balance;
    lowest = Math.min(lowest, point.balance);
    if (!breaksOn && point.balance < 0) {
      breaksOn = point.date;
      // The biggest outgoing of the day, if there was one; a line's slow daily
      // drain has no single name to give.
      breaksAt = [...point.events].filter((e) => e.amount < 0).sort((a, b) => a.amount - b.amount)[0]?.label;
    }
  }

  const days = Math.max(1, Math.round((endExclusive - today.getTime()) / DAY));
  left = round2(left);
  return {
    date,
    known: !!nextPay,
    days,
    start: round2(plan.openingBalance),
    bills: round2(bills),
    commitments: round2(commitments),
    lines: round2(lines),
    incoming: round2(incoming),
    left,
    lowest: round2(lowest),
    breaksOn,
    breaksAt,
    perDay: left > 0 ? floorCents(left / days) : 0,
    path,
  };
}

/**
 * Where the month's spending went, biggest first, the tail folded into one. Counted with the dashboard's own test for an
 * expense, so the parts add up to exactly the "went out" figure.
 */
export function spendingByCategory(transactions: Transaction[], top = 4): { total: number; parts: { categoryId: string | null; amount: number }[] } {
  const byCategory = new Map<string, number>();
  let total = 0;
  for (const tx of transactions) {
    if (!isPlainExpense(tx)) continue;
    const amount = Math.abs(tx.amount);
    total += amount;
    byCategory.set(tx.categoryId, (byCategory.get(tx.categoryId) ?? 0) + amount);
  }
  const sorted = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const parts: { categoryId: string | null; amount: number }[] = sorted.slice(0, top).map(([categoryId, amount]) => ({ categoryId, amount: round2(amount) }));
  const rest = sorted.slice(top).reduce((sum, [, amount]) => sum + amount, 0);
  // Null is "everything else" — only there when there is a tail to fold.
  if (rest > 0) parts.push({ categoryId: null, amount: round2(rest) });
  return { total: round2(total), parts };
}

/** How far along the goals with a target are, together. Open-ended goals are left out rather than counted as 0% done. */
export function goalsProgress(goals: InvestmentGoalWithStats[]): { saved: number; target: number; percent: number } {
  let saved = 0;
  let target = 0;
  for (const goal of goals) {
    if (!goal.isActive || goal.isCompleted || !goal.targetAmount || goal.targetAmount <= 0) continue;
    saved += Math.min(collected(goal), goal.targetAmount);
    target += goal.targetAmount;
  }
  return { saved: round2(saved), target: round2(target), percent: target > 0 ? wholePercent((saved / target) * 100) : 0 };
}

// ─── Position ───────────────────────────────────────────────────────────────

/**
 * «Από τι αποτελείται» on the «Περιουσία» tab: the Banks page's own «Τράπεζες & μετρητά» (`projectedTotal`) and «Από αυτά,
 * στους στόχους» (`goalHeldTotal`), and under them
 *
 *     net = (banks − goals in banks) + owed to me − owed by me
 *
 * Goal money is subtracted once and counted nowhere else; investments stay beside the net. Before the first reading there
 * is one line, «Διαθέσιμα», from the records, and every goal is beside the net.
 */
/** How the net position moved since the month before closed; nothing with one month only. */
export function netChange(series: NetWorthPoint[]): { amount: number; since: Date } | undefined {
  const now = series.at(-1);
  const before = series.at(-2);
  return now && before ? { amount: round2(now.net - before.net), since: before.start } : undefined;
}

export interface PositionParts {
  /** In banks and cash now — the Banks page's total. Absent before the first reading. */
  banks?: number;
  /** Of `banks`, set aside in goals — the Banks page's «Από αυτά, στους στόχους». */
  goalsInBanks?: number;
  /** What can be spent: `banks − goalsInBanks`, or the records' sum before any reading. */
  available: number;
  owedToMe: number;
  /** Positive. */
  owedByMe: number;
  /** available + owedToMe − owedByMe — the headline. */
  net: number;
  /** Goal money not in the banks (handed to someone to keep) — or every goal, before a reading. Not in the net. */
  goalsOutside: number;
  /** Not in the net either. */
  investments: number;
}

export function positionParts(point: NetWorthPoint, banks: number | undefined, goalsInBanks: number): PositionParts {
  const base = { available: point.cash, owedToMe: point.owedToMe, owedByMe: point.owedByMe, net: point.net, investments: point.inInvestments };
  if (banks === undefined) return { ...base, goalsOutside: point.inGoals };
  return { ...base, banks, goalsInBanks, goalsOutside: Math.max(round2(point.inGoals - goalsInBanks), 0) };
}
