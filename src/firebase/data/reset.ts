import { collection, query, where, serverTimestamp, deleteField } from "../firestoreApi";
import { db } from "../config";
import { noteReset } from "../syncList";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { isLimit, LINES_KEY } from "../../features/plannerPage/limits";
import { coveredExpenses } from "../../features/budget/coveredLink";
import type { Debt, Transaction, InvestmentGoal } from "../../shared/types/IndexTypes";
import { getUser, saveWorkspaceValue } from "./users";
import { readAll, type WriteOp, commitUnlogged } from "./writes";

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
