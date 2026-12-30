import { collection, deleteField, doc, getDocsFromServer, query, serverTimestamp, writeBatch, where } from "./firestoreApi";
import { db } from "./config";
import { writtenNow } from "./writtenNow";
import { commitLogged, syncedList } from "./syncList";
import { stillThere } from "./firestore";
import { meterRead } from "../lib/readMeter";
import { requireConnection } from "../shared/utils/offlinePolicy";
import { cleanTextFields, cleanDocument } from "../shared/utils/cleanText";
import { refuseFutureDates } from "../shared/utils/dates";
import { BUSINESS_CATEGORY_ID } from "../shared/utils/categories";
import { closingLineIds } from "../features/business/businessSummary";
import { LINES_MAX } from "../features/business/businessKeys";
import type { BusinessEntry, BusinessEntryInput, BusinessExpense, BusinessIncome, CreateTransactionDTO } from "../shared/types/IndexTypes";

// `businessEntries` is read whole once per device, then only what changed (`syncedList`), once the page is opened. A closing and its
// personal record (each naming the other) are written, changed and deleted in ONE batch, under `BUSINESS_CATEGORY_ID`. Production
// rules refuse to update or delete a missing document, with the whole batch, so existence is read first (`stillThere`).

/** The most incomes and expenses one closing keeps — the rules' limit. */
const CLOSING_LINES_MAX = LINES_MAX;
/** Firestore allows 500 writes in a batch; the app stops at 450. */
const CHUNK = 450;

/** The incomes as stored: a line and an amount, nothing else. */
const storedIncomes = (incomes: readonly BusinessIncome[]) => incomes.map((line) => ({ lineId: line.lineId, amount: line.amount }));
/** The expenses as stored: a line or a one-off's name, the amount, a note if any; no undefined. */
const storedExpenses = (expenses: readonly BusinessExpense[]) =>
  expenses.map((line) => cleanDocument({ lineId: line.lineId || undefined, name: line.lineId ? undefined : line.name?.trim() || undefined, amount: line.amount, note: line.note?.trim() || undefined }));

/** Every closing of the user. Read whole once per device, then only what changed — see `syncedList`. */
export const getBusinessEntries = (userId: string) => syncedList<BusinessEntry>("businessEntries", userId);

export interface ClosingWrite {
  entryId: string;
  closing: BusinessEntryInput;
  /** The day's profit or loss as a personal record; `null` when it came to 0. */
  personal: { id: string; data: CreateTransactionDTO } | null;
  /** A correction: the closing exists, and this was its personal record; `storedDate` its day as stored. */
  editing?: { previousTransactionId?: string; storedDate?: Date };
}

/** What every personal record of a closing carries, whatever the form handed over. */
const recordFields = (data: CreateTransactionDTO, entryId: string, businessId: string) => cleanDocument({ ...data, categoryId: BUSINESS_CATEGORY_ID, businessEntryId: entryId, businessId });

/**
 * Saves a closing, new or corrected, with its personal record in ONE batch. Corrected, the record is read first: there, it
 * is updated in place (its type flips when a profit became a loss); removed elsewhere, it is written again under its id and
 * its deletion taken out of the sync's log; no longer wanted (the day came to 0), it is deleted, only if it is there.
 */
export async function saveClosing(userId: string, w: ClosingWrite) {
  if (w.closing.incomes.length > CLOSING_LINES_MAX || w.closing.expenses.length > CLOSING_LINES_MAX) throw new Error("A closing keeps at most 30 incomes and 30 expenses");
  // A closed day is never after today. A correction may keep its day.
  refuseFutureDates([w.closing.date, w.personal?.data.date], { stored: w.editing?.storedDate });
  const previous = w.editing?.previousTransactionId;
  const there = previous ? await stillThere("transactions", previous) : false;
  const stamp = () => ({ createdAt: writtenNow(), updatedAt: serverTimestamp() });

  const fields = {
    businessId: w.closing.businessId,
    date: w.closing.date,
    incomes: storedIncomes(w.closing.incomes),
    expenses: storedExpenses(w.closing.expenses),
    lineIds: closingLineIds(w.closing),
  };
  const entryRef = doc(db, "businessEntries", w.entryId);
  const { personal } = w;
  const kept = !!personal && !!w.editing && there && previous === personal.id;
  const recreated = !!personal && !!w.editing && !there && previous === personal.id;
  const removed = previous && there && previous !== personal?.id ? previous : undefined;

  const write = (batch: ReturnType<typeof writeBatch>) => {
    if (w.editing) {
      batch.update(entryRef, {
        ...fields,
        notes: w.closing.notes?.trim() ? cleanTextFields({ notes: w.closing.notes }).notes : deleteField(),
        accountId: w.closing.accountId ? w.closing.accountId : deleteField(),
        linkedTransactionId: personal ? personal.id : deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(entryRef, { ...cleanDocument({ ...fields, notes: w.closing.notes?.trim() || undefined, accountId: w.closing.accountId, linkedTransactionId: personal?.id, userId }), ...stamp() });
    }
    if (personal) {
      const data = recordFields(personal.data, w.entryId, w.closing.businessId);
      const txRef = doc(db, "transactions", personal.id);
      if (kept) batch.update(txRef, { ...data, notes: personal.data.notes ? data.notes : deleteField(), accountId: personal.data.accountId ? data.accountId : deleteField(), updatedAt: serverTimestamp() });
      else batch.set(txRef, { ...data, userId, ...stamp() });
    }
    if (removed) batch.delete(doc(db, "transactions", removed));
  };
  await commitLogged(userId, write, recreated ? { transactions: [personal.id] } : undefined);
  return { recreated, removedTransactionId: removed };
}

/**
 * Deletes a closing and, when still there, its personal record, in one batch (read first: deleting a missing document fails
 * the whole batch in production). Returns whether the record went too.
 */
export async function deleteClosing(userId: string, entryId: string, transactionId: string | undefined) {
  requireConnection("delete");
  const there = !!transactionId && (await stillThere("transactions", transactionId));
  await commitLogged(userId, (batch) => {
    batch.delete(doc(db, "businessEntries", entryId));
    if (there) batch.delete(doc(db, "transactions", transactionId!));
  });
  return { transactionId: there ? transactionId : undefined };
}

/**
 * Deletes a business's closings and their personal records, as the SERVER has them now, so a batch never names a document already
 * gone. Pairs are never split. The caller removes the business itself, on
 * the user document, LAST. Costs one read and one delete per document, and one log write per batch.
 */
export async function deleteBusinessRecords(userId: string, businessId: string) {
  requireConnection("delete");
  const [entries, records] = await Promise.all([
    getDocsFromServer(query(collection(db, "businessEntries"), where("userId", "==", userId), where("businessId", "==", businessId))),
    getDocsFromServer(query(collection(db, "transactions"), where("userId", "==", userId), where("businessId", "==", businessId))),
  ]);
  meterRead("businessEntries (business deletion)", entries.size, false);
  meterRead("transactions (business deletion)", records.size, false);

  // Each closing with its own record, then any record whose closing is gone already.
  const recordOf = new Map(records.docs.map((d) => [String(d.data().businessEntryId ?? ""), d]));
  const paired = new Set<string>();
  const groups: { col: "businessEntries" | "transactions"; id: string; ref: (typeof entries.docs)[number]["ref"] }[][] = [];
  for (const e of entries.docs) {
    const group: (typeof groups)[number] = [{ col: "businessEntries", id: e.id, ref: e.ref }];
    const tx = recordOf.get(e.id);
    if (tx) {
      group.push({ col: "transactions", id: tx.id, ref: tx.ref });
      paired.add(tx.id);
    }
    groups.push(group);
  }
  for (const tx of records.docs) if (!paired.has(tx.id)) groups.push([{ col: "transactions", id: tx.id, ref: tx.ref }]);

  const done = { businessEntries: [] as string[], transactions: [] as string[] };
  try {
    let pending: (typeof groups)[number] = [];
    const commit = async () => {
      if (pending.length === 0) return;
      await commitLogged(userId, (batch) => {
        for (const op of pending) batch.delete(op.ref);
      });
      for (const op of pending) done[op.col].push(op.id);
      pending = [];
    };
    for (const group of groups) {
      if (pending.length + group.length > CHUNK) await commit();
      pending.push(...group);
    }
    await commit();
  } catch (err) {
    // What did go is told to the caller with the error, so the screen drops those rows too.
    throw Object.assign(err instanceof Error ? err : new Error(String(err)), { deleted: done });
  }
  return done;
}

/** The records a failed `deleteBusinessRecords` had already deleted, if any. */
export const deletedBeforeFailure = (err: unknown): { businessEntries: string[]; transactions: string[] } | undefined =>
  err && typeof err === "object" && "deleted" in err ? (err as { deleted: { businessEntries: string[]; transactions: string[] } }).deleted : undefined;
