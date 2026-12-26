import { goalHolding } from "./goalHolding";
import { isSavingsGoal } from "./goalKinds";
import { computeGoalStats } from "./investmentsUtils";
import { textKey } from "../../shared/utils/cleanText";
import type { InvestmentContribution, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";

/** Why one deposit cannot be deleted on its own. */
export type DepositStays =
  | { why: "ended" }
  /** Someone else paid it, and there is a debt to them for it. */
  | { why: "covered"; who: string }
  /** It came with another goal's money: that goal, opened again, takes it back. */
  | { why: "moved"; name: string }
  /** Some of it has already gone: only `left` is still where it was put. */
  | { why: "used"; left: number };

/** Whether a deposit can go by itself; the reason when it cannot. Taken anyway, the goal would be left with less than nothing. `all`: every deposit and withdrawal of it. */
export function depositStays(deposit: InvestmentContribution, goal: InvestmentGoalWithStats, goals: readonly InvestmentGoalWithStats[], transactions: Transaction[], all: InvestmentContribution[]): DepositStays | undefined {
  if (goal.ended) return { why: "ended" };
  if (deposit.coveredBy && deposit.debtId) return { why: "covered", who: deposit.coveredBy };
  const from = goals.find((g) => g.id !== goal.id && g.ended?.contributionIds.includes(deposit.id));
  if (from) return { why: "moved", name: from.name };

  if (!isSavingsGoal(goal)) {
    // What has come out of it stays out: without this deposit, more of that would read as gain.
    const takes = goal.totalSaved - computeGoalStats(goal, all.filter((c) => c.id !== deposit.id)).totalSaved;
    return takes + 0.005 < deposit.amount ? { why: "used", left: goal.totalSaved } : undefined;
  }

  const { holders, inBanks } = goalHolding(goal, transactions);
  const there = deposit.coveredBy ? goal.totalSaved : deposit.heldBy ? (holders.find((h) => textKey(h.name) === textKey(deposit.heldBy!))?.amount ?? 0) : inBanks;
  const left = Math.min(there, Math.max(goal.totalSaved, 0));
  return left + 0.005 < deposit.amount ? { why: "used", left } : undefined;
}
