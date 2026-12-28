import type { GoalPart, InvestmentContribution, Transaction, UpdateTransactionDTO } from "../../shared/types/IndexTypes";
import { goalPaid } from "../../shared/utils/moneyModel";
import { firestoreToDate, parseISODay, todayISO } from "../../shared/utils/dates";
import { nameKey } from "../../shared/utils/nameMatch";
import { round2 } from "../../shared/utils/rounding";
import { mergeFields, withoutUndefined } from "../../lib/listCache";
import { moneyOut, type GoalMoneyRecords, type GoalOf, type Words } from "./goalEnd";
import { goalPaymentsOf, type GoalRefund } from "./goalRefund";

// An expense a goal paid, corrected (DECISIONS `[goal:expense-edit]`): what the goal gave for it goes back in, and the goal
// pays it again as it is now. The withdrawals already written are changed in place; one more is added, one too many goes.

export interface GoalExpenseEdit {
  records: GoalMoneyRecords & { refund: GoalRefund };
  /** What the goal paid of it before, and pays now. */
  before: number;
  pays: number;
  /** What the goal keeps after. */
  left: number;
  /** Its withdrawals as Transactions had them and has them now, for the readings of the banks that counted them. */
  moved: { was: Transaction; is?: Transaction }[];
}

/** Someone who held money of the goal paid it, not a card. */
export const paidByHolder = (expense: Pick<Transaction, "id">, transactions: Transaction[]) =>
  transactions.some((tx) => tx.isGoalTransaction && tx.contributionType === "withdrawal" && tx.paidExpenseId === expense.id && !!tx.heldBy && !tx.refundId);

/** Its money can be corrected on its own: a goal paid it and nothing else holds it, such as a bill or a debt. */
export const goalExpenseEditable = (tx: Transaction) => goalPaid(tx) > 0 && !tx.billId && !tx.debtId && !tx.debtPaymentId && !tx.businessEntryId && !tx.refundId;

const orNull = <T>(value: T | undefined) => value ?? null;

/** What correcting `expense` with `data` writes. The goal is still open: closed, it is opened again first. */
export function goalExpenseEdit(
  goal: GoalOf,
  contributions: InvestmentContribution[],
  transactions: Transaction[],
  expense: Transaction,
  data: UpdateTransactionDTO,
  { words, newId, readAt }: { words: Words; newId: () => string; readAt?: Date },
): GoalExpenseEdit {
  const paidWith = goalPaymentsOf(goal, expense.id, contributions, transactions).map(({ c }) => c);
  const mirrors = transactions.filter((tx) => tx.isGoalTransaction && tx.goalId === goal.id && tx.contributionType === "withdrawal" && tx.paidExpenseId === expense.id && !tx.refundId);
  const before = round2(paidWith.reduce((sum, c) => sum + c.amount, 0));
  const whole = { ...goal, totalSaved: round2(goal.totalSaved + before) };
  const changed = mergeFields(expense, data);

  const out = moneyOut(whole, transactions.filter((tx) => !mirrors.includes(tx)), words, newId, readAt);
  // Of several who hold money of the goal, the one who paid it pays it again, before the others.
  const payers = mirrors.map((tx) => nameKey(tx.heldBy ?? ""));
  const turn = (heldBy = "") => (payers.includes(nameKey(heldBy)) ? payers.indexOf(nameKey(heldBy)) : payers.length);
  out.heldPots.sort((a, b) => turn(a.heldBy) - turn(b.heldBy));
  out.payWritten({ how: "written", date: parseISODay(todayISO())!, expenses: [changed], byCard: paidByHolder(expense, transactions) ? [] : [expense.id] }, true);
  const paid = out.records();
  const pays = round2(paid.contributions.reduce((sum, c) => sum + c.data.amount, 0));

  const again = <T extends { id: string }, D>(was: T[], now: { id: string; data: D }[]) => ({
    kept: now.slice(0, was.length).map(({ data: is }, i) => ({ was: was[i], data: is })),
    added: now.slice(was.length),
    gone: was.slice(now.length),
  });
  const gave = again(paidWith, paid.contributions);
  const wrote = again(mirrors, paid.transactions);
  // Held by a reading of its day, it still is while the day stays: `readAt` is only the last one.
  for (const { was, data: is } of wrote.kept) if (was.inReading && firestoreToDate(was.date).getTime() === is.date.getTime()) is.inReading = true;
  const { fromGoalId, fromGoalName, fromGoalAmount } = paid.ties[0];
  const place = ({ amount, date, notes, accountId, heldBy }: Pick<Transaction, "amount" | "date" | "notes" | "accountId" | "heldBy">) => ({ amount, date, notes: orNull(notes), accountId: orNull(accountId), heldBy: orNull(heldBy), paidExpenseId: expense.id });
  const asRow = ({ id, data: is }: GoalMoneyRecords["transactions"][number]) => ({ ...is, id, userId: expense.userId, createdAt: new Date() }) as Transaction;
  // One more is corrected from nothing, where the expense was: a reading that had not seen the expense stands as it was read.
  const fromNothing = (is: Transaction) => ({ was: { ...is, amount: 0, date: expense.date, createdAt: expense.createdAt, inReading: expense.inReading }, is });

  return {
    records: {
      contributions: gave.added,
      transactions: wrote.added,
      ties: [],
      gone: { contributionIds: gave.gone.map((c) => c.id), transactionIds: wrote.gone.map((tx) => tx.id) },
      refund: {
        rows: [],
        changes: [
          // The form always speaks for the fuel details: none takes them off.
          { id: expense.id, data: { ...withoutUndefined(data), metadata: orNull(data.metadata), fromGoalId, fromGoalName, fromGoalAmount } },
          ...wrote.kept.map(({ was, data: is }) => ({ id: was.id, data: { ...place(is), inReading: orNull(is.inReading) } })),
        ],
        contributionChanges: gave.kept.map(({ was, data: is }) => ({ id: was.id, data: place(is) })),
      },
    },
    before,
    pays,
    left: round2(out.pots.reduce((sum, pot) => sum + pot.amount, 0)),
    moved: [...wrote.kept.map(({ was, data: is }) => ({ was, is: { ...was, ...is, inReading: is.inReading } })), ...wrote.added.map((row) => fromNothing(asRow(row))), ...wrote.gone.map((was) => ({ was }))],
  };
}

/** An expense of the goal said to be for another of its parts, or for none: no money moves. `parts`: them, when a ✓ goes with it. */
export const movedToPart = (expenseId: string, goalPartId: string | null, parts?: GoalPart[]): GoalMoneyRecords & { refund: GoalRefund } => ({
  contributions: [],
  transactions: [],
  ties: [],
  ...(parts ? { parts } : {}),
  refund: { rows: [], changes: [{ id: expenseId, data: { goalPartId } }], contributionChanges: [] },
});
