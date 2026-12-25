import { realDelta } from "../accounts/accountsUtils";
import type { InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { textKey } from "../../shared/utils/cleanText";
import { round2 } from "../../shared/utils/rounding";

// Where a savings goal's money is now.
//
// Some of it can sit in your own bank, set aside (the usual case); some can
// have been handed to someone to keep — the friend booking the trip
// (`heldBy`). The first never left your cards; the second did, from the card
// it was given from, and comes back to a card only when it is returned.
//
// Read from the goal's records in Transactions (its "mirrors"): every deposit
// and withdrawal is one, with the card and the person on it.

const key = (name: string) => textKey(name);

export interface GoalHolder {
  /** As first written. */
  name: string;
  /** What they hold of the goal now. */
  amount: number;
  /** The card it was given from — where it goes back to, and where its spending is written. */
  accountId?: string;
}

export interface GoalHolding {
  holders: GoalHolder[];
  /** Kept in your own banks, set aside. The goal's balance less what others hold. */
  inBanks: number;
  /** Of `inBanks`, what the goal's records account for — see `goalPots`. */
  inBanksRecorded: number;
}

const mirrorsOf = (goalId: string, transactions: Transaction[]) => transactions.filter((tx) => tx.isGoalTransaction && tx.goalId === goalId);
const signed = (tx: Transaction) => (tx.contributionType === "withdrawal" ? -tx.amount : tx.amount);

export function goalHolding(goal: Pick<InvestmentGoalWithStats, "id" | "totalSaved" | "totalCovered">, transactions: Transaction[]): GoalHolding {
  const byPerson = new Map<string, GoalHolder>();
  let bankRecorded = 0;
  for (const tx of mirrorsOf(goal.id, transactions)) {
    if (!tx.heldBy) {
      bankRecorded += signed(tx);
      continue;
    }
    const k = key(tx.heldBy);
    const holder = byPerson.get(k) ?? { name: tx.heldBy.trim(), amount: 0, accountId: undefined };
    holder.amount = round2(holder.amount + signed(tx));
    // The card it was given from, by the first deposit that names one.
    if (tx.contributionType !== "withdrawal" && holder.accountId === undefined) holder.accountId = tx.accountId;
    byPerson.set(k, holder);
  }
  const holders = [...byPerson.values()].filter((h) => h.amount > 0.005);
  const outside = round2(holders.reduce((sum, h) => sum + h.amount, 0));
  // Neither in your bank nor held by anyone: what someone else paid. Left in
  // "in your bank" it would be spent a second time when the goal is closed — the
  // expense was written the day they paid.
  const inBanks = round2(Math.max(goal.totalSaved - outside - (goal.totalCovered ?? 0), 0));
  return { holders, inBanks, inBanksRecorded: round2(Math.min(Math.max(bankRecorded, 0), inBanks)) };
}

/**
 * The part of the goal that was your money: all of it, less what other people
 * paid. It is what giving the goal up frees and what closing it spends — what
 * someone covered was spent the day they paid, and was never set aside.
 */
export function ownSaved(goal: Pick<InvestmentGoalWithStats, "totalSaved" | "totalCovered">): number {
  return round2(Math.max(goal.totalSaved - (goal.totalCovered ?? 0), 0));
}

/** What was put together for the goal so far: what is in it, and what it has already paid. */
export const collected = (goal: Pick<InvestmentGoalWithStats, "totalSaved" | "spentSoFar">): number => round2((goal.totalSaved ?? 0) + (goal.spentSoFar ?? 0));

/**
 * What deleting the goal and all its records does to each card: every record
 * taken back, so money given away returns to the card it left. Account id →
 * change ("" for the main account).
 */
export function undoByAccount(goalId: string, transactions: Transaction[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const tx of mirrorsOf(goalId, transactions)) {
    const delta = realDelta(tx);
    if (Math.abs(delta) < 0.005) continue;
    const k = tx.accountId ?? "";
    out[k] = round2((out[k] ?? 0) - delta);
  }
  return out;
}
