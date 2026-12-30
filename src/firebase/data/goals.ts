import { doc, setDoc, updateDoc, collection, query, where, getDocs, serverTimestamp, writeBatch } from "../firestoreApi";
import { db } from "../config";
import { writtenNow } from "../writtenNow";
import { commitLogged, syncedList } from "../syncList";
import { withItsDays } from "../storedDays";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { CHECK_INS_KEY, type CountedChange } from "../../features/accounts/accountsUtils";
import type { GoalRefund } from "../../features/budget/goalRefund";
import type { GoalEndRecords, GoalMoneyRecords } from "../../features/budget/goalEnd";
import type { PlacedGoals, PlacingRecords } from "../../features/budget/goalPlacing";
import { refuseFutureDates } from "../../shared/utils/dates";
import { cleanDocument } from "../../shared/utils/cleanText";
import type { Transaction, GoalEnd, InvestmentGoal, CreateInvestmentGoalDTO, UpdateInvestmentGoalDTO, InvestmentContribution } from "../../shared/types/IndexTypes";
import { newDocId, forUpdate, readIfThere, type Write, commitDeleteGroups, readAll, DELETE_CHUNK } from "./writes";
import { ofDebt } from "./debts";
import { correctedReadings, workspaceField } from "./users";

export const createInvestmentGoal = async (userId: string, data: CreateInvestmentGoalDTO, isActive: boolean = true, id: string = newDocId("investmentGoals")) => {
  // Remove undefined fields — Firestore does not accept undefined
  const cleaned = cleanDocument({ ...data, userId, isActive, isCompleted: false });

  // Under an id chosen up front, so the goal already on screen is the one saved — see `newDocId`.
  await setDoc(doc(db, "investmentGoals", id), {
    ...cleaned,
    createdAt: writtenNow(),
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

/** The records of money given back (`refundRecords`): what is new, and what changes. */
const refundWrites = (userId: string, refund: GoalRefund): Write[] => [
  ...refund.rows.map(({ id, data }): Write => (batch) => batch.set(doc(db, "transactions", id), { createdAt: writtenNow(), ...cleanDocument({ ...data, userId }), updatedAt: serverTimestamp() })),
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
  const stamp = () => ({ createdAt: writtenNow(), updatedAt: serverTimestamp() });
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

  const add = (name: string, { id, data }: { id: string; data: object }): Write => (batch) => batch.set(doc(db, name, id), { ...cleanDocument({ ...data, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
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
