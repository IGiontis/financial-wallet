import type { DebtWithStatus, Transaction } from "../../shared/types/IndexTypes";
import { firestoreToDate, startOfDay, monthKey } from "../../shared/utils/dates";
import { affectsBalance, balanceDelta, type OpeningBalance } from "../../shared/utils/balance";
import { isLoan, loanState } from "../debts/debtsUtils";
import { round2 } from "../../shared/utils/rounding";

// What you are worth at each month end: a position, not a period.
// Repayments are their own records, not spending: an instalment entered only as a repayment lowers the debt without
// lowering the cash, so the line climbs. The cash is then too high everywhere; see `repaymentsOutsideCash`.

export interface NetWorthPoint {
  /** "2026-09". */
  key: string;
  /** First day of the month this point closes. */
  start: Date;
  /** Money available to spend at the end of the month. */
  cash: number;
  /** Held in goals and investments: `inGoals + inInvestments`. */
  saved: number;
  /** Of `saved`, what the goals hold. */
  inGoals: number;
  /** Of `saved`, what the investments hold. */
  inInvestments: number;
  /** Still to come back from other people. */
  owedToMe: number;
  /** Still owed to other people. Positive. */
  owedByMe: number;
  /**
   * cash + owedToMe − owedByMe. Money in goals (promised) and investments (may be locked) is reported beside it
   * (`inGoals`, `inInvestments`), never in it.
   */
  net: number;
}

/** Midnight on the first of the month after this one — everything before it counts. */
const endOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 1);

/** Money parked in a goal or an investment, signed the way it moves. */
const savedDelta = (tx: Transaction): number => {
  if (!tx.isGoalTransaction && !tx.isInvestmentTransaction) return 0;
  return tx.contributionType === "withdrawal" ? -tx.amount : tx.amount;
};

/** Which pot a contribution belongs to. Old records without a goal id share one pot. */
const holdingOf = (tx: Transaction): string => tx.goalId ?? "";

/**
 * What is still open on one debt as of a date, as the debts screen shows it. Between people: lent less repaid, floored
 * at zero. A loan goes through `loanState` instead, as part of every instalment is interest: €10,000 at 7% over five
 * years, after a year of €198.01, is €8,291 owed, not €7,624. Interest accrues to `accruedTo`.
 */
function outstandingAt(debt: DebtWithStatus, at: Date, accruedTo: Date = at): number {
  if (firestoreToDate(debt.date) >= at) return 0;
  // Forgiven: owed in every month before that day, nothing from it on.
  if (debt.forgiven && firestoreToDate(debt.forgiven.date) < at) return 0;
  const madeBy = debt.payments.filter((payment) => firestoreToDate(payment.date) < at);

  if (isLoan(debt)) return loanState({ ...debt, payments: madeBy }, accruedTo)?.balance ?? 0;

  const repaid = madeBy.reduce((sum, payment) => sum + payment.amount, 0);
  return Math.max(0, debt.amount - repaid);
}

/**
 * The position at the end of each month between `from` and `to`. Every record ever entered counts; the window only
 * decides which months are drawn. Months before the opening balance have no cash figure and are left out.
 */
export function netWorthSeries(
  transactions: Transaction[],
  debts: DebtWithStatus[],
  /** Where the cash is counted from: with several bank readings, each month counts from the latest one before it closes. */
  openings: OpeningBalance | OpeningBalance[] | undefined,
  from: Date,
  to: Date,
): NetWorthPoint[] {
  const anchors = openings === undefined ? [] : Array.isArray(openings) ? openings : [openings];
  const opening = anchors[0];
  const firstDrawable = opening ? new Date(Math.max(from.getTime(), firestoreToDate(opening.date).getTime())) : from;
  if (firstDrawable > to) return [];

  const months: Date[] = [];
  const cursor = new Date(firstDrawable.getFullYear(), firstDrawable.getMonth(), 1);
  const last = new Date(to.getFullYear(), to.getMonth(), 1);
  while (cursor <= last) {
    months.push(new Date(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  if (months.length === 0) return [];

  const sorted = [...transactions].sort((a, b) => firestoreToDate(a.date).getTime() - firestoreToDate(b.date).getTime());

  // The starting point in force when a month closes: the latest one taken before.
  const inForce = (closes: Date): OpeningBalance | undefined => {
    let found = opening;
    for (const anchor of anchors) {
      const day = firestoreToDate(anchor.date);
      const from = anchor.at ?? startOfDay(day);
      if (from < closes) found = anchor;
    }
    return found;
  };

  // What each goal or investment holds, carried month to month and floored at zero: €1,200 out of an investment of
  // €1,000 is €200 of gain, already in the cash, not a pot at -€200. An investment something went into settles daily, as
  // its card does (`computeGoalStats`); the rest monthly, so records typed out of order within a month agree.
  const holdings = new Map<string, number>();
  // Which pots are goals, so the two can be told apart on screen: a goal's
  // records carry `isGoalTransaction`, an investment's only the investment flag.
  const goalPots = new Set<string>();
  /** The investments something has gone into. */
  const fed = new Set<string>();
  const floorHoldings = (which: Iterable<string> = holdings.keys()) => {
    for (const id of which) holdings.set(id, Math.max(holdings.get(id) ?? 0, 0));
  };
  let heldMonth: number | undefined;
  let heldDay: number | undefined;
  let cursorIndex = 0;

  return months.map((start) => {
    const closes = endOfMonth(start);
    // In a month still running, a loan's interest accrues only to the window's end (today), as on the debts screen.
    const accruedTo = closes > to ? to : closes;
    // The month still running counts every record entered, even one dated next month, as the balance card
    // (`currentBalance`) and the Banks page (`projectedTotal`) do.
    const running = closes > to;

    while (cursorIndex < sorted.length && (running || firestoreToDate(sorted[cursorIndex].date) < closes)) {
      // Money set aside before the opening date is still set aside: the opening
      // figure speaks for the cash account, not for the goals beside it.
      const tx = sorted[cursorIndex];
      const delta = savedDelta(tx);
      if (delta !== 0) {
        const date = firestoreToDate(tx.date);
        const month = date.getFullYear() * 12 + date.getMonth();
        const day = startOfDay(date).getTime();
        // A month, or a day, has closed since the last contribution: its pots are settled.
        if (heldMonth !== undefined && month > heldMonth) floorHoldings();
        else if (heldDay !== undefined && day > heldDay) floorHoldings(fed);
        heldMonth = month;
        heldDay = day;
        holdings.set(holdingOf(tx), (holdings.get(holdingOf(tx)) ?? 0) + delta);
        if (tx.isGoalTransaction) goalPots.add(holdingOf(tx));
        else if (delta > 0) fed.add(holdingOf(tx));
      }
      cursorIndex += 1;
    }

    floorHoldings();
    let inGoals = 0;
    let inInvestments = 0;
    for (const [id, held] of holdings) {
      if (goalPots.has(id)) inGoals += held;
      else inInvestments += held;
    }
    const saved = inGoals + inInvestments;

    // Counted afresh each month from the reading that applies: a reading replaces the running sum, it does not add to it.
    const anchor = inForce(closes);
    let cash = anchor?.amount ?? 0;
    for (let i = 0; i < cursorIndex; i++) {
      if (affectsBalance(sorted[i], anchor)) cash += balanceDelta(sorted[i]);
    }

    let owedToMe = 0;
    let owedByMe = 0;
    for (const debt of debts) {
      const open = outstandingAt(debt, closes, accruedTo);
      if (open === 0) continue;
      if (debt.direction === "owed_to_me") owedToMe += open;
      else owedByMe += open;
    }

    return {
      key: monthKey(start),
      start,
      cash: round2(cash),
      saved: round2(saved),
      inGoals: round2(inGoals),
      inInvestments: round2(inInvestments),
      owedToMe: round2(owedToMe),
      owedByMe: round2(owedByMe),
      net: round2(cash + owedToMe - owedByMe),
    };
  });
}

/**
 * Loan repayments with and without a matching expense: same amount, within three days (banks and people run late).
 * Mostly unmatched means the cash is not reduced when the money leaves, so the position is overstated.
 */
export function repaymentsOutsideCash(debts: DebtWithStatus[], transactions: Transaction[]): { matched: number; unmatched: number } {
  const spending = transactions
    .filter((tx) => tx.type === "expense" && !tx.isGoalTransaction && !tx.isInvestmentTransaction && !tx.debtId && !tx.transferId && !tx.refundId)
    .map((tx) => ({ amount: Math.abs(tx.amount), time: firestoreToDate(tx.date).getTime() }));

  const WINDOW = 3 * 24 * 60 * 60 * 1000;
  const claimed = new Set<number>();
  let matched = 0;
  let unmatched = 0;

  for (const debt of debts) {
    if (debt.direction !== "owed_by_me") continue;
    for (const payment of debt.payments) {
      // Paid from a card it names: the cash moved with it — see `syncDebtCash`.
      if (payment.accountId !== undefined) {
        matched += 1;
        continue;
      }
      const at = firestoreToDate(payment.date).getTime();
      // One expense can only account for one repayment, or a single rent
      // payment would vouch for a year of instalments.
      const hit = spending.findIndex((tx, i) => !claimed.has(i) && Math.abs(tx.amount - payment.amount) < 0.01 && Math.abs(tx.time - at) <= WINDOW);
      if (hit === -1) unmatched += 1;
      else {
        claimed.add(hit);
        matched += 1;
      }
    }
  }

  return { matched, unmatched };
}
