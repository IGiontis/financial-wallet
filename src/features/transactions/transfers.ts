import type { Transaction } from "../../shared/types/IndexTypes";
import { TRANSFER_CATEGORY_ID } from "../../shared/utils/categories";
import { isRefunded } from "../../shared/utils/moneyModel";
import { round2 } from "../../shared/utils/rounding";

// ─── Moving money between your own accounts ──────────────────────────────────
//
// 200 taken out of Revolut as cash, 500 sent from Eurobank to Ethniki. Nothing
// was earned or spent; the money changed account. It is written as two
// transactions under one transfer id — an expense on the account it left and
// an income on the account it reached — so every account's balance moves by
// itself, the total does not move, and every report that counts what came in
// or went out leaves both out (`isMoneyMove`).
//
// The ids are fixed by the transfer's own, so saving a corrected transfer
// writes the same two documents again rather than leaving the old pair behind.

export interface TransferInput {
  /** The transfer's id; the two halves are named after it. */
  id: string;
  from: string;
  to: string;
  amount: number;
  date: Date;
  /** "Revolut → Μετρητά": what the list shows, and what search finds. */
  label: string;
  note?: string;
  /** Written from a bank reading on its own day; a correction keeps it — see `Transaction.inReading`. */
  inReading?: boolean;
}

/** A half as it is written, before the user and the timestamps are added. */
export type TransferRecord = Pick<Transaction, "id" | "type" | "amount" | "date" | "accountId" | "categoryId" | "description" | "transferId" | "transferPart" | "inReading"> & { notes?: string };

export const transferIds = (id: string) => ({ out: `xfer_${id}_out`, in: `xfer_${id}_in` });

/** The two halves of a transfer: out of `from`, into `to`, the same amount. */
export function transferRecords(input: TransferInput): [TransferRecord, TransferRecord] {
  const ids = transferIds(input.id);
  const amount = round2(input.amount);
  const common = { amount, date: input.date, categoryId: TRANSFER_CATEGORY_ID, description: input.label, transferId: input.id, ...(input.note ? { notes: input.note } : {}), ...(input.inReading ? { inReading: true } : {}) };
  return [
    { ...common, id: ids.out, type: "expense", accountId: input.from, transferPart: "out" },
    { ...common, id: ids.in, type: "income", accountId: input.to, transferPart: "in" },
  ];
}

/** Both halves of a transfer, found in a list of transactions. */
export function transferOf(transactions: Transaction[], transferId: string): { out?: Transaction; in?: Transaction } {
  const halves = transactions.filter((tx) => tx.transferId === transferId);
  return { out: halves.find((tx) => tx.transferPart === "out"), in: halves.find((tx) => tx.transferPart === "in") };
}

/**
 * The transactions as the list shows them, each thing that happened once: a
 * transfer by its "out" half, and money a goal spent by its expense. The other
 * one of either pair is a row of its own where the first is not in the list: a
 * withdrawal whose expense is gone, a transfer on the card it reached.
 *
 * Money paid and given back is no row at all, as if it had never left; only its
 * card shows that it did (`onCard`), and there the goal's side of it is still none.
 */
export function oneRowPerMove(transactions: Transaction[], { onCard = false } = {}): Transaction[] {
  const wanted = new Set(transactions.map((tx) => tx.paidExpenseId).filter(Boolean));
  const paid = new Set(transactions.filter((tx) => wanted.has(tx.id)).map((tx) => tx.id));
  const left = new Set(transactions.filter((tx) => tx.transferPart === "out").map((tx) => tx.transferId));
  const givenBack = (tx: Transaction) => isRefunded(tx) && (!onCard || !!tx.isGoalTransaction);
  return transactions.filter((tx) => !givenBack(tx) && !(tx.transferPart === "in" && left.has(tx.transferId)) && !(tx.paidExpenseId && paid.has(tx.paidExpenseId)));
}

export type TransferProblem = "sameAccount" | "noAccount" | "amount";

/** What stops a transfer from being saved, if anything. */
export function transferProblem(input: Pick<TransferInput, "from" | "to" | "amount">): TransferProblem | undefined {
  if (!input.from || !input.to) return "noAccount";
  if (input.from === input.to) return "sameAccount";
  if (!Number.isFinite(input.amount) || input.amount <= 0) return "amount";
  return undefined;
}
