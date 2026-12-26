import type { InvestmentContribution, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { goalInBank } from "../../shared/utils/balance";
import { round2 } from "../../shared/utils/rounding";
import { accountsWithout, freeByAccount, goalCardOf, goalHeldByAccount, goalHeldTotal, mainAccount, readCheckIns, withoutAccount, type BalanceCheckIn, type FreeMoney, type MoneyAccount } from "../accounts/accountsUtils";
import { contributionMirror, type GoalMoneyRecords } from "./goalEnd";
import { goalHolding } from "./goalHolding";
import { tieToWrite, type GoalTie } from "./goalSpending";

// Where a goal's money is, once the card that kept it is deleted (DECISIONS `[account:deleted]`).
//
// Money set aside never left its card, so naming another card on its records
// moves no balance (`realDelta` is 0), only what is set aside and free there.
// Money the user no longer has comes out of the goal with no expense, on the
// deleted card, which no living card's figures count.

/** The answer «I don't have it», beside the ids of the cards. */
export const GONE = "gone";
/** Goal id → the card its money is on now, or `GONE`. */
export type GoalPlaces = Record<string, string>;

export interface GoalKept {
  goal: InvestmentGoalWithStats;
  amount: number;
}

export interface PlacedGoals {
  /** Records that name another card from now on. */
  moved: { transactions: { id: string; accountId: string }[]; contributions: { id: string; accountId: string }[] };
  /** Old pairs recognised by their card: tied for good, or the move would part them. */
  ties: (GoalTie & { expenseId: string })[];
  /** What leaves the goals. */
  written: Pick<GoalMoneyRecords, "contributions" | "transactions">;
}

/**
 * What a goal keeps in a card, and which of its records say so. When the other
 * cards gave out more than they kept, what is left of the goal is all here, and
 * all its records with it.
 */
function keptIn(goalId: string, transactions: Transaction[], accounts: MoneyAccount[], accountId: string) {
  const main = mainAccount(accounts);
  const here = (record: Pick<Transaction, "accountId">) => goalCardOf(record, accounts, main) === accountId;
  const own = transactions.filter((tx) => tx.goalId === goalId && goalInBank(tx));
  const [kept, all] = [goalHeldTotal(own.filter(here)), goalHeldTotal(own)];
  const whole = kept > all + 0.005;
  return { amount: whole ? all : kept, counts: (record: Pick<Transaction, "accountId" | "heldBy">) => !record.heldBy && (whole || here(record)) };
}

/** The goals still open that keep money in this card, and how much. */
export function goalsKeptIn(goals: InvestmentGoalWithStats[], transactions: Transaction[], accounts: MoneyAccount[], accountId: string): GoalKept[] {
  return goals.filter((goal) => !goal.ended).flatMap((goal) => {
    const { amount } = keptIn(goal.id, transactions, accounts, accountId);
    return amount > 0.005 ? [{ goal, amount }] : [];
  });
}

/** Whether any goal keeps money in this card, before the goals themselves have loaded. */
export function keepsGoalMoney(transactions: Transaction[], accounts: MoneyAccount[], accountId: string): boolean {
  const ids = new Set(transactions.flatMap((tx) => (goalInBank(tx) && tx.goalId ? [tx.goalId] : [])));
  return [...ids].some((id) => keptIn(id, transactions, accounts, accountId).amount > 0.005);
}

export interface PlacingRecords {
  contributions: InvestmentContribution[];
  /** The goals' records in Transactions. */
  transactions: Transaction[];
}

/** What to write for each goal's answer, worked out from these records. A second run over what the first wrote finds nothing to do. */
export function placeGoals(
  records: PlacingRecords,
  { goals, places, accounts, accountId, onDevice, note, newId }: { goals: InvestmentGoalWithStats[]; places: GoalPlaces; accounts: MoneyAccount[]; accountId: string; onDevice: Transaction[]; note: string; newId: () => string },
): PlacedGoals {
  const placed: PlacedGoals = { moved: { transactions: [], contributions: [] }, ties: [], written: { contributions: [], transactions: [] } };
  const date = new Date();

  for (const goal of goals) {
    const place = places[goal.id];
    if (!place) continue;
    const { amount, counts } = keptIn(goal.id, records.transactions, accounts, accountId);
    if (amount <= 0.005) continue;
    // Gone: the records that named no card name the deleted one, so what comes out of it leaves it at nothing.
    const to = place === GONE ? accountId : place;
    const ofGoal = <T extends { goalId?: string }>(rows: T[]) => rows.filter((row) => row.goalId === goal.id);
    const mirrors = ofGoal(records.transactions);
    const contributions = ofGoal(records.contributions).filter((c) => !c.coveredBy);

    for (const tx of mirrors) {
      if (!goalInBank(tx) || !counts(tx) || tx.accountId === to) continue;
      placed.moved.transactions.push({ id: tx.id, accountId: to });
      const expenseId = onDevice.find((row) => row.id === tx.id)?.paidExpenseId;
      const tie = expenseId && tieToWrite(onDevice, expenseId);
      if (tie && tie.withdrawalId === tx.id) placed.ties.push({ ...tie, expenseId });
    }
    for (const c of contributions) if (counts(c) && c.accountId !== to) placed.moved.contributions.push({ id: c.id, accountId: to });

    if (place !== GONE) continue;
    const saved = round2(contributions.reduce((sum, c) => sum + (c.contributionType === "withdrawal" ? -c.amount : c.amount), 0));
    // A record with no contribution of its own is money the goal does not count: it comes off the card alone.
    const ofTheGoal = Math.min(amount, goalHolding({ id: goal.id, totalSaved: saved, totalCovered: 0 }, mirrors).inBanks);
    for (const [part, counted] of [[ofTheGoal, true], [round2(amount - ofTheGoal), false]] as const) {
      if (part <= 0.005) continue;
      const data = { goalId: goal.id, amount: part, contributionType: "withdrawal" as const, date, notes: note, accountId };
      if (counted) placed.written.contributions.push({ id: newId(), data });
      placed.written.transactions.push({ id: newId(), data: contributionMirror(goal, data) });
    }
  }
  return placed;
}

/** The list with these records on their new cards, their old pairs tied. */
export function withPlaced(transactions: Transaction[], { moved, ties }: Pick<PlacedGoals, "moved" | "ties">): Transaction[] {
  const cards = new Map(moved.transactions.map((m) => [m.id, m.accountId]));
  const tied = new Map(ties.flatMap(({ expenseId, withdrawalId, ...fromGoal }) => [[expenseId, fromGoal], [withdrawalId, { paidExpenseId: expenseId }]] as [string, Partial<Transaction>][]));
  return transactions.map((tx) => {
    const accountId = cards.get(tx.id);
    const tie = tied.get(tx.id);
    return accountId || tie ? { ...tx, ...(accountId ? { accountId } : {}), ...(tie ? { ...tie, tiedOnRead: undefined } : {}) } : tx;
  });
}

export interface PlacedCard {
  account: MoneyAccount;
  /** Set aside in it, for every goal. */
  held: number;
  /** Absent when its balance is not known. */
  money?: FreeMoney;
}

/** What each card these answers name will show once this one is deleted. A goal with no answer yet counts nowhere. */
export function cardsAfter(
  { goals, places, accounts, accountId, checkIns, transactions }: { goals: InvestmentGoalWithStats[]; places: GoalPlaces; accounts: MoneyAccount[]; accountId: string; checkIns: BalanceCheckIn[]; transactions: Transaction[] },
): PlacedCard[] {
  let id = 0;
  const placed = placeGoals({ contributions: [], transactions }, { goals, places, accounts, accountId, onDevice: [], note: "", newId: () => `after-${++id}` });
  const open = new Map(goals.filter((goal) => !places[goal.id]).map((goal) => [goal.id, keptIn(goal.id, transactions, accounts, accountId)]));
  const rows = [
    ...withPlaced(transactions, placed).filter((tx) => !(goalInBank(tx) && open.get(tx.goalId ?? "")?.counts(tx))),
    ...placed.written.transactions.map((row) => ({ ...row.data, id: row.id }) as Transaction),
  ];
  const left = accountsWithout(accounts, accountId);
  const held = goalHeldByAccount(left, rows);
  const free = freeByAccount(left, readCheckIns(withoutAccount(checkIns, accountId), left, rows).at(-1), rows);
  return left.filter((account) => Object.values(places).includes(account.id)).map((account) => ({ account, held: held[account.id] ?? 0, money: free[account.id] }));
}
