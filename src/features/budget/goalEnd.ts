import type { CreateInvestmentContributionDTO, CreateTransactionDTO, GoalEnd, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { isSpending } from "../../shared/utils/moneyModel";
import { round2 } from "../../shared/utils/rounding";
import { firestoreToDate, toISODay } from "../../shared/utils/dates";
import { goalHolding } from "./goalHolding";

// A goal that filled, and what became of its money (DECISIONS `[goal:done]`).
//
// Everything of the user's own that is in the goal comes out, as withdrawals:
// each either pays an expense — a new one, or ones already written — or is free
// again. The goal stays, marked `ended` with the ids of what was written, so
// that opening it again takes back exactly that. Nothing here is income.

/** What the user answered. Amounts in the base currency. */
export type GoalEndAnswer =
  | { how: "spent"; date: Date; amount: number; accountId?: string; categoryId: string }
  /** Spending they had already written: these expenses, whole. */
  | { how: "written"; date: Date; expenses: Transaction[] }
  | { how: "back"; date: Date };

/** Some of the goal's money, where it sits. */
interface Pot {
  amount: number;
  accountId?: string;
  heldBy?: string;
  /** False: from before goals were recorded in Transactions — never counted as set aside, so nothing there takes it out. */
  recorded: boolean;
}

/** Money taken out of a pot: for an expense, or freed. */
interface Piece extends Pot {
  expenseId?: string;
}

/**
 * The user's own money in the goal: what others hold first (it has left the
 * cards already), then what each card keeps, then what no record accounts for.
 */
export function goalPots(goal: Pick<InvestmentGoalWithStats, "id" | "totalSaved" | "totalCovered">, transactions: Transaction[]): Pot[] {
  const { holders, inBanks, inBanksRecorded } = goalHolding(goal, transactions);
  const kept = new Map<string, number>();
  for (const tx of transactions) {
    if (!tx.isGoalTransaction || tx.goalId !== goal.id || tx.heldBy) continue;
    const at = tx.accountId ?? "";
    kept.set(at, round2((kept.get(at) ?? 0) + (tx.contributionType === "withdrawal" ? -tx.amount : tx.amount)));
  }
  const pots: Pot[] = holders.map((h) => ({ amount: h.amount, accountId: h.accountId, heldBy: h.name, recorded: true }));
  // A card more was taken from than it kept leaves the others with more than there is: only what there is comes out.
  let left = inBanksRecorded;
  for (const [accountId, amount] of kept) {
    const take = round2(Math.min(Math.max(amount, 0), left));
    if (take <= 0.005) continue;
    pots.push({ amount: take, accountId: accountId || undefined, recorded: true });
    left = round2(left - take);
  }
  const unrecorded = round2(inBanks - inBanksRecorded + left);
  if (unrecorded > 0.005) pots.push({ amount: unrecorded, recorded: false });
  return pots;
}

export interface GoalEndRecords {
  contributions: { id: string; data: CreateInvestmentContributionDTO & { paidExpenseId?: string } }[];
  /** The withdrawals as Transactions keeps them, and the new expenses. */
  transactions: { id: string; data: CreateTransactionDTO }[];
  /** Expenses already written: what the goal paid of each. */
  ties: { id: string; fromGoalId: string; fromGoalName: string; fromGoalAmount: number }[];
  ended: GoalEnd;
}

/** Everything the answer writes, under ids made here. */
export function goalEndRecords(
  goal: Pick<InvestmentGoalWithStats, "id" | "name" | "totalSaved" | "totalCovered">,
  transactions: Transaction[],
  answer: GoalEndAnswer,
  words: { spent: string; back: string; fromGoal: string },
  newId: () => string,
): GoalEndRecords {
  const pots = goalPots(goal, transactions).map((pot) => ({ ...pot }));
  const saved = round2(pots.reduce((sum, pot) => sum + pot.amount, 0));
  const pieces: Piece[] = [];
  /** Takes up to `amount` out of these pots for an expense; what it took. */
  const take = (from: Pot[], amount: number, expenseId: string): number => {
    let need = round2(amount);
    let recorded = 0;
    for (const pot of from) {
      const part = round2(Math.min(pot.amount, need));
      if (part <= 0.005) continue;
      pieces.push({ ...pot, amount: part, expenseId });
      pot.amount = round2(pot.amount - part);
      need = round2(need - part);
      if (pot.recorded) recorded = round2(recorded + part);
    }
    return recorded;
  };

  const expenses: GoalEndRecords["transactions"] = [];
  const ties: GoalEndRecords["ties"] = [];
  let spent = 0;

  if (answer.how === "spent") {
    spent = round2(answer.amount);
    const write = (amount: number, accountId: string | undefined, description: string, from: Pot[]) => {
      if (amount <= 0.005) return;
      const id = newId();
      const paid = take(from, amount, id);
      expenses.push({
        id,
        data: {
          amount: round2(amount),
          type: "expense",
          categoryId: answer.categoryId,
          date: answer.date,
          description,
          accountId,
          ...(paid > 0.005 ? { notes: words.fromGoal, fromGoalId: goal.id, fromGoalName: goal.name, fromGoalAmount: paid } : {}),
        },
      });
    };
    let left = spent;
    // What someone held left its card when it was handed over: its expense is written there, where the two cancel.
    for (const pot of pots.filter((p) => p.heldBy)) {
      const part = round2(Math.min(pot.amount, left));
      left = round2(left - part);
      write(part, pot.accountId, `${goal.name} · ${pot.heldBy}`, [pot]);
    }
    write(left, answer.accountId, goal.name, pots.filter((p) => !p.heldBy));
  }

  if (answer.how === "written") {
    for (const expense of answer.expenses) {
      const amount = Math.abs(expense.amount);
      spent = round2(spent + amount);
      const paid = take(pots, amount, expense.id);
      if (paid > 0.005) ties.push({ id: expense.id, fromGoalId: goal.id, fromGoalName: goal.name, fromGoalAmount: paid });
    }
  }

  for (const pot of pots) if (pot.amount > 0.005) pieces.push({ ...pot });

  const contributions: GoalEndRecords["contributions"] = [];
  const mirrors: GoalEndRecords["transactions"] = [];
  for (const { amount, accountId, heldBy, recorded, expenseId } of pieces) {
    const notes = expenseId ? words.spent : words.back;
    // An expense the goal's records paid nothing of does not say a goal paid it.
    const paidExpenseId = recorded ? expenseId : undefined;
    contributions.push({ id: newId(), data: { goalId: goal.id, amount, contributionType: "withdrawal", date: answer.date, notes, accountId, heldBy, paidExpenseId } });
    if (!recorded) continue;
    mirrors.push({
      id: newId(),
      data: { amount, type: "investment", categoryId: "", date: answer.date, description: goal.name, notes, isInvestmentTransaction: true, isGoalTransaction: true, goalId: goal.id, goalName: goal.name, contributionType: "withdrawal", accountId, heldBy, paidExpenseId },
    });
  }

  const written = [...mirrors, ...expenses];
  return {
    contributions,
    transactions: written,
    ties,
    ended: {
      how: answer.how === "back" ? "back" : "spent",
      on: toISODay(answer.date),
      saved,
      spent,
      contributionIds: contributions.map((c) => c.id),
      transactionIds: written.map((r) => r.id),
      ...(answer.how === "written" ? { tiedIds: answer.expenses.map((tx) => tx.id) } : {}),
    },
  };
}

/**
 * What was spent, as its expenses stand now: one deleted since no longer
 * counts. The figure kept with the goal until Transactions are in.
 */
export function spentNow(ended: GoalEnd, transactions: Transaction[] | undefined): number {
  if (!transactions || ended.how === "back") return ended.spent;
  const ids = new Set([...ended.transactionIds, ...(ended.tiedIds ?? [])]);
  return round2(transactions.reduce((sum, tx) => (ids.has(tx.id) && isSpending(tx) ? sum + Math.abs(tx.amount) : sum), 0));
}

/** The expenses a goal can be said to have paid already: plain ones, no other goal's, bill's or debt's — newest first. */
export function payableExpenses(transactions: Transaction[], isLocked: (tx: Transaction) => boolean): Transaction[] {
  return transactions
    .filter((tx) => isSpending(tx) && !tx.fromGoalId && !tx.billId && !isLocked(tx))
    .sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime());
}
