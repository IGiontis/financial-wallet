import { doc, setDoc, updateDoc, collection, query, where, serverTimestamp, writeBatch } from "../firestoreApi";
import { db } from "../config";
import { writtenNow } from "../writtenNow";
import { commitLogged, syncedList } from "../syncList";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { billPaidRecords } from "../../features/bills/billPaid";
import { refuseFutureDates } from "../../shared/utils/dates";
import { cleanDocument } from "../../shared/utils/cleanText";
import type { Bill, CreateBillDTO, UpdateBillDTO, BillPayment, CreateBillPaymentDTO } from "../../shared/types/IndexTypes";
import { allStillThere, newDocId, forUpdate, readAll, commitDeleteGroups, stillThere } from "./writes";

/** The covered rows of a clearing that are still there. */
export const coveredStillThere = (ids: string[] | undefined) => allStillThere("billPayments", ids ?? []);

/** Read whole once per device, then only what changed — see `syncedList`. */
export const getBills = (userId: string) => syncedList<Bill>("bills", userId);

/** `id` comes from `newDocId` when the caller has already shown the bill under it. */
export const createBill = async (userId: string, data: CreateBillDTO, id: string = newDocId("bills")) => {
  // A new bill with the pause switched off has nothing to store; `null` is only
  // meaningful on an edit, where it means "take the pause away".
  const { pause, startsOn, ...rest } = data;
  await setDoc(doc(db, "bills", id), {
    ...cleanDocument({ ...rest, pause: pause ? cleanDocument({ ...pause }) : undefined, startsOn: startsOn || undefined, userId, isActive: rest.isActive ?? true }),
    createdAt: writtenNow(),
    updatedAt: serverTimestamp(),
  });
  return id;
};

export const updateBill = async (billId: string, data: UpdateBillDTO) => {
  // Undefined is a field the edit did not touch; `null` (a pause switched off, a note cleared) becomes a delete (`forUpdate`).
  // An empty `startsOn` is no month at all: taken off too.
  await updateDoc(doc(db, "bills", billId), {
    ...forUpdate({ ...data, startsOn: data.startsOn === "" ? null : data.startsOn }),
    updatedAt: serverTimestamp(),
  });
};

/**
 * Deletes a bill with its payments, which no screen could show or remove without it, and returns them. The expenses they wrote
 * STAY, with their `billId`: money that really left. The payments are read from the server: the batch must not name one another
 * device already deleted (the rules would refuse it whole), nor miss one not synced yet.
 */
export const deleteBill = async (userId: string, billId: string) => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  const payments = await readAll("billPayments (bill deletion)", query(collection(db, "billPayments"), where("userId", "==", userId), where("billId", "==", billId)));
  // Up to ~450 payments go with it in one batch.
  await commitDeleteGroups(userId, [...payments.docs.map((d) => [d.ref]), [doc(db, "bills", billId)]]);
  return { paymentIds: payments.docs.map((d) => d.id) };
};

/**
 * Read whole once per device, then only what changed (`syncedList`). Payments from before `updatedAt` came with that first
 * whole read; every write since stamps it, so an old one corrected later is found.
 */
export const getBillPayments = (userId: string) => syncedList<BillPayment>("billPayments", userId);

// Marks a bill paid for a period: writes the payment record AND a mirrored
// expense transaction atomically, so paid bills always show up in expenses.
export const markBillPaid = async (
  userId: string,
  bill: { id: string; name: string; amount: number; categoryId: string },
  periodKey: string,
  paidDate: Date,
  /** Actual amount paid — differs from `bill.amount` for variable bills. */
  paidAmount?: number,
  /** Which instalment of the period this settles. Omitted when there is only one. */
  installmentIndex?: number,
  /** From `newDocId`, when the caller has already shown both rows under them. */
  ids: { paymentId: string; transactionId: string } = { paymentId: newDocId("billPayments"), transactionId: newDocId("transactions") },
  /** The card or cash it was paid from; the expense goes on the main account when absent. */
  accountId?: string,
) => {
  // The day the money left: today or earlier. Paying ahead is a later period, not a later day.
  refuseFutureDates([paidDate]);
  const batch = writeBatch(db);
  const amount = paidAmount ?? bill.amount;

  const { payment, expense } = billPaidRecords(bill, { periodKey, installmentIndex, amount, paidDate, accountId }, ids.transactionId);
  batch.set(doc(db, "transactions", ids.transactionId), { ...cleanDocument({ ...expense, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  batch.set(doc(db, "billPayments", ids.paymentId), { ...cleanDocument({ ...payment, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });

  await batch.commit();
  return ids;
};

/**
 * A CLEARING bill («εκκαθαριστικός»): several unpaid periods settled by ONE figure. The whole amount is ONE payment on the latest
 * period, with one expense; every other period gets a row at 0 marked `coveredBy` it, listed in `covers`, so deleting it takes them.
 * `stopFrom` ("YYYY-MM"): a final bill, stopped from that month in the same batch, as a pause with no return (`Bill.pause`).
 * `together`: not a clearing but many periods paid at once (`[bill:prepay]`), each read at its share of the amount.
 */
export const markBillCleared = async (
  userId: string,
  bill: { id: string; name: string; categoryId: string },
  /** The period the clearing is filed under — the latest one it settles. */
  periodKey: string,
  /** The OTHER periods it settles, each with the id its 0-row is written under. */
  covered: { id: string; periodKey: string }[],
  paidDate: Date,
  amount: number,
  ids: { paymentId: string; transactionId: string },
  accountId?: string,
  stopFrom?: string,
  together?: true,
) => {
  refuseFutureDates([paidDate]);
  if (!(amount > 0)) throw new Error("markBillCleared: the amount must be above 0");
  const batch = writeBatch(db);

  batch.set(doc(db, "transactions", ids.transactionId), {
    ...cleanDocument({ userId, amount, type: "expense", categoryId: bill.categoryId, date: paidDate, description: bill.name, billId: bill.id, accountId }),
    createdAt: writtenNow(),
    updatedAt: serverTimestamp(),
  });

  const clearing: CreateBillPaymentDTO = { billId: bill.id, periodKey, amount, paidDate, transactionId: ids.transactionId, covers: covered.map((c) => c.id), together };
  batch.set(doc(db, "billPayments", ids.paymentId), { ...cleanDocument({ ...clearing, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });

  for (const c of covered) {
    const row: CreateBillPaymentDTO = { billId: bill.id, periodKey: c.periodKey, amount: 0, paidDate, coveredBy: ids.paymentId, together };
    batch.set(doc(db, "billPayments", c.id), { ...cleanDocument({ ...row, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  }

  if (stopFrom) batch.update(doc(db, "bills", bill.id), { pause: { from: stopFrom }, updatedAt: serverTimestamp() });

  await batch.commit();
  return ids;
};

// Undoes a payment: removes both the payment record and its expense transaction.
/**
 * Corrects an existing payment: the amount, the date, or both. The mirrored expense is edited in the same batch, not
 * replaced: a new transaction would double the month's spending.
 */
export const updateBillPayment = async (payment: { id: string; transactionId?: string }, changes: { amount?: number; paidDate?: Date }) => {
  refuseFutureDates([changes.paidDate]);
  const batch = writeBatch(db);
  const fields = cleanDocument(changes);

  batch.update(doc(db, "billPayments", payment.id), { ...fields, updatedAt: serverTimestamp() });

  // An update of a missing document fails the batch as a delete does.
  if (payment.transactionId && (await stillThere("transactions", payment.transactionId))) {
    batch.update(doc(db, "transactions", payment.transactionId), {
      // The transaction calls the same day `date`; the payment calls it `paidDate`.
      ...cleanDocument({ amount: changes.amount, date: changes.paidDate }),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
};

/**
 * Marks periods paid that were paid outside the app: payments only, no transaction, since the money had already left the
 * account the balance is read from. One batch, and only online (`offlinePolicy`): the list was judged against the screen.
 * Ids come from the caller, who has already shown the rows under them.
 */
export const markBillPeriodsSettled = async (
  userId: string,
  payments: { id: string; billId: string; periodKey: string; installmentIndex?: number; amount: number; paidDate: Date }[],
) => {
  requireConnection("bulk");
  // Overdue periods, each dated the day it fell due — all in the past.
  refuseFutureDates(payments.map((p) => p.paidDate));
  const batch = writeBatch(db);
  for (const { id, ...payment } of payments) {
    const record: CreateBillPaymentDTO = payment;
    batch.set(doc(db, "billPayments", id), { ...cleanDocument({ ...record, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  }
  await batch.commit();
};

/** `covers` as the payment on screen has it: undefined when it settled no other period. */
export const unmarkBillPaid = async (userId: string, payment: { id: string; transactionId?: string; covers: string[] | undefined }) => {
  requireConnection("delete");
  // The expense may be gone already: naming it, the rules refuse the delete and the whole batch with it.
  const expenseId = payment.transactionId && (await stillThere("transactions", payment.transactionId)) ? payment.transactionId : undefined;
  // A clearing takes the periods it settled with it, checked row by row, since another device may have deleted one
  // (`markBillCleared`).
  const covered = await coveredStillThere(payment.covers);
  await commitLogged(userId, (batch) => {
    if (expenseId) batch.delete(doc(db, "transactions", expenseId));
    batch.delete(doc(db, "billPayments", payment.id));
    for (const id of covered) batch.delete(doc(db, "billPayments", id));
  });
};
