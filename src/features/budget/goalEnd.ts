import type { CreateBillPaymentDTO, CreateDebtPaymentDTO, CreateInvestmentContributionDTO, CreateTransactionDTO, GoalEnd, GoalPart, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { isSpending } from "../../shared/utils/moneyModel";
import { isAfterReading } from "../../shared/utils/balance";
import { textKey } from "../../shared/utils/cleanText";
import { round2 } from "../../shared/utils/rounding";
import { firestoreToDate, startOfDay, toISODay } from "../../shared/utils/dates";
import { goalHolding } from "./goalHolding";
import type { GoalRefund } from "./goalRefund";

// What becomes of a goal's money (DECISIONS `[goal:done]`, `[goal:spend-slowly]`).
//
// It comes out as withdrawals: each either pays an expense — a new one, or ones
// already written — or is free again. Spent bit by bit, the goal goes on with
// the rest (`goalSpendRecords`). Closed, everything of the user's own comes out
// and the goal stays, marked `ended` with the ids of what was written, so that
// opening it again takes back exactly that. Nothing here is income.

/** What the user answered. Amounts in the base currency. */
export type GoalEndAnswer =
  | { how: "spent"; date: Date; amount: number; accountId?: string; categoryId: string }
  /**
   * Spending they had already written: these expenses, whole. What someone held
   * paid them, except the ones in `byCard` (ids): their own card did, and the
   * holder gives the money back.
   */
  | { how: "written"; date: Date; expenses: Transaction[]; byCard?: string[] }
  /** Nothing of it was spent, and nothing will be. */
  | { how: "back"; date: Date }
  /** Spent bit by bit until now: what is left is free again. Gone elsewhere: `goalElsewhere.ts`. */
  | { how: "done"; date: Date };

/** One expense, or some, out of a goal that goes on; `part`: the one of its parts they paid,
 * `counted` the expenses already in the goal's account, which only take the part's name. */
export type GoalSpendAnswer = { part?: string; counted?: string[] } & (
 
  /** `holder`: who paid it, out of what they hold. Without one, the user, from `accountId`. */
  | { how: "spent"; date: Date; amount: number; description: string; accountId?: string; holder?: string; categoryId: string }
  | Extract<GoalEndAnswer, { how: "written" }>
);

/** Some of the goal's money, where it sits. */
export interface Pot {
  amount: number;
  accountId?: string;
  heldBy?: string;
  /** False: from before goals were recorded in Transactions — never counted as set aside, so nothing there takes it out. */
  recorded: boolean;
}

/** Money taken out of a pot: for an expense, or freed. */
interface Piece extends Pot {
  expenseId?: string;
  date: Date;
  /** The last reading of the banks, on that same day, holds the expense: so it holds this too. */
  inReading?: boolean;
  /** What its records say of themselves, when neither spent nor free again. */
  notes?: string;
}

/** What an expense takes out of a pot: which expense, on which day and, when it is not the pot's own, on which card. */
type TakenFor = Pick<Piece, "expenseId" | "date" | "inReading" | "notes"> & { on?: { accountId?: string } };

const dayOf = (date: Date) => startOfDay(firestoreToDate(date)).getTime();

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

/**
 * The day `amount` can leave a pot: the one asked for or, where the pot did not
 * hold that much yet, the day it came to. Earlier, the goal would hold less
 * than nothing in between.
 */
function dayItHad(moves: { date: Date; amount: number }[], amount: number, asked: Date): Date {
  const days = [...new Set(moves.map((m) => dayOf(m.date)))].sort((a, b) => a - b);
  const heldOn = (day: number) => round2(moves.reduce((sum, m) => (dayOf(m.date) <= day ? sum + m.amount : sum), 0));
  const later = days.filter((d) => d > dayOf(asked));
  const enough = (from: number) => [from, ...later.filter((d) => d > from)].every((d) => heldOn(d) >= amount - 0.005);
  if (later.length === 0 || enough(dayOf(asked))) return asked;
  return new Date(later.find(enough) ?? later[later.length - 1]);
}

export interface GoalMoneyRecords {
  contributions: { id: string; data: CreateInvestmentContributionDTO & { paidExpenseId?: string } }[];
  /** The withdrawals as Transactions keeps them, and the new expenses. */
  transactions: { id: string; data: CreateTransactionDTO }[];
  /** Expenses already written: what the goal paid of each, and for which of its parts. */
  ties: ({ id: string } & Pick<Transaction, "fromGoalId" | "fromGoalName" | "fromGoalAmount" | "goalPartId">)[];
  /** The goal's parts, when the payment ticks one. */
  parts?: GoalPart[];
}

export interface GoalEndRecords extends GoalMoneyRecords {
  ended: GoalEnd;
  /** The repayment or the bill's payment the money made (`goalElsewhere.ts`). */
  debtPayments?: { id: string; data: CreateDebtPaymentDTO }[];
  /** What was given back of what the goal had paid (`goalRefund.ts`), written with the rest. */
  refund?: GoalRefund;
  billPayments?: { id: string; data: CreateBillPaymentDTO }[];
}

/** A deposit or a withdrawal as Transactions keeps it: all its contribution says, and which goal or investment it is. */
export const contributionMirror = (
  goal: Pick<InvestmentGoalWithStats, "id" | "name">,
  { amount, date, notes, accountId, heldBy, paidExpenseId, contributionType }: GoalMoneyRecords["contributions"][number]["data"],
  isGoalTransaction = true,
): CreateTransactionDTO => ({
  amount,
  type: "investment",
  categoryId: "",
  date,
  description: goal.name,
  notes,
  isInvestmentTransaction: true,
  isGoalTransaction,
  goalId: goal.id,
  goalName: goal.name,
  contributionType,
  accountId,
  heldBy,
  paidExpenseId,
});

export type GoalOf = Pick<InvestmentGoalWithStats, "id" | "name" | "totalSaved" | "totalCovered">;

/** What the records say of themselves, in the user's language. */
export interface Words {
  spent: string;
  back: string;
  fromGoal: string;
}

/** The goal's money ready to be taken out, pot by pot, and what was taken as the records to write. */
export function moneyOut(goal: GoalOf, transactions: Transaction[], words: Words, newId: () => string, readAt?: Date) {
  const own = transactions.filter((tx) => tx.isGoalTransaction && tx.goalId === goal.id);
  const pots = goalPots(goal, transactions).map((pot) => ({
    ...pot,
    moves: own
      .filter((tx) => (pot.heldBy ? textKey(tx.heldBy ?? "") === textKey(pot.heldBy) : !tx.heldBy && (tx.accountId ?? "") === (pot.accountId ?? "")))
      .map((tx) => ({ date: tx.date, amount: tx.contributionType === "withdrawal" ? -tx.amount : tx.amount })),
  }));
  const heldPots = pots.filter((pot) => pot.heldBy);
  const keptPots = pots.filter((pot) => !pot.heldBy);
  /** What is kept, the paying card's own part first. */
  const keptFor = (accountId?: string) => [...keptPots].sort((a, b) => Number((b.accountId ?? "") === (accountId ?? "")) - Number((a.accountId ?? "") === (accountId ?? "")));
  const saved = round2(pots.reduce((sum, pot) => sum + pot.amount, 0));
  const pieces: Piece[] = [];
  /** Takes up to `amount` out of these pots; what it took, and how much of it the goal's records know of. */
  const take = (from: typeof pots, amount: number, { on, ...taken }: TakenFor) => {
    let left = round2(amount);
    let recorded = 0;
    for (const pot of from) {
      const part = round2(Math.min(pot.amount, left));
      if (part <= 0.005) continue;
      const date = dayItHad(pot.moves, part, taken.date);
      const { moves, ...where } = pot;
      pieces.push({ ...where, ...on, ...taken, amount: part, date, inReading: taken.inReading && dayOf(date) === dayOf(taken.date) });
      moves.push({ date, amount: -part });
      pot.amount = round2(pot.amount - part);
      left = round2(left - part);
      if (pot.recorded) recorded = round2(recorded + part);
    }
    return { left, recorded };
  };

  const expenses: GoalMoneyRecords["transactions"] = [];
  const ties: GoalMoneyRecords["ties"] = [];

  /** A new expense, paid out of these pots as far as they go. `named`: it says the goal even when they paid none of it. */
  const write = (expense: { amount: number; accountId?: string; description: string; categoryId: string; date: Date }, from: typeof pots, named = false) => {
    if (expense.amount <= 0.005) return;
    const id = newId();
    const paid = take(from, expense.amount, { expenseId: id, date: expense.date }).recorded;
    const ofGoal = { fromGoalId: goal.id, fromGoalName: goal.name, fromGoalAmount: paid };
    expenses.push({ id, data: { ...expense, amount: round2(expense.amount), type: "expense", ...(paid > 0.005 ? { notes: words.fromGoal, ...ofGoal } : named ? ofGoal : {}) } });
  };

  /**
   * Expenses already there, paid as far as the goal goes. `goesOn`: the goal does, so what someone holds stays with them
   * where the user's card paid, and an expense says the goal even when it paid none of it.
   */
  const payWritten = (answer: Extract<GoalEndAnswer, { how: "written" }>, goesOn = false) => {
    const paid = answer.expenses.map((expense) => ({ expense, left: round2(Math.abs(expense.amount)), recorded: 0 }));
    const pay = (from: (accountId?: string) => typeof pots, how: (expense: Transaction) => TakenFor | undefined) => {
      for (const row of paid) {
        const taken = how(row.expense);
        if (!taken) continue;
        const { left, recorded } = take(from(row.expense.accountId), row.left, taken);
        row.left = left;
        row.recorded = round2(row.recorded + recorded);
      }
    };
    /** As the expense was: its day — today at the latest — and whether the banks' last reading, taken that day, holds it. */
    const asWritten = (expense: Transaction): TakenFor => {
      const date = dayOf(expense.date) > dayOf(answer.date) ? answer.date : firestoreToDate(expense.date);
      const read = !!readAt && dayOf(date) === dayOf(readAt) && dayOf(date) === dayOf(expense.date) && !isAfterReading(expense, readAt);
      return { expenseId: expense.id, date, inReading: read || undefined };
    };
    // What someone held paid these: it left one card and the expense is on another, so the one it is on is made whole.
    pay(() => heldPots, (expense) => (answer.byCard?.includes(expense.id) ? undefined : { ...asWritten(expense), on: { accountId: expense.accountId } }));
    pay(keptFor, asWritten);
    // The user's own card paid: what is still held comes back to the card it left, now.
    if (!goesOn) pay(() => heldPots, (expense) => ({ expenseId: expense.id, date: answer.date }));
    for (const { expense, recorded } of paid) {
      if (recorded > 0.005 || goesOn) ties.push({ id: expense.id, fromGoalId: goal.id, fromGoalName: goal.name, fromGoalAmount: recorded });
    }
  };

  const records = (): GoalMoneyRecords => {
    const contributions: GoalMoneyRecords["contributions"] = [];
    const mirrors: GoalMoneyRecords["transactions"] = [];
    for (const { amount, accountId, heldBy, recorded, expenseId, date, inReading, notes = expenseId ? words.spent : words.back } of pieces) {
      const data = { goalId: goal.id, amount, contributionType: "withdrawal" as const, date, notes, accountId, heldBy, paidExpenseId: expenseId };
      contributions.push({ id: newId(), data });
      if (!recorded) continue;
      mirrors.push({ id: newId(), data: { ...contributionMirror(goal, data), ...(inReading ? { inReading } : {}) } });
    }

    return { contributions, transactions: [...mirrors, ...expenses], ties };
  };

  return { pots, heldPots, keptFor, saved, take, write, payWritten, records };
}

/** Everything closing the goal writes, under ids made here. */
export function goalEndRecords(
  goal: GoalOf,
  transactions: Transaction[],
  answer: GoalEndAnswer,
  words: Words,
  newId: () => string,
  /** When the banks were last read. */
  readAt?: Date,
): GoalEndRecords {
  const out = moneyOut(goal, transactions, words, newId, readAt);
  let spent = 0;

  if (answer.how === "spent") {
    const { date, categoryId } = answer;
    spent = round2(answer.amount);
    let left = spent;
    // What someone held left its card when it was handed over: its expense is written there, where the two cancel.
    for (const pot of out.heldPots) {
      const amount = round2(Math.min(pot.amount, left));
      left = round2(left - amount);
      out.write({ amount, accountId: pot.accountId, description: `${goal.name} · ${pot.heldBy}`, categoryId, date }, [pot]);
    }
    out.write({ amount: left, accountId: answer.accountId, description: goal.name, categoryId, date }, out.keptFor(answer.accountId));
  }

  if (answer.how === "written") {
    spent = round2(answer.expenses.reduce((sum, tx) => sum + Math.abs(tx.amount), 0));
    out.payWritten(answer);
  }

  out.take(out.pots, out.saved, { date: answer.date });

  const records = out.records();
  return {
    ...records,
    ended: {
      how: answer.how === "back" ? "back" : "spent",
      on: toISODay(answer.date),
      saved: out.saved,
      spent,
      contributionIds: records.contributions.map((c) => c.id),
      transactionIds: records.transactions.map((r) => r.id),
      ...(answer.how === "written" ? { tiedIds: answer.expenses.map((tx) => tx.id) } : {}),
    },
  };
}

/**
 * What a payment out of a goal that goes on writes. Past what the goal has, the
 * rest is the card's own spending: the one expense says how much the goal paid.
 */
export function goalSpendRecords(goal: GoalOf, transactions: Transaction[], answer: GoalSpendAnswer, words: Words, newId: () => string, readAt?: Date): GoalMoneyRecords {
  const out = moneyOut(goal, transactions, words, newId, readAt);
  const itsOwn = answer.how === "written" ? answer.expenses.filter((tx) => answer.counted?.includes(tx.id)) : [];
  if (answer.how === "written") out.payWritten({ ...answer, expenses: answer.expenses.filter((tx) => !itsOwn.includes(tx)) }, true);
  else {
    const { amount, description, categoryId, date } = answer;
    const held = answer.holder === undefined ? undefined : out.heldPots.filter((pot) => textKey(pot.heldBy ?? "") === textKey(answer.holder ?? ""));
    // What someone held left its card when it was handed over: the expense is written there, where the two cancel.
    const accountId = held ? held[0]?.accountId : answer.accountId;
    out.write({ amount, accountId, description, categoryId, date }, held ?? out.keptFor(accountId), true);
  }
  const records = out.records();
  if (!answer.part) return records;
  const paid = { goalPartId: answer.part };
  return {
    ...records,
    transactions: records.transactions.map((r) => (r.data.type === "expense" ? { ...r, data: { ...r.data, ...paid } } : r)),
    ties: [...records.ties, ...itsOwn.map(({ id }) => ({ id }))].map((tie) => ({ ...tie, ...paid })),
  };
}

/** Every expense that was the goal's, as they stand now: the ones that name it, and the ones closing it wrote or picked. */
export function goalExpenses(goal: Pick<InvestmentGoalWithStats, "id" | "ended">, transactions: Transaction[]): Transaction[] {
  const { ended } = goal;
  const written = new Set(ended?.transactionIds);
  const picked = new Set(ended?.tiedIds);
  // Gone elsewhere, what closing it wrote is where the money went, not what the goal was spent on.
  const its = (tx: Transaction) => (written.has(tx.id) ? !ended?.to : tx.fromGoalId === goal.id || picked.has(tx.id));
  return transactions.filter((tx) => its(tx) && isSpending(tx));
}

/** What was spent on the goal: its expenses, whole. Until Transactions are in, what its own records know. */
export function goalSpent(goal: Pick<InvestmentGoalWithStats, "id" | "ended" | "spentSoFar">, transactions: Transaction[] | undefined): number {
  if (!transactions) return round2((goal.ended?.spent ?? 0) + (goal.spentSoFar ?? 0));
  return round2(goalExpenses(goal, transactions).reduce((sum, tx) => sum + Math.abs(tx.amount), 0));
}

/**
 * The expenses a goal can be said to have paid already: plain ones, no other goal's, bill's or debt's — newest first.
 * `also`: more that can be picked, whatever they are.
 */
export function payableExpenses(transactions: Transaction[], isLocked: (tx: Transaction) => boolean, also: (tx: Transaction) => boolean = () => false): Transaction[] {
  return transactions
    .filter((tx) => isSpending(tx) && (also(tx) || (!tx.fromGoalId && !tx.billId && !isLocked(tx))))
    .sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime());
}
