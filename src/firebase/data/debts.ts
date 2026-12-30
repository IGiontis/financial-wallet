import { doc, collection, query, where, serverTimestamp, deleteField } from "../firestoreApi";
import { db } from "../config";
import { writtenNow } from "../writtenNow";
import { commitLogged, syncedList } from "../syncList";
import { withItsDays } from "../storedDays";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { debtEdit } from "../../features/debts/debtsUtils";
import { refuseFutureDates } from "../../shared/utils/dates";
import { cleanText, cleanTextFields, cleanDocument } from "../../shared/utils/cleanText";
import type { Debt, DebtPayment, CreateDebtDTO, UpdateDebtDTO, CreateDebtPaymentDTO } from "../../shared/types/IndexTypes";
import { readIfThere, readAll, newDocId, forUpdate, commitDeleteGroups, type WriteOp, DELETE_CHUNK, putOps, stillThere } from "./writes";
import { type DebtCash, commitWithDebtCash, onlyWith, commitDebtCash, putDebtCash } from "./debtCash";

// Their own collection rather than transactions with a flag: borrowed money is not income, and everything that reads
// transactions would otherwise have to exclude it.

/** Read whole once per device, then only what changed — see `syncedList`. */
export const getDebts = (userId: string) => syncedList<Debt>("debts", userId);

/** As `getDebts`. Repayments written before they carried `updatedAt` came with the first whole read. */
export const getDebtPayments = (userId: string) => syncedList<DebtPayment>("debtPayments", userId);

/**
 * These debts and their repayments, read from the server by id: for a goal's loans this device's list does not hold yet. Per
 * debt one read plus one query (`userId` + `debtId`, automatic indexes). A debt that is not there is not returned.
 */
export const getDebtsByIds = async (userId: string, debtIds: string[]): Promise<{ debts: Debt[]; payments: DebtPayment[] }> => {
  const found = await Promise.all(
    debtIds.map(async (id) => {
      const snap = await readIfThere("debts", id);
      if (!snap) return { debt: undefined, payments: [] as DebtPayment[] };
      const payments = await readAll("debtPayments", query(collection(db, "debtPayments"), where("userId", "==", userId), where("debtId", "==", id)));
      return { debt: withItsDays("debts", { ...(snap.data() as Omit<Debt, "id">), id }), payments: payments.docs.map((d) => withItsDays("debtPayments", { ...(d.data() as Omit<DebtPayment, "id">), id: d.id })) };
    }),
  );
  return { debts: found.flatMap((f) => (f.debt ? [f.debt] : [])), payments: found.flatMap((f) => f.payments) };
};

/** `id` comes from `newDocId` when the caller has already shown the debt under it. `cash`: see `commitWithDebtCash`. */
export const createDebt = async (userId: string, data: CreateDebtDTO, id: string = newDocId("debts"), cash?: DebtCash) => {
  // The day the debt began: today or earlier. Its due date is a plan and may be later.
  refuseFutureDates([data.date]);
  await commitWithDebtCash(
    (batch) =>
      void batch.set(doc(db, "debts", id), {
        ...cleanDocument({ ...data, userId }),
        createdAt: writtenNow(),
        updatedAt: serverTimestamp(),
      }),
    cash,
  );
  return id;
};

export const updateDebt = async (debtId: string, data: UpdateDebtDTO, cash?: DebtCash) => {
  // A forgiveness is dated the day it was given: today or earlier.
  refuseFutureDates([data.forgiven?.date]);
  // `forgiven: null` takes a forgiveness back — see `forUpdate`.
  await commitWithDebtCash((batch) => void batch.update(doc(db, "debts", debtId), { ...forUpdate(data), updatedAt: serverTimestamp() }), cash);
};

/** Saves the loan form over an existing loan. Unlike `updateDebt`, fields the form leaves empty are removed (`debtEdit`). */
export const editDebt = async (debtId: string, next: CreateDebtDTO, storedDate?: Date, cash?: DebtCash) => {
  // The day it began: today or earlier — or the day it already had, kept.
  refuseFutureDates([next.date], { stored: storedDate });
  const { set, clear } = debtEdit(next);
  await commitWithDebtCash(
    (batch) =>
      void batch.update(doc(db, "debts", debtId), {
        ...cleanTextFields(set),
        ...Object.fromEntries(clear.map((field) => [field, deleteField()])),
        updatedAt: serverTimestamp(),
      }),
    cash,
  );
};

/** The records of a debt in `name`, as the server holds them: those made on another device too. */
export const ofDebt = (userId: string, name: string, debtId: string) => readAll(name, query(collection(db, name), where("userId", "==", userId), where("debtId", "==", debtId)));

/** What `deleteDebt` took, for the lists on the device. */
export interface DebtDeleted {
  transactionIds: string[];
  contributionId?: string;
}

/**
 * Deletes a debt with its repayments and all the money they moved on the cards, read from the server, so only documents that are
 * there are named: all or none (a debt too big for one batch goes a repayment at a time, itself last). Money kept on purpose
 * (`debtKept`) stays. `covered`: the deposit and the expense of a debt that paid part of a goal, which without it would count
 * money nobody paid.
 */
export const deleteDebt = async (userId: string, debtId: string, covered: { contributionId?: string; expenseId?: string } = {}): Promise<DebtDeleted> => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  const [debt, payments, cash, contribution, expense] = await Promise.all([
    readIfThere("debts", debtId),
    ofDebt(userId, "debtPayments", debtId),
    ofDebt(userId, "transactions", debtId),
    covered.contributionId ? readIfThere("investmentContributions", covered.contributionId) : undefined,
    covered.expenseId ? readIfThere("transactions", covered.expenseId) : undefined,
  ]);
  const money = cash.docs.filter((d) => !d.data().debtKept);
  const moneyOf = (paymentId?: string) => money.filter((d) => d.data().debtPaymentId === paymentId).map((d) => d.ref);
  const known = new Set(payments.docs.map((d) => d.id));
  // Money of a repayment that is gone already goes with the debt itself.
  const rest = money.filter((d) => !known.has(d.data().debtPaymentId as string)).map((d) => d.ref);
  if (contribution) rest.push(doc(db, "investmentContributions", covered.contributionId!));
  if (expense) rest.push(doc(db, "transactions", covered.expenseId!));
  if (debt) rest.push(doc(db, "debts", debtId));
  await commitDeleteGroups(userId, [...payments.docs.map((d) => [d.ref, ...moneyOf(d.id)]), rest]);
  return { transactionIds: [...money.map((d) => d.id), ...(expense ? [covered.expenseId!] : [])], contributionId: contribution && covered.contributionId };
};

/** What `deleteClosedDebts` did — every count from the documents the server had. */
export interface ClosedDebtsDeleted {
  /** The debts deleted. */
  debtIds: string[];
  /** Their repayment records (`debtPayments`), deleted with them. */
  paymentIds: string[];
  /** Their money in Συναλλαγές (`debt_…`, `debtpay_…`, `debtint_…`), kept and marked `debtKept`. */
  keptTransactionIds: string[];
  /** Goal deposits a friend paid (`coveredBy`), kept and unlinked from the debt (`debtId` taken off). */
  unlinkedContributionIds: string[];
  /** Asked for but no longer on the server: nothing named. */
  skipped: string[];
}

/**
 * «Αρχείο» → delete: the closed debts and their repayments go; the money they moved stays in Συναλλαγές, so no balance or month
 * moves. `debtKept: true` unlocks it (`recordLock`) and keeps the debt sync away (`debtCashDrift`); a friend's goal deposit stays,
 * unlinked. Read from the server first (about four reads a debt), so only documents that are there are named. Each debt's writes
 * share a batch; one too big sends its own, the debt itself last.
 */
export const deleteClosedDebts = async (userId: string, debtIds: string[]): Promise<ClosedDebtsDeleted> => {
  // Not queued: see `offlinePolicy`, as `deleteDebt`.
  requireConnection("delete");
  const found = await Promise.all(
    [...new Set(debtIds)].map(async (debtId) => {
      if (!(await readIfThere("debts", debtId))) return { debtId, there: false as const };
      const [payments, cash, deposits] = await Promise.all([ofDebt(userId, "debtPayments", debtId), ofDebt(userId, "transactions", debtId), ofDebt(userId, "investmentContributions", debtId)]);
      return { debtId, there: true as const, payments, cash, deposits };
    }),
  );

  const done: ClosedDebtsDeleted = { debtIds: [], paymentIds: [], keptTransactionIds: [], unlinkedContributionIds: [], skipped: [] };
  const groups: WriteOp[][] = [];
  for (const item of found) {
    if (!item.there) {
      done.skipped.push(item.debtId);
      continue;
    }
    const group: WriteOp[] = [];
    for (const d of item.cash.docs) {
      group.push({ ref: d.ref, data: { debtKept: true, updatedAt: serverTimestamp() } });
      done.keptTransactionIds.push(d.id);
    }
    for (const d of item.deposits.docs) {
      group.push({ ref: d.ref, data: { debtId: deleteField(), updatedAt: serverTimestamp() } });
      done.unlinkedContributionIds.push(d.id);
    }
    for (const d of item.payments.docs) {
      group.push({ ref: d.ref });
      done.paymentIds.push(d.id);
    }
    // Last: a debt too big for one batch is gone only once everything of it is.
    group.push({ ref: doc(db, "debts", item.debtId) });
    done.debtIds.push(item.debtId);
    groups.push(group);
  }

  let pending: WriteOp[] = [];
  for (const group of groups) {
    if (pending.length > 0 && pending.length + group.length > DELETE_CHUNK) {
      await commitLogged(userId, putOps(pending));
      pending = [];
    }
    if (group.length > DELETE_CHUNK) {
      // Rare (hundreds of repayments): its own batches, the debt in the last.
      for (let i = 0; i < group.length; i += DELETE_CHUNK) await commitLogged(userId, putOps(group.slice(i, i + DELETE_CHUNK)));
      continue;
    }
    pending.push(...group);
  }
  if (pending.length > 0) await commitLogged(userId, putOps(pending));
  return done;
};

/** `id` comes from `newDocId` when the caller has already shown the repayment under it. */
export const createDebtPayment = async (userId: string, data: CreateDebtPaymentDTO, id: string = newDocId("debtPayments"), cash?: DebtCash) => {
  refuseFutureDates([data.date]);
  await commitWithDebtCash((batch) => {
    batch.set(doc(db, "debtPayments", id), {
      ...cleanDocument({ ...data, userId }),
      createdAt: writtenNow(),
      updatedAt: serverTimestamp(),
    });
    onlyWith(batch, "debts", data.debtId);
  }, cash);
  return id;
};

/** Correcting a repayment typed wrong: the amount, the day, or both. */
/** `accountId: null` takes the card off — a repayment that moved no money. An empty note is taken off too. */
export const updateDebtPayment = async (paymentId: string, data: { amount: number; date: Date; accountId?: string | null; notes?: string | null }, storedDate?: Date, cash?: DebtCash) => {
  // Today or earlier — or the day it already had, kept.
  refuseFutureDates([data.date], { stored: storedDate });
  const account = data.accountId === null ? { accountId: deleteField() } : data.accountId !== undefined ? { accountId: data.accountId } : {};
  const note = data.notes ? cleanText(data.notes) : data.notes;
  const notes = note === undefined ? {} : note ? { notes: note } : { notes: deleteField() };
  await commitWithDebtCash((batch) => void batch.update(doc(db, "debtPayments", paymentId), { amount: data.amount, date: data.date, ...account, ...notes, updatedAt: serverTimestamp() }), cash, paymentId);
};

/** `cash`: the money that goes with it, and the later interest worked out again, in the same batch. */
export const deleteDebtPayment = async (userId: string, paymentId: string, cash?: DebtCash) => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  await commitDebtCash(
    userId,
    (batch) => {
      batch.delete(doc(db, "debtPayments", paymentId));
      if (cash) putDebtCash(batch, userId, cash.records);
    },
    cash?.gone ?? [],
    cash?.records.map((r) => r.id),
  );
};

/**
 * Saves the loan form over a debt that paid part of a goal: the debt, the goal's deposit and the expense in one batch
 * (`coveredEdit`), so the three never disagree. The deposit and the expense are read first and left out unless they are
 * there: updating a missing document fails the whole batch. Returns which of the two were written.
 */
export const editCoveredDebt = async (
  debtId: string,
  next: CreateDebtDTO,
  covered: {
    contribution?: { id: string; set: { amount?: number; date?: Date; coveredBy?: string; notes?: string } };
    expense?: { id: string; set: { amount?: number; date?: Date; notes?: string } };
    coveredExpenseId?: string;
  },
  storedDate?: Date,
  cash?: DebtCash,
) => {
  refuseFutureDates([next.date], { stored: storedDate });
  const { set, clear } = debtEdit(next);
  const [contribution, expense] = await Promise.all([
    covered.contribution ? stillThere("investmentContributions", covered.contribution.id) : false,
    covered.expense || covered.coveredExpenseId ? stillThere("transactions", covered.expense?.id ?? covered.coveredExpenseId!) : false,
  ]);
  await commitWithDebtCash((batch) => {
    batch.update(doc(db, "debts", debtId), {
      ...cleanTextFields(set),
      ...Object.fromEntries(clear.map((field) => [field, deleteField()])),
      ...(expense && covered.coveredExpenseId ? { coveredExpenseId: covered.coveredExpenseId } : {}),
      updatedAt: serverTimestamp(),
    });
    if (contribution && covered.contribution) batch.update(doc(db, "investmentContributions", covered.contribution.id), { ...cleanDocument(covered.contribution.set), updatedAt: serverTimestamp() });
    if (expense && covered.expense) batch.update(doc(db, "transactions", covered.expense.id), { ...cleanDocument(covered.expense.set), updatedAt: serverTimestamp() });
  }, cash);
  return { contribution: contribution && !!covered.contribution, expense: expense && !!covered.expense };
};
