import { doc, setDoc, collection, query, where, getDocs, serverTimestamp, deleteField, FieldPath, writeBatch } from "../firestoreApi";
import { db } from "../config";
import { writtenNow } from "../writtenNow";
import { commitLogged, syncedList } from "../syncList";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { CHECK_INS_KEY, type CountedChange } from "../../features/accounts/accountsUtils";
import { isMirrorOf, type GoalTie } from "../../features/budget/goalSpending";
import { refuseFutureDates } from "../../shared/utils/dates";
import { cleanDocument } from "../../shared/utils/cleanText";
import type { Transaction, CreateTransactionDTO, UpdateTransactionDTO, InvestmentGoal, InvestmentContribution, BillPayment } from "../../shared/types/IndexTypes";
import { transferIds, type TransferRecord } from "../../features/transactions/transfers";
import { newDocId, readIfThere, forUpdate, withoutUndefinedDeep, stillThere, readAll, allStillThere } from "./writes";
import { coveredStillThere } from "./bills";
import { correctedReadings, workspaceField } from "./users";

/** `id` comes from `newDocId` when the caller has already shown the row under it. */
export const createTransaction = async (userId: string, data: CreateTransactionDTO, id: string = newDocId("transactions")) => {
  // Something that happened: never dated after today (`refuseFutureDates`).
  refuseFutureDates([data.date]);
  await setDoc(doc(db, "transactions", id), {
    ...cleanDocument({ ...data, userId }),
    createdAt: writtenNow(),
    updatedAt: serverTimestamp(),
  });
  return id;
};

/**
 * Every transaction of the user: read whole once per device, then only what changed (`syncedList`). Every delete below says
 * so through `commitLogged`, or other devices would go on showing the record.
 */
export const getTransactions = (userId: string) => syncedList<Transaction>("transactions", userId);

/**
 * The payment behind an expense logged by paying a bill (`billId` set). One fact written twice: the Bills screen reads the
 * payment, the balance reads the expense, so changing one alone makes them disagree.
 */
export interface BillPaymentLink {
  userId: string;
  /** Known from the bills already on screen; looked up by `transactionId` when not. */
  paymentId?: string;
  /** A clearing's covered rows, from the same copy (`BillPayment.covers`). */
  covers?: string[];
}

/** A payment found on the server; `covers` is left out when the read failed (`stillThere`: unsure counts as there). */
type FoundPayment = { id: string; covers?: string[] };
const foundPayment = (d: { id: string; data: () => unknown }): FoundPayment => ({ id: d.id, covers: (d.data() as BillPayment).covers ?? [] });

const billPaymentsFor = async ({ userId, paymentId }: BillPaymentLink, transactionId: string): Promise<FoundPayment[]> => {
  // Another device may have deleted that payment since, and naming a missing document fails the whole batch in production: one
  // read to make sure.
  if (paymentId) {
    try {
      const payment = await readIfThere("billPayments", paymentId);
      return payment ? [foundPayment({ id: paymentId, data: () => payment.data() })] : [];
    } catch {
      return [{ id: paymentId }];
    }
  }
  const snap = await getDocs(query(collection(db, "billPayments"), where("userId", "==", userId), where("transactionId", "==", transactionId)));
  return snap.docs.map(foundPayment);
};

/**
 * The rows a clearing settled, for the payments deleted with its expense: from the device's copy when it has one, else off the
 * payments as just read. Only those still there (`coveredStillThere`).
 */
const coveredRowsFor = async (link: BillPaymentLink, payments: FoundPayment[]): Promise<string[]> => {
  if (link.covers) return coveredStillThere(link.covers);
  // Its rows not known, the delete would leave them «paid» with no money behind them: it stops here.
  if (payments.some((payment) => !payment.covers)) throw new Error("A bill payment could not be read.");
  return coveredStillThere(payments.flatMap((payment) => payment.covers ?? []));
};

export const updateTransaction = async (transactionId: string, data: UpdateTransactionDTO, billPayment?: BillPaymentLink, tie?: GoalTie, counted?: { userId: string; change: CountedChange }) => {
  // A new day must be today or earlier; a day left as it is is not sent (undefined).
  refuseFutureDates([data.date]);
  // `forUpdate`: undefined leaves a field as stored, `null` takes it off. Except the fuel details: the form always speaks for
  // them, so undefined takes them off too.
  const firestoreData = {
    ...forUpdate(data),
    metadata: data.metadata == null ? deleteField() : withoutUndefinedDeep(data.metadata),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  const readings = counted && (await correctedReadings(counted.userId, counted.change));
  if (counted && readings) batch.update(doc(db, "users", counted.userId), workspaceField(CHECK_INS_KEY, readings));

  // An old expense a goal paid: the two records name each other from now on, so the new words cannot part them.
  if (tie && (await stillThere("transactions", tie.withdrawalId))) {
    const { withdrawalId, ...fromGoal } = tie;
    batch.update(doc(db, "transactions", transactionId), { ...firestoreData, ...cleanDocument(fromGoal) });
    batch.update(doc(db, "transactions", withdrawalId), { paidExpenseId: transactionId, updatedAt: serverTimestamp() });
    await batch.commit();
    return readings;
  }

  // The mirror image of `updateBillPayment`: correcting a bill's expense corrects its payment in the same batch. Only the amount
  // and the day; its period is untouched.
  const paymentChanges = cleanDocument({ amount: data.amount, paidDate: data.date });
  const payments = billPayment && Object.keys(paymentChanges).length > 0 ? await billPaymentsFor(billPayment, transactionId) : [];
  batch.update(doc(db, "transactions", transactionId), firestoreData);
  for (const { id } of payments) batch.update(doc(db, "billPayments", id), { ...paymentChanges, updatedAt: serverTimestamp() });
  await batch.commit();
  return readings;
};

/** The goal that paid an expense. */
export interface PaidByGoal {
  goalId: string;
  /** The withdrawal of an old pair, tied only as it is read (`pairOldGoalSpends`): nothing stored names it. */
  withdrawalId?: string;
}

/**
 * What a goal still open paid of an expense: its withdrawals, each with its record, to go back in when the expense is
 * deleted; none for a goal closed or deleted. Read from the server, so only documents that are there are named. A record
 * whose contribution is not found stays: the goal would not get its money back by it.
 */
const withdrawalsFor = async (userId: string, expenseId: string, { goalId, withdrawalId }: PaidByGoal) => {
  const goal = await readIfThere("investmentGoals", goalId);
  if (!goal || (goal.data() as InvestmentGoal).ended) return { contributionIds: [], transactionIds: [] };
  const of = (name: string, field: string, value: string) => readAll(name, query(collection(db, name), where("userId", "==", userId), where(field, "==", value)));
  const [linked, mirrors, old] = await Promise.all([
    of("investmentContributions", "paidExpenseId", expenseId),
    of("transactions", "paidExpenseId", expenseId),
    withdrawalId ? readIfThere("transactions", withdrawalId) : undefined,
  ]);
  const records = [...mirrors.docs, ...(old && !mirrors.docs.some((d) => d.id === old.id) ? [old] : [])];
  const contributionIds = linked.docs.map((d) => d.id);
  const transactionIds: string[] = [];
  // An old pair's contribution names no expense: found among the goal's by its figures.
  const free = linked.docs.map((d) => ({ id: d.id, data: d.data() as InvestmentContribution }));
  const unnamed: typeof free = [];
  const claim = (from: typeof free, tx: Transaction) => {
    const at = from.findIndex((c) => isMirrorOf(tx, c.data));
    return at < 0 ? undefined : from.splice(at, 1)[0].id;
  };
  const loose = records.filter((d) => {
    if (claim(free, d.data() as Transaction) === undefined) return true;
    transactionIds.push(d.id);
    return false;
  });
  if (loose.length > 0) {
    const all = await of("investmentContributions", "goalId", goalId);
    unnamed.push(...all.docs.map((d) => ({ id: d.id, data: d.data() as InvestmentContribution })).filter((c) => !c.data.paidExpenseId));
  }
  for (const d of loose) {
    const id = claim(unnamed, d.data() as Transaction);
    if (id === undefined) continue;
    contributionIds.push(id);
    transactionIds.push(d.id);
  }
  return { contributionIds, transactionIds };
};

/**
 * Deletes a transaction with what goes with it: a bill's expense takes its payment (the bill is unpaid again), an expense a
 * goal paid takes the withdrawals that paid it (`withdrawalsFor`), which it returns.
 */
export const deleteTransaction = async (userId: string, transactionId: string, billPayment?: BillPaymentLink, paidBy?: PaidByGoal) => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  const back = paidBy ? await withdrawalsFor(userId, transactionId, paidBy) : { contributionIds: [], transactionIds: [] };
  const payments = billPayment ? await billPaymentsFor(billPayment, transactionId) : [];
  // A clearing's expense deleted from the ledger takes the months it settled
  // with it, or they would stay «paid» with no money behind them.
  const covered = billPayment ? await coveredRowsFor(billPayment, payments) : [];
  const gone = { transactions: [transactionId, ...back.transactionIds], billPayments: [...payments.map((p) => p.id), ...covered], investmentContributions: back.contributionIds };
  await commitLogged(userId, (batch) => {
    for (const [name, ids] of Object.entries(gone)) for (const id of ids) batch.delete(doc(db, name, id));
  });
  return back;
};

/**
 * Takes back one time an income came: its records that are still there are deleted and the word that settled it (`said`: the workspace
 * map it is in, and the time's key) goes with them, in one batch. The entry is named by itself, so nothing is read to write it and
 * whatever another device said of other times stays.
 */
export const undoArrival = async (userId: string, transactionIds: string[], said?: { map: string; time: string }) => {
  requireConnection("delete");
  const there = await allStillThere("transactions", transactionIds);
  await commitLogged(userId, (batch) => {
    for (const id of there) batch.delete(doc(db, "transactions", id));
    if (said) batch.update(doc(db, "users", userId), new FieldPath("workspace", said.map, said.time), deleteField(), new FieldPath("updatedAt"), serverTimestamp());
  });
};

// Money moved between two of your own accounts — see `features/transactions/transfers`.

/**
 * Writes both halves of a transfer in one batch; a corrected one writes the same two documents again under their fixed ids.
 * A day after today is refused (`refuseFutureDates`); a correction may keep the day it had (`storedDate`).
 */
export const saveTransfer = async (userId: string, records: TransferRecord[], createdAt?: Date, storedDate?: Date) => {
  refuseFutureDates(records.map((r) => r.date), { stored: storedDate });
  const batch = writeBatch(db);
  for (const { id, ...record } of records) {
    batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...record, userId }), createdAt: createdAt ?? serverTimestamp(), updatedAt: serverTimestamp() });
  }
  await batch.commit();
};

/** Deletes both halves. */
export const deleteTransfer = async (userId: string, transferId: string) => {
  // Not queued: see `offlinePolicy`.
  requireConnection("delete");
  const ids = transferIds(transferId);
  await commitLogged(userId, (batch) => {
    batch.delete(doc(db, "transactions", ids.out));
    batch.delete(doc(db, "transactions", ids.in));
  });
};
