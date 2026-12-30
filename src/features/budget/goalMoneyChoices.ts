import type { InvestmentGoalWithStats } from "../../shared/types/IndexTypes";
import { usePendingRecords } from "../../shared/hooks/usePendingRecords";
import { canDepositTo, canWithdrawFrom } from "./components/useGoalEnd";
import { isSavingsGoal } from "./goalKinds";
import { useInvestmentGoals } from "./useInvestments";

/** Whose money moves: a savings goal's, or an investment's (the Investments page's records, monthly set-asides included). */
export type GoalMoneyKind = "goal" | "investment";
export type GoalMoneyWay = "deposit" | "withdrawal";
export type GoalMoneyChoices = Record<GoalMoneyWay, InvestmentGoalWithStats[]>;

const WAYS: readonly GoalMoneyWay[] = ["deposit", "withdrawal"];

/** The ways at least one of them can take now. */
export const waysOf = (choices: GoalMoneyChoices) => WAYS.filter((way) => choices[way].length > 0);

/** Which goals and which investments money can go into or come out of now, for «Νέα συναλλαγή». */
export function useGoalMoneyChoices({ fetch = true }: { fetch?: boolean } = {}): Record<GoalMoneyKind, GoalMoneyChoices> {
  const { data: goals } = useInvestmentGoals({ fetch });
  const { busy } = usePendingRecords();
  const free = goals.filter((goal) => !busy("investmentGoals", goal.id));
  const of = (list: InvestmentGoalWithStats[]): GoalMoneyChoices => ({ deposit: list.filter(canDepositTo), withdrawal: list.filter(canWithdrawFrom) });
  return { goal: of(free.filter(isSavingsGoal)), investment: of(free.filter((goal) => !isSavingsGoal(goal))) };
}
