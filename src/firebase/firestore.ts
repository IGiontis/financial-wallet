import { doc, setDoc, getDoc, updateDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp, deleteField, FieldPath, writeBatch, getDocsFromServer, getDocFromServer, type Query } from "./firestoreApi";
import { db } from "./config";
import { commitLogged, noteReset, shareUserRead, syncedList } from "./syncList";
import { withItsDays } from "./storedDays";
import { OWNED_COLLECTIONS, USERS_COLLECTION } from "./ownedCollections";
import { beginAccountDeletion } from "./deletionGate";
import { queuedWritesLanded } from "./queuedWrites";
import { DEFAULT_CATEGORIES_KEY, readDefaultCategories, type KeptCategories } from "./seedCategories";
import { meterRead } from "../lib/readMeter";
import { localDeletePrefix, localGet } from "../lib/localStore";
import { requireConnection } from "../shared/utils/offlinePolicy";
import { CHECK_INS_KEY, withCounted, type BalanceCheckIn, type CountedChange } from "../features/accounts/accountsUtils";
import { debtEdit } from "../features/debts/debtsUtils";
import { billPaidRecords } from "../features/bills/billPaid";
import { isLimit, LINES_KEY } from "../features/plannerPage/limits";
import { coveredExpenses } from "../features/budget/coveredLink";
import type { GoalRefund } from "../features/budget/goalRefund";
import { isMirrorOf, mirrorOf, withLessFromGoal, type GoalTie } from "../features/budget/goalSpending";
import type { GoalEndRecords, GoalMoneyRecords } from "../features/budget/goalEnd";
import type { PlacedGoals, PlacingRecords } from "../features/budget/goalPlacing";
import { refuseFutureDates } from "../shared/utils/dates";
import { cleanText, cleanTextFields, cleanDocument, isPlainObject } from "../shared/utils/cleanText";

import type {
  Debt,
  DebtPayment,
  CreateDebtDTO,
  UpdateDebtDTO,
  CreateDebtPaymentDTO,
  User,
  CreateUserDTO,
  UpdateUserDTO,
  Transaction,
  CreateTransactionDTO,
  UpdateTransactionDTO,
  Category,
  TransactionType,
  CreateCategoryDTO,
  UpdateCategoryDTO,
  GoalEnd,
  InvestmentGoal,
  CreateInvestmentGoalDTO,
  UpdateInvestmentGoalDTO,
  InvestmentContribution,
  CreateInvestmentContributionDTO,
  Bill,
  CreateBillDTO,
  UpdateBillDTO,
  BillPayment,
  CreateBillPaymentDTO,
} from "../shared/types/IndexTypes";
import type { DebtCashRecord } from "../features/debts/debtCash";
import { transferIds, type TransferRecord } from "../features/transactions/transfers";

// Firestore rejects undefined values: strip them before every write. User text is cleaned on the way (`cleanTextFields`).

/** Every `undefined` taken out at any depth: Firestore refuses one anywhere in a document. Dates, Timestamps and sentinels stay. */
export function withoutUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) return value.filter((item) => item !== undefined).map((item) => withoutUndefinedDeep(item)) as T;
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, withoutUndefinedDeep(v)])) as T;
}

/**
 * The fields of an UPDATE as written (docs/DATA_FLOW.md «Clearing a field»):
 *   • `undefined` — the form did not touch it: the stored value stays;
 *   • `null` — the user cleared it: `deleteField()`.
 * The cache patch applies the same rule (`mergeFields` in `lib/listCache.ts`), so screen and server agree.
 */
export const forUpdate = (obj: object): Record<string, unknown> =>
  cleanTextFields(Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === null ? deleteField() : withoutUndefinedDeep(v)])));

type Write = (batch: ReturnType<typeof writeBatch>) => void;

/** A query read from the server, counted by name while developing — see `readMeter`. */
const readAll = async (label: string, q: Query) => {
  const snap = await getDocs(q);
  meterRead(label, snap.size, !!snap.metadata?.fromCache);
  return snap;
};

/**
 * A fresh document id, made on this device with no round trip. Unlike with `addDoc`, the row put on screen at Save already
 * carries the id it will keep, so the cache is corrected in place instead of re-reading the collection.
 */
export const newDocId = (collectionName: string) => doc(collection(db, collectionName)).id;

/** Firestore allows 500 writes per batch; stay clear of it. */
const DELETE_CHUNK = 450;

/** A delete, or an update of the fields given. */
type WriteOp = { ref: ReturnType<typeof doc>; data?: Record<string, unknown> };

const putOps = (ops: WriteOp[]) => (batch: ReturnType<typeof writeBatch>) => {
  for (const op of ops) {
    if (op.data) batch.update(op.ref, op.data);
    else batch.delete(op.ref);
  }
};

/**
 * Writes in batches, in the order given; up to the chunk size it is one atomic batch. Beyond it, callers put the document
 * that makes the rest visible (the goal, say) last, so a failure part-way leaves it on screen to be deleted again. No device
 * is told of what goes (`commitLogged`): for deleting an account, and a bulk clear, which has its own word (`noteReset`).
 */
const commitUnlogged = async (ops: WriteOp[]) => {
  for (let i = 0; i < ops.length; i += DELETE_CHUNK) {
    const batch = writeBatch(db);
    putOps(ops.slice(i, i + DELETE_CHUNK))(batch);
    await batch.commit();
  }
};

// ─── USERS ────────────────────────────────────────────────────────────────────

export const createUser = async (uid: string, data: CreateUserDTO) => {
  const currency = data.currency ?? "EUR";
  await setDoc(doc(db, "users", uid), {
    ...cleanDocument({ ...data }),
    id: uid,
    currency, // display currency — can be changed later
    baseCurrency: currency, // base currency — set once, never changes
    locale: data.locale ?? "en",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
};

/** `fromServer`: the account's own copy as it is now, with this device's queued writes on it, or an error: never the device's cache. */
export const getUser = async (uid: string, fromServer = false) => {
  const read = (fromServer ? getDocFromServer : getDoc)(doc(db, "users", uid));
  shareUserRead(uid, read);
  const snap = await read;
  meterRead("users", 1, !!snap.metadata?.fromCache);
  return snap.exists() ? (snap.data() as User) : null;
};

export const updateUser = async (uid: string, data: UpdateUserDTO) => {
  // `null` clears a field (a city taken off the profile), undefined leaves it — see `forUpdate`.
  await updateDoc(doc(db, "users", uid), {
    ...forUpdate(data),
    updatedAt: serverTimestamp(),
  });
};

/**
 * One key of the workspace, by a dotted path: Firestore merges it in place. Sending the whole `workspace` object would erase
 * whatever another screen had changed in between.
 */
export const saveWorkspaceValue = async (uid: string, key: string, value: unknown) => {
  await updateDoc(doc(db, "users", uid), workspaceField(key, value));
};

// The whole value replaces the stored one, so a field the screen took off an entry goes from the server too. A nested
// `undefined` is how a screen says «none», and Firestore would refuse the whole write for it: left out instead.
const workspaceField = (key: string, value: unknown) => ({ [`workspace.${key}`]: cleanTextFields(withoutUndefinedDeep(value)) ?? deleteField(), updatedAt: serverTimestamp() });

/**
 * The bank readings that had counted a record being corrected, corrected with it, for the batch that corrects the record: apart, a
 * save that is refused or a closed app would leave one without the other. Worked out on the account's own copy (one read), so a
 * reading another device took since is not lost. Undefined when none had counted it.
 */
const correctedReadings = async (userId: string, counted: CountedChange | undefined): Promise<BalanceCheckIn[] | undefined> => {
  const stored = counted && (await getUser(userId))?.workspace?.[CHECK_INS_KEY];
  if (!counted || !Array.isArray(stored)) return undefined;
  const corrected = withCounted(counted, stored);
  return corrected === stored ? undefined : corrected;
};

// ─── TRANSACTIONS ─────────────────────────────────────────────────────────────

/** `id` comes from `newDocId` when the caller has already shown the row under it. */
export const createTransaction = async (userId: string, data: CreateTransactionDTO, id: string = newDocId("transactions")) => {
  // Something that happened: never dated after today (`refuseFutureDates`).
  refuseFutureDates([data.date]);
  await setDoc(doc(db, "transactions", id), {
    ...cleanDocument({ ...data, userId }),
    createdAt: serverTimestamp(),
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

/** Of these ids, the ones still there — never a delete of a missing one (it fails the batch). One read each. */
const allStillThere = async (name: string, ids: string[]): Promise<string[]> => {
  const present = await Promise.all(ids.map((id) => stillThere(name, id)));
  return ids.filter((_, i) => present[i]);
};

/** The covered rows of a clearing that are still there. */
const coveredStillThere = (ids: string[] | undefined) => allStillThere("billPayments", ids ?? []);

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

// ─── CATEGORIES ───────────────────────────────────────────────────────────────

// This fixes the duplicate categories issue by deduplicating by name+type
// instead of just id (which fails when seed runs twice creating same name but different id)

/** How long the shared default categories are kept on the device before being read again. */
const DEFAULT_CATEGORIES_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** The seeded categories every user shares, read (thirty-odd documents) once a week per device: they change only with the seed. */
const getDefaultCategories = async (): Promise<Category[]> => {
  const kept = await localGet<KeptCategories>(DEFAULT_CATEGORIES_KEY);
  if (kept && Array.isArray(kept.rows) && kept.rows.length > 0 && Date.now() - kept.at < DEFAULT_CATEGORIES_KEEP_MS) return kept.rows;
  return readDefaultCategories();
};

/**
 * The shared defaults and the user's own categories (`syncedList`). The own ones have `userId` set and the defaults carry
 * none, so the two never overlap.
 */
export const getCategories = async (userId: string) => {
  const [userCats, defaultCats] = await Promise.all([syncedList<Category>("categories", userId), getDefaultCategories()]);

  // Merge — user categories take priority over defaults with the same name+type
  const all = [...defaultCats, ...userCats];

  // Deduplicate by name+type (prevents duplicates if seed ran multiple times)
  return Array.from(new Map(all.map((c) => [`${c.type}-${c.name}`, c])).values());
};

/**
 * Creates one category per type in a single batch, so a pair cannot half-exist. A category that is both income and expense
 * is two documents sharing a name, as in the seeded list: a form only offers the categories of the type it records.
 * `isDefault: false` and a real `userId` keep them out of everyone else's list; the seeded ones carry `userId: null`.
 */
export const createCategories = async (userId: string, data: Omit<CreateCategoryDTO, "type">, types: TransactionType[], ids: Partial<Record<TransactionType, string>> = {}): Promise<Record<string, string>> => {
  const batch = writeBatch(db);
  const created: Record<string, string> = {};

  for (const type of types) {
    // Under the id the screen already shows it with, when it has one (`newDocId`).
    const ref = ids[type] ? doc(db, "categories", ids[type]) : doc(collection(db, "categories"));
    batch.set(ref, {
      ...cleanDocument({ ...data, type, userId, isDefault: false }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    created[type] = ref.id;
  }

  await batch.commit();
  return created;
};

/** Renames or restyles every document in a "both" pair at once. */
export const updateCategories = async (categoryIds: string[], data: UpdateCategoryDTO) => {
  const batch = writeBatch(db);

  for (const id of categoryIds) {
    batch.update(doc(db, "categories", id), {
      ...forUpdate(data),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
};

/** Removes a whole pair, so "both" never half-disappears either. */
export const deleteCategories = async (userId: string, categoryIds: string[]) => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  await commitLogged(userId, (batch) => {
    for (const id of categoryIds) batch.delete(doc(db, "categories", id));
  });
};

// ─── INVESTMENT GOALS ─────────────────────────────────────────────────────────

export const createInvestmentGoal = async (userId: string, data: CreateInvestmentGoalDTO, isActive: boolean = true, id: string = newDocId("investmentGoals")) => {
  // Remove undefined fields — Firestore does not accept undefined
  const cleaned = cleanDocument({ ...data, userId, isActive, isCompleted: false });

  // Under an id chosen up front, so the goal already on screen is the one saved — see `newDocId`.
  await setDoc(doc(db, "investmentGoals", id), {
    ...cleaned,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
};

/** Read whole once per device, then only what changed — see `syncedList`. */
export const getInvestmentGoals = (userId: string) => syncedList<InvestmentGoal>("investmentGoals", userId);

export const updateInvestmentGoal = async (goalId: string, data: UpdateInvestmentGoalDTO) => {
  // `null` takes a field off (an icon, a note, the plan-from month, the parts); undefined leaves it.
  await updateDoc(doc(db, "investmentGoals", goalId), {
    ...forUpdate(data),
    updatedAt: serverTimestamp(),
  });
};

/**
 * A loan taken on to pay part of a goal, erased with the goal as if it never happened: the debt, the expense beside it
 * (`expenseId`: the one the debt names, or for a debt older than that link the one matched by its figures) and the debt's
 * cash records. Its deposit goes with the goal's other contributions.
 */
export interface CoveredErase {
  debtId: string;
  expenseId?: string;
}

/** A loan to erase that has repayments on the server: deleting them would move a card's balance, so nothing is written. */
export class CoveredRepaidError extends Error {
  readonly debtId: string;
  constructor(debtId: string) {
    super(`Debt ${debtId} has repayments; it cannot be taken back with its goal.`);
    this.debtId = debtId;
    this.name = "CoveredRepaidError";
  }
}

/**
 * What erasing these loans deletes, one group per loan, read from the server (four reads each) so only documents that are there are
 * named: production refuses a delete of a missing one, with its whole batch. A loan already gone is not named; one of another goal,
 * or with repayments, stops everything before any write.
 */
const coveredErasure = async (userId: string, goalId: string, erase: CoveredErase[]) => {
  const groups: ReturnType<typeof doc>[][] = [];
  const debtIds: string[] = [];
  const transactionIds: string[] = [];
  const read = async (name: string, id: string) => (await readIfThere(name, id))?.data() as Record<string, unknown> | undefined;
  const found = await Promise.all(
    erase.map(async ({ debtId, expenseId }) => {
      const [debt, payments, cash, expense] = await Promise.all([read("debts", debtId), ofDebt(userId, "debtPayments", debtId), ofDebt(userId, "transactions", debtId), expenseId ? read("transactions", expenseId) : undefined]);
      return { debtId, expenseId, debt, payments, cash, expense };
    }),
  );
  for (const { debtId, expenseId, debt, payments, cash, expense } of found) {
    if (debt && (debt.forGoalId !== goalId || debt.direction !== "owed_by_me")) throw new Error(`Debt ${debtId} is not a loan of goal ${goalId}.`);
    if (debt && payments.size > 0) throw new CoveredRepaidError(debtId);
    const group: ReturnType<typeof doc>[] = [];
    // Only the expense of what was bought: never a goal's mirror or a debt's own record.
    if (expenseId && expense && expense.type === "expense" && !expense.goalId && !expense.debtId) {
      group.push(doc(db, "transactions", expenseId));
      transactionIds.push(expenseId);
    }
    for (const d of cash.docs) {
      group.push(d.ref);
      transactionIds.push(d.id);
    }
    if (debt) {
      group.push(doc(db, "debts", debtId));
      debtIds.push(debtId);
    }
    if (group.length > 0) groups.push(group);
  }
  return { groups, debtIds, transactionIds };
};

/**
 * Deletes records that must go together: each group whole in one batch, joining the current one while it fits under the chunk
 * size. In the order given: the goal last, so a failure part-way leaves it on screen. `updates` and `added` go first, with the
 * first batch.
 */
const commitDeleteGroups = async (userId: string, groups: ReturnType<typeof doc>[][], updates: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[] = [], added: Write[] = []) => {
  let pending: ReturnType<typeof doc>[] = [];
  let changes: Write[] = [...updates.map(({ ref, data }): Write => (batch) => batch.update(ref, data)), ...added];
  const send = async () => {
    if (pending.length + changes.length === 0) return;
    await commitLogged(userId, (batch) => {
      changes.forEach((write) => write(batch));
      pending.forEach((ref) => batch.delete(ref));
    });
    changes = [];
    pending = [];
  };
  // More changes than a batch holds: the full ones go ahead, by themselves.
  while (changes.length > DELETE_CHUNK) {
    const ahead = changes.splice(0, DELETE_CHUNK);
    await commitLogged(userId, (batch) => ahead.forEach((write) => write(batch)));
  }
  for (const group of groups) {
    if (changes.length + pending.length + group.length > DELETE_CHUNK) await send();
    pending.push(...group);
  }
  await send();
};

/** The records of money given back (`refundRecords`): what is new, and what changes. */
const refundWrites = (userId: string, refund: GoalRefund): Write[] => [
  ...refund.rows.map(({ id, data }): Write => (batch) => batch.set(doc(db, "transactions", id), { createdAt: serverTimestamp(), ...cleanDocument({ ...data, userId }), updatedAt: serverTimestamp() })),
  ...refund.changes.map(({ id, data }): Write => (batch) => batch.update(doc(db, "transactions", id), { ...forUpdate(data), updatedAt: serverTimestamp() })),
  ...refund.contributionChanges.map(({ id, data }): Write => (batch) => batch.update(doc(db, "investmentContributions", id), { ...forUpdate(data), updatedAt: serverTimestamp() })),
];

/** An expense that is no longer any goal's. */
const NOT_FROM_GOAL = () => forUpdate({ fromGoalId: null, fromGoalName: null, fromGoalAmount: null, goalPartId: null });

/**
 * Deletes a goal with its contributions and the transaction each one mirrored: a mirror left behind would count as "in goals" for
 * good, with no screen to remove it. Only a contribution's mirror carries `goalId`. `refund`: what was given back of what it had
 * paid (`refundRecords`). Returns what went, so the caller can take the same rows out of its cache.
 */
export const deleteInvestmentGoal = async (userId: string, goalId: string, erase: CoveredErase[] = [], refund?: GoalRefund) => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  if (refund) refuseFutureDates(refund.rows.filter((r) => r.data.refundPart === "in").map((r) => r.data.date));
  const ofGoal = (name: string) => query(collection(db, name), where("userId", "==", userId), where("goalId", "==", goalId));
  const [contributions, mirrors, paid, loans] = await Promise.all([
    getDocs(ofGoal("investmentContributions")),
    getDocs(ofGoal("transactions")),
    getDocs(query(collection(db, "transactions"), where("userId", "==", userId), where("fromGoalId", "==", goalId))),
    coveredErasure(userId, goalId, erase),
  ]);

  // Deleted on another device since: the money it gave back would come in for nothing.
  const givenBack = new Set(refund?.changes.map((c) => c.id));
  const unseen = [...givenBack].filter((id) => !paid.docs.some((d) => d.id === id));
  if ((await Promise.all(unseen.map((id) => readIfThere("transactions", id)))).some((d) => !d)) throw new Error("An expense given back is not there any more.");

  // What was spent on the goal stays spent, as spending no goal paid. What was given back says so itself.
  const erased = new Set(loans.transactionIds);
  const loosened = paid.docs.filter((d) => !erased.has(d.id) && !givenBack.has(d.id));
  // A repayment it made says so itself: left there, the debt's next sync would write it on its money again.
  const named = [...new Set(loosened.map((d) => (d.data() as Transaction).debtPaymentId).filter((id) => id !== undefined))];
  const repayments = (await Promise.all(named.map((id) => readIfThere("debtPayments", id)))).filter((d) => d !== undefined);
  const unpaid = [...loosened, ...repayments].map((d) => ({ ref: d.ref, data: { ...NOT_FROM_GOAL(), updatedAt: serverTimestamp() } }));

  // Up to ~220 contributions go in one batch, all or nothing; each erased loan goes whole in
  // one batch (`commitDeleteGroups`).
  await commitDeleteGroups(userId, [...loans.groups, ...mirrors.docs.map((d) => [d.ref]), ...contributions.docs.map((d) => [d.ref]), [doc(db, "investmentGoals", goalId)]], unpaid, refund && refundWrites(userId, refund));

  return { contributionIds: contributions.docs.map((d) => d.id), transactionIds: [...mirrors.docs.map((d) => d.id), ...loans.transactionIds], debtIds: loans.debtIds };
};

/**
 * What becomes of a goal's money (`goalSpendRecords`, `goalEndRecords`), in one batch, all or none: the withdrawals with
 * their records, the new expenses, what the goal paid of existing ones, its end when it closes, the repayment or bill payment
 * its money made (`goalElsewhereRecords`), what was given back (`refundRecords`) or corrected (`goalExpenseEdit`).
 */
export const writeGoalMoney = async (userId: string, goalId: string, { contributions, transactions, ties, parts, ended, refund, gone, debtPayments = [], billPayments = [] }: GoalMoneyRecords & Partial<GoalEndRecords>, counted?: CountedChange) => {
  refuseFutureDates([...(refund?.rows ?? []).filter((r) => r.data.refundPart === "in").map((r) => r.data.date), ...[...contributions, ...transactions, ...debtPayments].map((r) => r.data.date), ...billPayments.map((r) => r.data.paidDate)]);
  refuseFutureDates([...(refund?.changes ?? []), ...(refund?.contributionChanges ?? [])].map((c) => c.data.date ?? undefined));
  if (gone && gone.contributionIds.length + gone.transactionIds.length > 0) requireConnection("delete");
  const stamp = () => ({ createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  const readings = await correctedReadings(userId, counted);
  await commitLogged(userId, (batch) => {
    if (readings) batch.update(doc(db, "users", userId), workspaceField(CHECK_INS_KEY, readings));
    for (const id of gone?.contributionIds ?? []) batch.delete(doc(db, "investmentContributions", id));
    for (const id of gone?.transactionIds ?? []) batch.delete(doc(db, "transactions", id));
    if (refund) refundWrites(userId, refund).forEach((write) => write(batch));
    for (const { id, data } of contributions) batch.set(doc(db, "investmentContributions", id), { ...cleanDocument({ ...data, userId }), ...stamp() });
    for (const { id, data } of transactions) batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...data, userId }), ...stamp() });
    for (const { id, data } of debtPayments) batch.set(doc(db, "debtPayments", id), { ...cleanDocument({ ...data, userId }), ...stamp() });
    for (const { id, data } of billPayments) batch.set(doc(db, "billPayments", id), { ...cleanDocument({ ...data, userId }), ...stamp() });
    for (const { id, ...fromGoal } of ties) batch.update(doc(db, "transactions", id), { ...fromGoal, updatedAt: serverTimestamp() });
    if (ended || parts) batch.update(doc(db, "investmentGoals", goalId), { ...(ended ? { ended } : {}), ...(parts ? { parts } : {}), updatedAt: serverTimestamp() });
  });
  return readings;
};

/**
 * Opens an ended goal again: what its ending wrote is deleted (a repayment, bill payment or deposit elsewhere too), its
 * expenses are ordinary ones and the money is back in the goal. Only records that are there are named: the rules refuse a
 * batch that deletes a missing one.
 */
export const reopenInvestmentGoal = async (userId: string, goalId: string, ended: GoalEnd) => {
  requireConnection("delete");
  const of = (name: string, field: string) => readAll(name, query(collection(db, name), where("userId", "==", userId), where(field, "==", goalId)));
  const [contributions, mirrors, paid] = await Promise.all([of("investmentContributions", "goalId"), of("transactions", "goalId"), of("transactions", "fromGoalId")]);
  const written = new Set([...ended.contributionIds, ...ended.transactionIds]);
  const found = [...mirrors.docs, ...paid.docs];
  // An expense no goal's record paid carries no goal to be found by: looked up by its own id.
  const unseen = ended.transactionIds.filter((id) => !found.some((d) => d.id === id));
  const loose = await Promise.all(unseen.map((id) => readIfThere("transactions", id)));
  const { to } = ended;
  // The deposits it made are the other goal's, which the goal's own query does not find.
  const elsewhere = to?.kind === "goal" || to?.kind === "invest" ? ended.contributionIds.filter((id) => !contributions.docs.some((d) => d.id === id)) : [];
  const deposits = await Promise.all(elsewhere.map((id) => readIfThere("investmentContributions", id)));
  const paymentsOf = to?.kind === "debt" ? "debtPayments" : "billPayments";
  const payment = to?.paymentId ? await readIfThere(paymentsOf, to.paymentId) : undefined;
  const paymentIds = payment ? [payment.id] : [];
  const contributionIds = [...contributions.docs.map((d) => d.id).filter((id) => written.has(id)), ...elsewhere.filter((_, i) => deposits[i])];
  const transactionIds = [...found.map((d) => d.id).filter((id) => written.has(id)), ...unseen.filter((_, i) => loose[i])];
  const tied = paid.docs.filter((d) => ended.tiedIds?.includes(d.id));

  await commitLogged(userId, (batch) => {
    for (const id of contributionIds) batch.delete(doc(db, "investmentContributions", id));
    for (const id of transactionIds) batch.delete(doc(db, "transactions", id));
    for (const id of paymentIds) batch.delete(doc(db, paymentsOf, id));
    for (const d of tied) batch.update(d.ref, { ...NOT_FROM_GOAL(), updatedAt: serverTimestamp() });
    batch.update(doc(db, "investmentGoals", goalId), { ...forUpdate({ ended: null }), updatedAt: serverTimestamp() });
  });
  return { contributionIds, transactionIds, paymentIds };
};

/**
 * Goal money kept in a card about to be deleted, put where the user says it is (`placeGoals`). Worked out from the server's
 * records, so only documents that are there are named and a second try writes nothing twice. One batch; past its limit the
 * contributions go first, and running it again finishes the rest. The caller deletes the card after this.
 */
export const placeGoalMoney = async (userId: string, goalIds: string[], place: (records: PlacingRecords) => PlacedGoals): Promise<PlacedGoals> => {
  requireConnection("delete");
  const of = async <T extends object>(name: string) => {
    const found = await Promise.all(goalIds.map((goalId) => readAll(name, query(collection(db, name), where("userId", "==", userId), where("goalId", "==", goalId)))));
    return found.flatMap((snap) => snap.docs.map((d) => withItsDays(name, { ...d.data(), id: d.id } as T)));
  };
  const [contributions, transactions] = await Promise.all([of<InvestmentContribution>("investmentContributions"), of<Transaction>("transactions")]);
  const { moved, written, ties: asked } = place({ contributions, transactions });
  refuseFutureDates([...written.contributions, ...written.transactions].map((r) => r.data.date));
  const there = await Promise.all(asked.map((tie) => readIfThere("transactions", tie.expenseId)));
  const ties = asked.filter((_, i) => there[i]);

  const add = (name: string, { id, data }: { id: string; data: object }): Write => (batch) => batch.set(doc(db, name, id), { ...cleanDocument({ ...data, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  const change = (name: string, id: string, fields: Record<string, unknown>): Write => (batch) => batch.update(doc(db, name, id), { ...cleanDocument(fields), updatedAt: serverTimestamp() });
  const paidBy = new Map(ties.map((tie) => [tie.withdrawalId, tie.expenseId]));
  const writes = [
    ...written.contributions.map((row) => add("investmentContributions", row)),
    ...written.transactions.map((row) => add("transactions", row)),
    ...moved.contributions.map(({ id, accountId }) => change("investmentContributions", id, { accountId })),
    ...ties.map(({ expenseId, fromGoalId, fromGoalName, fromGoalAmount }) => change("transactions", expenseId, { fromGoalId, fromGoalName, fromGoalAmount })),
    ...moved.transactions.map(({ id, accountId }) => change("transactions", id, { accountId, paidExpenseId: paidBy.get(id) })),
  ];
  for (let i = 0; i < writes.length; i += DELETE_CHUNK) {
    const batch = writeBatch(db);
    writes.slice(i, i + DELETE_CHUNK).forEach((write) => write(batch));
    await batch.commit();
  }
  return { moved, written, ties };
};

// ─── INVESTMENT CONTRIBUTIONS ─────────────────────────────────────────────────

// Every contribution of a user in one list, so goal stats need no read per goal. Read whole once per device, then only what
// changed (`syncedList`).
export const getAllContributions = (userId: string) => syncedList<InvestmentContribution>("investmentContributions", userId);

// Atomically writes a contribution AND its mirrored transaction in one batch.
// Either both land or neither does — no orphaned records if one write fails.
export const createContributionWithTransaction = async (
  userId: string,
  contribution: CreateInvestmentContributionDTO,
  transaction: CreateTransactionDTO,
  /** From `newDocId`, when the caller has already shown both rows under them. */
  ids: { contributionId: string; transactionId: string; expenseId?: string } = { contributionId: newDocId("investmentContributions"), transactionId: newDocId("transactions") },
  /** What a goal's withdrawal was spent on, written with it under `ids.expenseId`. */
  expense?: CreateTransactionDTO,
) => {
  // A deposit or withdrawal happened: today or earlier.
  refuseFutureDates([contribution.date, transaction.date, ...(expense ? [expense.date] : [])]);
  const batch = writeBatch(db);

  const contributionRef = doc(db, "investmentContributions", ids.contributionId);
  batch.set(contributionRef, {
    ...cleanDocument({ ...contribution, paidExpenseId: expense ? ids.expenseId : undefined, userId }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const transactionRef = doc(db, "transactions", ids.transactionId);
  batch.set(transactionRef, {
    ...cleanDocument({ ...transaction, userId }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (expense && ids.expenseId) {
    batch.set(doc(db, "transactions", ids.expenseId), { ...cleanDocument({ ...expense, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }

  await batch.commit();
  return { contributionId: contributionRef.id, transactionId: transactionRef.id, ...(expense && ids.expenseId ? { expenseId: ids.expenseId } : {}) };
};

/**
 * Someone paid part of a goal for you: the contribution, the debt and the expense (dated the day they paid), in one batch. The
 * contribution has no mirror: no money of yours moved. `cash`: the debt's own money, in the same batch. Ids are chosen up front,
 * so saving again writes the same documents.
 */
export const createCoveredFunding = async (
  userId: string,
  ids: { contributionId: string; debtId: string; expenseId: string },
  data: { contribution: CreateInvestmentContributionDTO; debt: CreateDebtDTO; expense: CreateTransactionDTO },
  cash?: DebtCash,
) => {
  refuseFutureDates([data.contribution.date, data.debt.date, data.expense.date]);
  const stamp = () => ({ createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await commitWithDebtCash((batch) => {
    batch.set(doc(db, "investmentContributions", ids.contributionId), { ...cleanDocument({ ...data.contribution, userId, debtId: ids.debtId }), ...stamp() });
    batch.set(doc(db, "debts", ids.debtId), { ...cleanDocument({ ...data.debt, userId, coveredExpenseId: ids.expenseId }), ...stamp() });
    batch.set(doc(db, "transactions", ids.expenseId), { ...cleanDocument({ ...data.expense, userId }), ...stamp() });
  }, cash);
  return ids;
};

/**
 * A document, or undefined when it is gone: naming a missing one in a batch would fail all of it. The live rules answer a
 * read of a missing document with «permission-denied»; any other failure is thrown.
 */
const readIfThere = async (name: string, id: string) => {
  const snap = await getDoc(doc(db, name, id)).catch((err: { code?: string }) => {
    if (err?.code === "permission-denied") return undefined;
    throw err;
  });
  meterRead(name, 1, !!snap?.metadata?.fromCache);
  return snap?.exists() ? snap : undefined;
};

/**
 * The change that takes `amount` off what a goal paid of an expense; at nothing left it is an ordinary one. Undefined when
 * the expense is gone. A failed read stops the delete, or the expense would go on saying a goal paid it.
 */
const lessFromGoal = async (expenseId: string | undefined, amount: number) => {
  if (!expenseId) return undefined;
  const snap = await readIfThere("transactions", expenseId);
  if (!snap) return undefined;
  const { fromGoalId = null, fromGoalName = null, fromGoalAmount = null, goalPartId = null } = withLessFromGoal(snap.data() as Transaction, amount);
  return { ref: doc(db, "transactions", expenseId), data: { ...forUpdate({ fromGoalId, fromGoalName, fromGoalAmount, goalPartId }), updatedAt: serverTimestamp() } };
};

/**
 * Deletes one contribution and the transaction that mirrors it (`mirrorOf`); a withdrawal that paid an expense takes its
 * share off that expense, which stays (`lessFromGoal`). Returns the mirror's id, or `null` when there was none (older
 * contributions never had one), and the expense it changed.
 */
export const deleteContribution = async (userId: string, contribution: InvestmentContribution): Promise<{ transactionId: string | null; expenseId?: string }> => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  // Of the goal's records only those of its amount, which its mirror has exactly (`isMirrorOf`). Equality only: no composite index.
  const candidates = await readAll("transactions (mirror)", query(collection(db, "transactions"), where("userId", "==", userId), where("goalId", "==", contribution.goalId), where("amount", "==", contribution.amount)));
  const mirror = mirrorOf(contribution, candidates.docs.map((d) => withItsDays("transactions", { ...(d.data() as Transaction), id: d.id })));

  const expense = await lessFromGoal(mirror?.paidExpenseId, contribution.amount);
  await commitLogged(userId, (batch) => {
    batch.delete(doc(db, "investmentContributions", contribution.id));
    if (mirror) batch.delete(doc(db, "transactions", mirror.id));
    if (expense) batch.update(expense.ref, expense.data);
  });
  return { transactionId: mirror?.id ?? null, ...(expense ? { expenseId: expense.ref.id } : {}) };
};

// ─── BILLS ────────────────────────────────────────────────────────────────────

/** Read whole once per device, then only what changed — see `syncedList`. */
export const getBills = (userId: string) => syncedList<Bill>("bills", userId);

/** `id` comes from `newDocId` when the caller has already shown the bill under it. */
export const createBill = async (userId: string, data: CreateBillDTO, id: string = newDocId("bills")) => {
  // A new bill with the pause switched off has nothing to store; `null` is only
  // meaningful on an edit, where it means "take the pause away".
  const { pause, startsOn, ...rest } = data;
  await setDoc(doc(db, "bills", id), {
    ...cleanDocument({ ...rest, pause: pause ? cleanDocument({ ...pause }) : undefined, startsOn: startsOn || undefined, userId, isActive: rest.isActive ?? true }),
    createdAt: serverTimestamp(),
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

// ─── BILL PAYMENTS ────────────────────────────────────────────────────────────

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
  batch.set(doc(db, "transactions", ids.transactionId), { ...cleanDocument({ ...expense, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, "billPayments", ids.paymentId), { ...cleanDocument({ ...payment, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const clearing: CreateBillPaymentDTO = { billId: bill.id, periodKey, amount, paidDate, transactionId: ids.transactionId, covers: covered.map((c) => c.id), together };
  batch.set(doc(db, "billPayments", ids.paymentId), { ...cleanDocument({ ...clearing, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

  for (const c of covered) {
    const row: CreateBillPaymentDTO = { billId: bill.id, periodKey: c.periodKey, amount: 0, paidDate, coveredBy: ids.paymentId, together };
    batch.set(doc(db, "billPayments", c.id), { ...cleanDocument({ ...row, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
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
    batch.set(doc(db, "billPayments", id), { ...cleanDocument({ ...record, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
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

/**
 * Whether a document a batch is about to delete or update is still there; one read (`readIfThere`). Unsure (offline, no cached
 * copy) counts as there.
 */
export const stillThere = async (collectionName: string, id: string) => {
  try {
    return (await readIfThere(collectionName, id)) !== undefined;
  } catch {
    return true;
  }
};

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

/** The transactions a save of a debt moves (`debtCashRecords`): those it adds or changes, and the written ones that go. */
export interface DebtCash {
  userId: string;
  debtId: string;
  records: DebtCashRecord[];
  gone: string[];
  /** All the debt's money as the save leaves it. */
  all: DebtCashRecord[];
  /** Set by the save when `gone` could not be deleted: the save stands, and they are still to go. */
  left?: boolean;
}

/** In a batch that must not land without this document: the rules refuse the update of a missing one, and the whole batch with it. */
const onlyWith = (batch: ReturnType<typeof writeBatch>, name: "debts" | "debtPayments", id: string) => void batch.update(doc(db, name, id), { updatedAt: serverTimestamp() });

const putDebtCash = (batch: ReturnType<typeof writeBatch>, userId: string, records: DebtCashRecord[]) => {
  for (const { id, ...record } of records) {
    batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...record, userId }), updatedAt: serverTimestamp() });
  }
};

/**
 * A batch of a debt's money that deletes `gone` too. Refused, one of them may be gone already: the server is asked, and it goes
 * again with what is still there.
 */
const commitDebtCash = async (userId: string, put: (batch: ReturnType<typeof writeBatch>) => void, gone: string[], written: string[] = []) => {
  const commit = (ids: string[]) =>
    commitLogged(
      userId,
      (batch) => {
        put(batch);
        for (const id of ids) batch.delete(doc(db, "transactions", id));
      },
      // The ids are fixed, so one deleted earlier can be written again now.
      { transactions: written },
    );
  try {
    await commit(gone);
  } catch (err) {
    const there = (err as { code?: string })?.code === "permission-denied" ? await allStillThere("transactions", gone) : gone;
    if (there.length === gone.length) throw err;
    if (there.length + written.length > 0) await commit(there);
  }
};

/**
 * A debt's own write with the money it moves on the cards (`cash`), all or none: the app closed in between, neither would be
 * there without the other. The records it takes away go in a second batch, queued with the first: one of them may be gone
 * already, and that refusal must not take the save with it. With no `cash` the caller writes the money after (`syncDebtCash`).
 * `paymentId`: the repayment the save corrects, without which neither batch may land.
 */
const commitWithDebtCash = async (write: (batch: ReturnType<typeof writeBatch>) => void, cash?: DebtCash, paymentId?: string) => {
  if (!cash) {
    const batch = writeBatch(db);
    write(batch);
    await batch.commit();
    return;
  }
  const { userId, debtId, records, gone } = cash;
  const saved = commitDebtCash(
    userId,
    (batch) => {
      write(batch);
      putDebtCash(batch, userId, records);
    },
    [],
    records.map((r) => r.id),
  );
  // Only while the debt is there: one deleted on another device may have left its money on purpose (`debtKept`). The save stands
  // without this, and what is `left` is tried again after it (`useDebtRefresh`).
  const clear = (batch: ReturnType<typeof writeBatch>) => {
    onlyWith(batch, "debts", debtId);
    if (paymentId) onlyWith(batch, "debtPayments", paymentId);
  };
  const cleared = gone.length > 0 && commitDebtCash(userId, clear, gone).catch(() => void (cash.left = true));
  await saved;
  await cleared;
};

/** `id` comes from `newDocId` when the caller has already shown the debt under it. `cash`: see `commitWithDebtCash`. */
export const createDebt = async (userId: string, data: CreateDebtDTO, id: string = newDocId("debts"), cash?: DebtCash) => {
  // The day the debt began: today or earlier. Its due date is a plan and may be later.
  refuseFutureDates([data.date]);
  await commitWithDebtCash(
    (batch) =>
      void batch.set(doc(db, "debts", id), {
        ...cleanDocument({ ...data, userId }),
        createdAt: serverTimestamp(),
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
const ofDebt = (userId: string, name: string, debtId: string) => readAll(name, query(collection(db, name), where("userId", "==", userId), where("debtId", "==", debtId)));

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
      createdAt: serverTimestamp(),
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
 * Makes the transactions a debt writes match what it should write (`debtCashRecords`). Fixed ids, so writes only: the wanted
 * ones set again whole, and of the rest only the ones that exist deleted (`commitDebtCash`).
 */
export const syncDebtCash = async (
  userId: string,
  records: DebtCashRecord[],
  remove: string[],
  /**
   * Of `remove`, the ones that actually exist: the only ones deleted and told to other devices. Most of `remove` was never
   * written (a repayment with no interest has no interest record). Not known: asked of the server, one read each.
   */
  existed?: string[],
) => {
  const there = existed ?? (await Promise.all(remove.map(async (id) => ((await readIfThere("transactions", id)) ? [id] : [])))).flat();
  const gone = there.filter((id) => remove.includes(id));
  if (records.length === 0 && gone.length === 0) return;
  // Apart, so a delete that is refused and tried again never sends amounts a later save has changed.
  await Promise.all([
    records.length > 0 && commitDebtCash(userId, (batch) => putDebtCash(batch, userId, records), [], records.map((r) => r.id)),
    gone.length > 0 && commitDebtCash(userId, () => {}, gone),
  ]);
};

// ─── TRANSFERS ────────────────────────────────────────────────────────────────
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

// Starting over without losing the account. Narrower than `deleteAllUserData` on purpose: the profile and the user's own
// categories survive.

export interface ResetScope {
  transactions?: boolean;
  /** Bills and their payment history — they only make sense together. */
  bills?: boolean;
  /** Goals and the contributions recorded against them. */
  goals?: boolean;
  /** Debts and their repayments. */
  debts?: boolean;
  /** The closings of every business; the businesses themselves stay. */
  business?: boolean;
  /** The limits: the planner's lines with categories, and the old `budgets` collection. The rest of the plan stays. */
  budgets?: boolean;
  /** The user's own categories. Off by default; the defaults are never touched. */
  categories?: boolean;
}

/** Which collections each switch clears. */
const RESET_COLLECTIONS: Record<keyof ResetScope, string[]> = {
  transactions: ["transactions"],
  bills: ["bills", "billPayments"],
  goals: ["investmentGoals", "investmentContributions"],
  // The debts last: one without its repayments would read as unpaid.
  debts: ["debtPayments", "debts"],
  business: ["businessEntries"],
  budgets: ["budgets"],
  categories: ["categories"],
};

/**
 * Takes the limits out of the planner's lines; returns how many went. The list is written even when empty: with no key in the
 * account, a device would hand its own copy up again (`useWorkspaceSetting`).
 */
const clearLimits = async (userId: string): Promise<number> => {
  const stored = (await getUser(userId))?.workspace?.[LINES_KEY];
  if (!Array.isArray(stored)) return 0;
  const kept = stored.filter((line) => !isLimit(line));
  if (kept.length < stored.length) await saveWorkspaceValue(userId, LINES_KEY, kept);
  return stored.length - kept.length;
};

/**
 * The transactions a debt or a closing that stays has written: they stay with it, or the debt would write them again
 * (`debtCashDrift`) and the closing would have no record. With a debt that paid a goal, the expense it paid.
 */
const heldTransactions = async (userId: string, scope: ResetScope, transactions: Transaction[]): Promise<Set<string>> => {
  const held = new Set<string>();
  if (!scope.business) for (const tx of transactions) if (tx.businessEntryId) held.add(tx.id);
  if (scope.debts) return held;
  for (const tx of transactions) if (tx.debtId && !tx.debtKept) held.add(tx.id);
  const mine = async <T>(name: string) => (await readAll(name, query(collection(db, name), where("userId", "==", userId)))).docs.map((d) => ({ ...d.data(), id: d.id }) as T);
  const covered = (await mine<Debt>("debts")).filter((debt) => debt.forGoalId);
  // One that does not name its expense is found by the goal's name.
  const goals = covered.some((debt) => !debt.coveredExpenseId) ? await mine<InvestmentGoal>("investmentGoals") : [];
  for (const id of coveredExpenses(covered, transactions, (debt) => goals.find((goal) => goal.id === debt.forGoalId)?.name).values()) if (id) held.add(id);
  return held;
};

/**
 * What a cleared debt or closing leaves behind when the transactions stay: its money, now an ordinary record, so no balance or
 * month moves (as `deleteClosedDebts`); and a friend's deposit in a goal that stays, without its debt.
 */
const untied = async (userId: string, scope: ResetScope, debtIds: string[], businessIds: string[]): Promise<Required<WriteOp>[]> => {
  const linked = async (name: string, field: string, ids: string[], data: Record<string, unknown>) =>
    (await Promise.all(ids.map((id) => readAll(name, query(collection(db, name), where("userId", "==", userId), where(field, "==", id)))))).flatMap((snap) => snap.docs.map((d) => ({ ref: d.ref, data: { ...data, updatedAt: serverTimestamp() } })));
  return (
    await Promise.all([
      scope.transactions ? [] : linked("transactions", "debtId", debtIds, { debtKept: true }),
      scope.transactions ? [] : linked("transactions", "businessId", businessIds, { businessEntryId: deleteField(), businessId: deleteField() }),
      scope.goals ? [] : linked("investmentContributions", "debtId", debtIds, { debtId: deleteField() }),
    ])
  ).flat();
};

/** Deletes what is chosen for one user and returns how many records went. An empty scope deletes nothing. */
export const resetUserData = async (userId: string, scope: ResetScope): Promise<number> => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  const names = (Object.keys(RESET_COLLECTIONS) as (keyof ResetScope)[]).filter((k) => scope[k]).flatMap((k) => RESET_COLLECTIONS[k]);
  if (names.length === 0) return 0;

  const found = await Promise.all(
    names.map(async (name) => {
      const { docs } = await readAll(name, query(collection(db, name), where("userId", "==", userId))).catch((err: { code?: string }) => {
        // Closings are refused whole while the console has no rules for them, and then there are none (`ownedOnServer`).
        if (name === "businessEntries" && err?.code === "permission-denied") return { docs: [] };
        throw err;
      });
      return { name, docs };
    }),
  );
  const of = (name: string) => found.find((f) => f.name === name)?.docs ?? [];
  const held = scope.transactions ? await heldTransactions(userId, scope, of("transactions").map((d) => ({ ...d.data(), id: d.id }) as Transaction)) : new Set<string>();
  const refs = found.flatMap(({ name, docs }) => (name === "transactions" ? docs.filter((d) => !held.has(d.id)) : docs).map((d) => d.ref));
  // Untied before the debts go: found without them, their money would be taken off the cards.
  const ops: WriteOp[] = [
    ...(await untied(
      userId,
      scope,
      of("debts").map((d) => d.id),
      [...new Set(of("businessEntries").map((d) => String(d.data().businessId)))],
    )),
    ...refs.map((ref) => ({ ref })),
  ];

  // A bulk clear writes no deletion log: every device reads its lists whole instead. Told before the first batch as well as
  // after the last, so a clear that stops between them (refused, or the app closed) leaves no device showing what went.
  await noteReset(userId);
  await commitUnlogged(ops);
  await noteReset(userId);

  return refs.length + (scope.budgets ? await clearLimits(userId) : 0);
};

// Removes every document of a user before their sign-in is deleted, while they are still authenticated. The whole flow is
// `accountDeletion.deleteMyAccount`.

/** What a deletion removed: the first sweep, what later sweeps still found, and whether there was a profile. */
export interface AccountWipe {
  deleted: number;
  leftovers: number;
  profile: boolean;
}

/** Sweeps after the first that may still find something before the deletion gives up and says so. */
const LEFTOVER_SWEEPS = 3;

/** How long the writes this device still has queued get to reach the server first. */
const QUEUED_WRITES_WAIT_MS = 15_000;

/** Every document of the user's in the owned collections, as the server has them now. */
const ownedOnServer = async (userId: string) =>
  (
    await Promise.all(
      OWNED_COLLECTIONS.map(async (name) => {
        // A collection whose rules are not in the console yet refuses every read, and nobody could have written there either: it
        // holds nothing of the user's. Any other error still stops the deletion.
        const snap = await getDocsFromServer(query(collection(db, name), where("userId", "==", userId))).catch((err: unknown) => {
          if ((err as { code?: string })?.code === "permission-denied") return null;
          throw err;
        });
        if (!snap) return [];
        meterRead(`${name} (account deletion)`, snap.size, false);
        return snap.docs.map((d) => d.ref);
      }),
    )
  ).flat();

/**
 * Deletes everything of the user's in Firestore: closes the write gate (`deletionGate`; the caller opens it again on failure), lets
 * queued writes land, and sweeps until a sweep finds nothing. Read from the server: a cached copy could name a document already gone,
 * and the rules would refuse the whole batch. The profile goes last, so an account whose deletion failed can be deleted again.
 *
 * The gate is per tab: another tab or the installed app can still write for as long as its token lasts (up to an hour). Costs, with
 * N documents: N + 1 reads, then two sweeps of 11 (an empty query is billed as one read); N + 1 deletes.
 */
export const deleteAllUserData = async (userId: string): Promise<AccountWipe> => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  beginAccountDeletion(userId);

  await queuedWritesLanded(QUEUED_WRITES_WAIT_MS);

  const wipe: AccountWipe = { deleted: 0, leftovers: 0, profile: false };
  const profile = doc(db, USERS_COLLECTION, userId);
  for (let sweep = 0; ; sweep++) {
    const [refs, profileThere] = await Promise.all([ownedOnServer(userId), getDocFromServer(profile).then((snap) => snap.exists())]);
    if (refs.length === 0 && !profileThere) break;
    if (sweep > LEFTOVER_SWEEPS) {
      const remaining = refs.length + (profileThere ? 1 : 0);
      throw Object.assign(new Error(`Account deletion: ${remaining} documents keep coming back.`), { code: "account/leftovers", remaining });
    }
    if (refs.length > 0) {
      if (sweep === 0) wipe.deleted += refs.length;
      else wipe.leftovers += refs.length;
      await commitUnlogged(refs.map((ref) => ({ ref })));
      continue;
    }
    // The collections are empty: now the profile.
    await deleteDoc(profile);
    if (wipe.profile) wipe.leftovers += 1;
    wipe.profile = true;
  }

  // Nothing of theirs stays in this device's copy of the lists either.
  await localDeletePrefix(`sync:${userId}:`);
  return wipe;
};

// ─── RECORDS FOR A BANK READING'S DIFFERENCE ─────────────────────────────────
// See `features/accounts/gapRecords`.

/**
 * Writes every record of one account's difference, or every repayment of one payment over many debts (`payManyWrites`), in
 * one batch, all or none. Each is the document its own form would write; a debt's money is written here, not by its later
 * sync. A repayment of a debt deleted on another device refuses them all (`onlyWith`).
 */
export const saveGapRecords = async (
  userId: string,
  writes: {
    transactions: { id: string; data: CreateTransactionDTO }[];
    transfers: TransferRecord[];
    debts: { id: string; data: CreateDebtDTO & { inReading?: boolean } }[];
    payments: { id: string; data: CreateDebtPaymentDTO & { inReading?: boolean } }[];
    debtCash: DebtCashRecord[];
  },
) => {
  // Records of a difference already in the bank: today or earlier.
  refuseFutureDates([...writes.transactions.map((r) => r.data.date), ...writes.transfers.map((r) => r.date), ...writes.debts.map((r) => r.data.date), ...writes.payments.map((r) => r.data.date)]);
  const batch = writeBatch(db);
  for (const { id, data } of writes.transactions) {
    batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...data, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  for (const { id, ...record } of writes.transfers) {
    batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...record, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  for (const { id, data } of writes.debts) {
    batch.set(doc(db, "debts", id), { ...cleanDocument({ ...data, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  for (const { id, data } of writes.payments) {
    batch.set(doc(db, "debtPayments", id), { ...cleanDocument({ ...data, userId }), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  const created = new Set(writes.debts.map(({ id }) => id));
  for (const debtId of new Set(writes.payments.map(({ data }) => data.debtId))) if (!created.has(debtId)) onlyWith(batch, "debts", debtId);
  putDebtCash(batch, userId, writes.debtCash);
  await batch.commit();
};

// ─── A DEBT THAT PAID PART OF A GOAL ──────────────────────────────────────────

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

