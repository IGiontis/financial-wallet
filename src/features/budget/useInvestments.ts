import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { sameCall, useOnceMutation } from "../../shared/hooks/useOnceMutation";
import { useAuth } from "../../shared/hooks/useAuth";
import {
  getInvestmentGoals,
  createInvestmentGoal,
  updateInvestmentGoal,
  deleteInvestmentGoal,
  writeGoalMoney,
  placeGoalMoney,
  reopenInvestmentGoal,
  getAllContributions,
  createContributionWithTransaction,
  deleteContribution,
  newDocId,
  type CoveredErase,
} from "../../firebase/firestore";
import { investmentKeys } from "./investmentKeys";
import { computeGoalStats } from "./investmentsUtils";
import { billKeys, editPayments, withoutPayment } from "../bills/billCache";
import { isLoan } from "../debts/debtsUtils";
import { debtKeys, reworked, useDebtRefresh } from "../debts/useDebts";
import { contributionMirror, type GoalEndRecords, type GoalMoneyRecords } from "./goalEnd";
import { placeGoals, withPlaced, type GoalPlaces } from "./goalPlacing";
import type { MoneyAccount } from "../accounts/accountsUtils";
import { contributionsWithRefund, countedContributions, withRefund, type GoalRefund } from "./goalRefund";
import { withLessFromGoal } from "./goalSpending";

export { investmentKeys } from "./investmentKeys";
/** Thrown when a loan to take back with its goal turned out to have repayments — see `coveredErasure`. */
export { CoveredRepaidError } from "../../firebase/firestore";
import type {
  BillPayment,
  BillWithStatus,
  CreateInvestmentGoalDTO,
  DebtPayment,
  DebtWithStatus,
  UpdateInvestmentGoalDTO,
  CreateInvestmentContributionDTO,
  GoalEnd,
  InvestmentGoal,
  InvestmentGoalWithStats,
  InvestmentContribution,
  CreateTransactionDTO,
  Transaction,
} from "../../shared/types/IndexTypes";
import { insertTransaction, transactionKeys } from "../transactions/hooks/useTransactions";
import { confirmList, editList, idsFor, mergeFields, removeWhere, restoreList, upsertById, withoutUndefined, type ListSnapshot } from "../../lib/listCache";
import { sameAsStored } from "../../shared/utils/sameValues";

// ─── useAllContributions ──────────────────────────────────────────────────────
// Every contribution the user has, in one query. Per-goal views filter this
// list rather than issuing their own `where goalId ==` read.

/** `fetch: false` — only what a page has already loaded; see `useTransactions`. */
export function useAllContributions({ fetch = true }: { fetch?: boolean } = {}) {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";

  return useQuery<InvestmentContribution[]>({
    queryKey: investmentKeys.contributions(userId),
    enabled: fetch && !!userId,
    queryFn: () => getAllContributions(userId),
    select: countedContributions,
  });
}

// ─── useInvestmentGoals ───────────────────────────────────────────────────────

export function useInvestmentGoals({ fetch = true }: { fetch?: boolean } = {}) {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";

  const goalsQuery = useQuery<InvestmentGoal[]>({
    queryKey: investmentKeys.goals(userId),
    enabled: fetch && !!userId,
    queryFn: () => getInvestmentGoals(userId),
  });

  const contributionsQuery = useAllContributions({ fetch });

  const data = useMemo<InvestmentGoalWithStats[]>(() => {
    const goals = goalsQuery.data;
    const contributions = contributionsQuery.data;
    if (!goals || !contributions) return [];

    const byGoal = new Map<string, InvestmentContribution[]>();
    for (const c of contributions) {
      const arr = byGoal.get(c.goalId);
      if (arr) arr.push(c);
      else byGoal.set(c.goalId, [c]);
    }

    // Pure computation — no side-effect writes. "Completed" is derived on read,
    // so a refetch never fires redundant Firestore writes.
    return goals
      .map((goal) => computeGoalStats(goal, byGoal.get(goal.id) ?? []))
      .map((g) => (g.status === "completed" ? { ...g, isCompleted: true } : g));
  }, [goalsQuery.data, contributionsQuery.data]);

  return {
    data,
    isLoading: goalsQuery.isLoading || contributionsQuery.isLoading,
    isError: goalsQuery.isError || contributionsQuery.isError,
    isFetching: goalsQuery.isFetching || contributionsQuery.isFetching,
    /**
     * Nothing to show yet: the goals or their deposits have never come (only
     * failed, or not yet) — `data` is `[]` meanwhile, which is not «no goals».
     * For `usePageLoad` / `noAnswerYet`.
     */
    missing: goalsQuery.data === undefined || contributionsQuery.data === undefined,
  };
}

// ─── useContributions ─────────────────────────────────────────────────────────
// A single goal's contributions, filtered out of the shared list — no extra read.

export function useContributions(goalId: string | null) {
  const { data: all, isLoading, isError } = useAllContributions();

  const filtered = useMemo(() => (goalId && all ? all.filter((c) => c.goalId === goalId) : []), [all, goalId]);

  /** Nothing to show yet (the list has never come) — `data` is `[]` meanwhile. For `usePageLoad`. */
  return { data: filtered, isLoading, isError, missing: all === undefined };
}

// ─── useCreateGoal ────────────────────────────────────────────────────────────

interface CreateGoalVars {
  data: CreateInvestmentGoalDTO;
  isActive: boolean;
}

/** One id per save, shared by the goal put on screen and the write — see `idsFor`. */
const goalIds = new WeakMap<CreateGoalVars, string>();

/**
 * A new goal is on the page the moment it is saved, not after the server has
 * answered and the list been read again: on a slow phone that was two round
 * trips, the dialog long closed, and the goal nowhere until another tab was
 * opened and back.
 */
export function useCreateGoal() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const idOf = (vars: CreateGoalVars) => idsFor(goalIds, vars, () => newDocId("investmentGoals"));

  return useOnceMutation<string, Error, CreateGoalVars, { goal: InvestmentGoal; goals: ListSnapshot<InvestmentGoal> }>({
    onceBy: sameCall,
    mutationFn: (vars) => createInvestmentGoal(userId, vars.data, vars.isActive, idOf(vars)),
    onMutate: async (vars) => {
      const now = new Date();
      const goal = { ...withoutUndefined(vars.data), id: idOf(vars), userId, isActive: vars.isActive, isCompleted: false, createdAt: now, updatedAt: now } as InvestmentGoal;
      return { goal, goals: await editList(queryClient, investmentKeys.goals(userId), upsertById(goal)) };
    },
    onError: (_error, _vars, context) => restoreList(queryClient, context?.goals),
    onSuccess: (_id, _vars, context) => {
      // Goals only: nothing here writes a contribution.
      if (context) confirmList(queryClient, investmentKeys.goals(userId), upsertById(context.goal));
    },
  });
}

// ─── useUpdateGoal ────────────────────────────────────────────────────────────

export function useUpdateGoal() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  // On screen at once, as every edit is (`saveWithoutWaiting`): the dialog
  // closes without waiting for the server, so the goal must already read as
  // saved — and is put back if the write is refused. `null` takes a field off,
  // as the write does (`updateInvestmentGoal`).
  const merge = (goalId: string, data: UpdateInvestmentGoalDTO) => (rows: InvestmentGoal[]) =>
    rows.map((row) => (row.id === goalId ? mergeFields(row, { ...data, updatedAt: new Date() }) : row));

  return useOnceMutation<void, Error, { goalId: string; data: UpdateInvestmentGoalDTO }, { goals: ListSnapshot<InvestmentGoal> }>({
    onceBy: sameCall,
    // The goal as stored already says all of it: nothing is written. As
    // `updateInvestmentGoal` writes it: undefined is left as stored, `null` takes a field off.
    unchangedWhen: ({ goalId, data }) => sameAsStored(queryClient.getQueryData<InvestmentGoal[]>(investmentKeys.goals(userId))?.find((g) => g.id === goalId), withoutUndefined(data)),
    mutationFn: ({ goalId, data }) => updateInvestmentGoal(goalId, data),
    onMutate: async ({ goalId, data }) => ({ goals: await editList(queryClient, investmentKeys.goals(userId), merge(goalId, data)) }),
    onError: (_error, _vars, context) => restoreList(queryClient, context?.goals),
    onSuccess: () => {
      // Goals only: nothing here writes a contribution.
      void queryClient.invalidateQueries({ queryKey: investmentKeys.goals(userId) });
    },
  });
}

// ─── useDeleteGoal ────────────────────────────────────────────────────────────
// Takes the goal's contributions and their mirrored transactions with it — see
// `deleteInvestmentGoal`. Deletes wait for a connection and the dialog waits
// for the answer, so the lists are edited once the server has agreed. A goal
// someone paid part of may take loans back with it (`erase`, see `CoveredErase`).

/** A goal's id, or its id with the loans taken back with it. */
export type GoalDeleteVars = string | { goalId: string; erase?: CoveredErase[]; refund?: GoalRefund };
const goalOf = (vars: GoalDeleteVars) => (typeof vars === "string" ? { goalId: vars, erase: [], refund: undefined } : { goalId: vars.goalId, erase: vars.erase ?? [], refund: vars.refund });

export function useDeleteGoal() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  return useOnceMutation({
    onceBy: (vars: GoalDeleteVars) => goalOf(vars).goalId,
    mutationFn: (vars: GoalDeleteVars) => {
      const { goalId, erase, refund } = goalOf(vars);
      if (refund) return deleteInvestmentGoal(userId, goalId, erase, refund);
      return erase.length > 0 ? deleteInvestmentGoal(userId, goalId, erase) : deleteInvestmentGoal(userId, goalId);
    },
    onSuccess: (deleted, vars) => {
      const { goalId, refund } = goalOf(vars);
      if (refund) confirmList<Transaction>(queryClient, transactionKeys.all(userId), (rows) => withRefund(rows, refund, userId));
      confirmList(queryClient, investmentKeys.goals(userId), removeWhere<InvestmentGoal>((g) => g.id === goalId));
      confirmList(queryClient, investmentKeys.contributions(userId), removeWhere<InvestmentContribution>((c) => c.goalId === goalId));
      // The same rule the delete used: only a contribution's mirror carries a goalId —
      // and by id, what went with the loans taken back (their expenses and cash records).
      const gone = new Set(deleted?.transactionIds ?? []);
      confirmList(queryClient, transactionKeys.all(userId), removeWhere<Transaction>((t) => t.goalId === goalId || gone.has(t.id)));
      // What it paid earlier is paid by nobody but you now.
      confirmList<Transaction>(queryClient, transactionKeys.all(userId), (rows) => rows.map((t) => (t.fromGoalId === goalId ? withLessFromGoal(t, t.fromGoalAmount ?? 0) : t)));
      queryClient.setQueryData<DebtWithStatus[]>(debtKeys.all(userId), (debts) =>
        debts?.map((d) => (d.payments.some((p) => p.fromGoalId === goalId) ? { ...d, payments: d.payments.map((p) => (p.fromGoalId === goalId ? withLessFromGoal(p, p.fromGoalAmount ?? 0) : p)) } : d)),
      );
      forgetDebts(queryClient, userId, deleted?.debtIds);
    },
  });
}

/** Loans taken back with a goal leave the debts list too. */
function forgetDebts(queryClient: ReturnType<typeof useQueryClient>, userId: string, debtIds: string[] | undefined) {
  if (!debtIds?.length) return;
  const gone = new Set(debtIds);
  confirmList(queryClient, debtKeys.all(userId), removeWhere<DebtWithStatus>((d) => gone.has(d.id)));
}

// ─── useGoalMoney ─────────────────────────────────────────────────────────────
// What becomes of a goal's money: a payment out of it (`goalSpendRecords`), or closing it (`goalEndRecords`).

/** New records of a goal's money as the lists hold them, before the server's own times. */
function newRows(records: Pick<GoalMoneyRecords, "contributions" | "transactions">, userId: string) {
  const stamp = { userId, createdAt: new Date(), updatedAt: new Date() };
  return {
    contributions: records.contributions.map(({ id, data }) => ({ ...withoutUndefined(data), ...stamp, id }) as InvestmentContribution),
    transactions: records.transactions.map(({ id, data }) => ({ ...withoutUndefined(data), ...stamp, id }) as Transaction),
  };
}

interface GoalMoneyVars {
  goalId: string;
  records: GoalMoneyRecords & Partial<GoalEndRecords>;
}

export function useGoalMoney() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  /** The lists as the write leaves them; the bills and the debts only when the money went there. */
  const edits = ({ goalId, records }: GoalMoneyVars) => {
    const now = new Date();
    const billPayments = records.billPayments?.map(({ id, data }) => ({ ...withoutUndefined(data), id, userId, createdAt: now }) as BillPayment);
    const repayment = records.debtPayments?.map(({ id, data }) => ({ ...withoutUndefined(data), id, userId, createdAt: now }) as DebtPayment)[0];
    const { contributions, transactions: written } = newRows(records, userId);
    const ties = new Map(records.ties.map(({ id, ...fromGoal }) => [id, fromGoal]));
    return {
      goals: (rows: InvestmentGoal[]) => (records.ended || records.parts ? rows.map((g) => (g.id === goalId ? { ...g, ...(records.ended ? { ended: records.ended } : {}), ...(records.parts ? { parts: records.parts } : {}) } : g)) : rows),
      contributions: (rows: InvestmentContribution[]) => contributions.reduce((all, row) => upsertById(row)(all), contributionsWithRefund(rows, records.refund)),
      transactions: (rows: Transaction[]) =>
        written.reduce(
          (all, row) => insertTransaction(row)(all),
          withRefund(rows, records.refund, userId).map((tx) => (ties.has(tx.id) ? { ...tx, ...ties.get(tx.id) } : tx)),
        ),
      bills: billPayments && editPayments((payments) => billPayments.reduce((all, row) => upsertById(row)(all), payments)),
      debts: repayment && reworked(repayment.debtId, (debt, payments) => ({ debt, payments: upsertById(repayment)(payments) })),
    };
  };

  return useOnceMutation({
    // A goal closes once; its payments are each their own.
    onceBy: ({ goalId, records }: GoalMoneyVars) => (records.ended ? goalId : [goalId, ...records.transactions, ...records.ties].map((r) => (typeof r === "string" ? r : r.id)).join()),
    mutationFn: ({ goalId, records }: GoalMoneyVars) => writeGoalMoney(userId, goalId, records),
    onMutate: async (vars) => {
      const edit = edits(vars);
      return {
        edit,
        goals: await editList(queryClient, investmentKeys.goals(userId), edit.goals),
        contributions: await editList(queryClient, investmentKeys.contributions(userId), edit.contributions),
        transactions: await editList(queryClient, transactionKeys.all(userId), edit.transactions),
        bills: edit.bills && (await editList<BillWithStatus>(queryClient, billKeys.all(userId), edit.bills)),
        debts: edit.debts && (await editList<DebtWithStatus>(queryClient, debtKeys.all(userId), edit.debts)),
      };
    },
    onError: (_error, _vars, context) => {
      restoreList(queryClient, context?.goals);
      restoreList(queryClient, context?.contributions);
      restoreList(queryClient, context?.transactions);
      restoreList(queryClient, context?.bills);
      restoreList(queryClient, context?.debts);
    },
    onSuccess: (_done, _vars, context) => {
      if (!context) return;
      confirmList(queryClient, investmentKeys.goals(userId), context.edit.goals);
      confirmList(queryClient, investmentKeys.contributions(userId), context.edit.contributions);
      confirmList(queryClient, transactionKeys.all(userId), context.edit.transactions);
      if (context.edit.bills) confirmList(queryClient, billKeys.all(userId), context.edit.bills);
      if (context.edit.debts) confirmList(queryClient, debtKeys.all(userId), context.edit.debts);
    },
  });
}

// ─── usePlaceGoalMoney ────────────────────────────────────────────────────────
// Where the goals' money is, once the card that kept it is deleted — `placeGoalMoney`.
// Online only, like the delete it comes before: the lists are edited once the server has agreed.

interface PlaceGoalMoneyVars {
  accountId: string;
  /** The accounts as they are before the delete. */
  accounts: MoneyAccount[];
  goals: InvestmentGoalWithStats[];
  places: GoalPlaces;
  /** What the withdrawal of money the user no longer has says of itself. */
  note: string;
}

export function usePlaceGoalMoney() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  return useOnceMutation({
    onceBy: ({ accountId }: PlaceGoalMoneyVars) => accountId,
    mutationFn: (vars: PlaceGoalMoneyVars) => {
      const onDevice = queryClient.getQueryData<Transaction[]>(transactionKeys.all(userId)) ?? [];
      return placeGoalMoney(
        userId,
        vars.goals.map((goal) => goal.id),
        (records) => placeGoals(records, { ...vars, onDevice, newId: () => newDocId("transactions") }),
      );
    },
    onError: () => {
      // Refused half-way, some of a very long list may have moved.
      void queryClient.invalidateQueries({ queryKey: transactionKeys.all(userId) });
      void queryClient.invalidateQueries({ queryKey: investmentKeys.contributions(userId) });
    },
    onSuccess: (placed) => {
      const { contributions, transactions } = newRows(placed.written, userId);
      const cards = new Map(placed.moved.contributions.map((m) => [m.id, m.accountId]));
      confirmList<InvestmentContribution>(queryClient, investmentKeys.contributions(userId), (rows) =>
        contributions.reduce(
          (all, row) => upsertById(row)(all),
          rows.map((c) => (cards.has(c.id) ? { ...c, accountId: cards.get(c.id) } : c)),
        ),
      );
      confirmList<Transaction>(queryClient, transactionKeys.all(userId), (rows) => transactions.reduce((all, row) => insertTransaction(row)(all), withPlaced(rows, placed)));
    },
  });
}

// ─── useReopenGoal ────────────────────────────────────────────────────────────
// Takes the ending back — `reopenInvestmentGoal`, with the repayment, the bill's payment or
// the deposit the money had gone to. It deletes, so it waits for the server, and the lists
// are edited once it has agreed.

export function useReopenGoal() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const { sync } = useDebtRefresh();

  return useOnceMutation({
    onceBy: (vars: { goalId: string }) => vars.goalId,
    mutationFn: ({ goalId, ended }: { goalId: string; ended: GoalEnd }) => reopenInvestmentGoal(userId, goalId, ended),
    onSuccess: (_gone, { goalId, ended }) => {
      const written = new Set([...ended.contributionIds, ...ended.transactionIds]);
      const tied = new Set(ended.tiedIds);
      confirmList<InvestmentGoal>(queryClient, investmentKeys.goals(userId), (rows) => rows.map((g) => (g.id === goalId ? { ...g, ended: undefined } : g)));
      confirmList(queryClient, investmentKeys.contributions(userId), removeWhere<InvestmentContribution>((c) => written.has(c.id)));
      confirmList<Transaction>(queryClient, transactionKeys.all(userId), (rows) =>
        rows.filter((tx) => !written.has(tx.id)).map((tx) => (tied.has(tx.id) && tx.fromGoalId === goalId ? withLessFromGoal(tx, tx.fromGoalAmount ?? 0) : tx)),
      );
      const { to } = ended;
      if (to?.kind === "bill" && to.paymentId) confirmList(queryClient, billKeys.all(userId), editPayments(withoutPayment(to.paymentId)));
      if (to?.kind === "debt") {
        confirmList(queryClient, debtKeys.all(userId), reworked(to.id, (debt, payments) => ({ debt, payments: payments.filter((p) => p.id !== to.paymentId) })));
        // On a loan the later repayments' interest is worked out again, as when a repayment is deleted.
        const debt = queryClient.getQueryData<DebtWithStatus[]>(debtKeys.all(userId))?.find((d) => d.id === to.id);
        if (debt && isLoan(debt) && debt.payments.length > 0) return sync(debt.id);
      }
    },
  });
}

// ─── useAddContribution ───────────────────────────────────────────────────────
// isGoalTransaction: true  → from GoalsPage  (targeted goal, yellow in UI)
// isGoalTransaction: false → from InvestmentsPage (recurring/tracking, blue in UI)

export interface AddContributionVars {
  data: CreateInvestmentContributionDTO;
  goalName: string;
  isGoalTransaction?: boolean;
  /** What a goal's withdrawal was spent on: written with it, the two naming each other. */
  expense?: CreateTransactionDTO;
}

interface AddContributionIds {
  contributionId: string;
  transactionId: string;
  expenseId?: string;
}

/** The expense a withdrawal paid, saying which goal paid it. */
const paidExpenseOf = ({ data, goalName, expense }: AddContributionVars): CreateTransactionDTO | undefined =>
  expense && { ...expense, fromGoalId: data.goalId, fromGoalName: goalName, fromGoalAmount: data.amount };

/** The TransactionsPage entry a contribution is mirrored as. */
const mirrorOf = ({ data, goalName, isGoalTransaction = false }: AddContributionVars, { expenseId }: AddContributionIds): CreateTransactionDTO =>
  contributionMirror({ id: data.goalId, name: goalName }, { ...data, paidExpenseId: expenseId }, isGoalTransaction);

/** One set of ids per save, shared by the optimistic rows and the write — see `idsFor`. */
const contributionIds = new WeakMap<AddContributionVars, AddContributionIds>();

interface AddContext {
  contribution: InvestmentContribution;
  mirror: Transaction;
  expense?: Transaction;
  contributions: ListSnapshot<InvestmentContribution>;
  transactions: ListSnapshot<Transaction>;
}

/** The withdrawal and, when it was spent, the expense it paid. */
const withRows = (mirror: Transaction, expense: Transaction | undefined) => (rows: Transaction[]) => {
  const next = insertTransaction(mirror)(rows);
  return expense ? insertTransaction(expense)(next) : next;
};

export function useAddContribution() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const idsOf = (vars: AddContributionVars) =>
    idsFor(contributionIds, vars, () => ({
      contributionId: newDocId("investmentContributions"),
      transactionId: newDocId("transactions"),
      ...(vars.expense ? { expenseId: newDocId("transactions") } : {}),
    }));

  return useOnceMutation<AddContributionIds, Error, AddContributionVars, AddContext>({
    // Contribution record + its mirrored TransactionsPage entry (+ the expense it paid), written
    // atomically so a partial failure can't leave the totals out of sync.
    onceBy: sameCall,
    mutationFn: (vars: AddContributionVars) => createContributionWithTransaction(userId, vars.data, mirrorOf(vars, idsOf(vars)), idsOf(vars), paidExpenseOf(vars)),

    // Every row on screen at once, under the ids they will keep. The goal
    // document is not written here — completion is derived on read, in
    // `useInvestmentGoals` — so there is nothing to change about the goals.
    onMutate: async (vars) => {
      const ids = idsOf(vars);
      const { contributionId, transactionId, expenseId } = ids;
      const now = new Date();
      const contribution = { ...withoutUndefined(vars.data), ...(vars.expense && expenseId ? { paidExpenseId: expenseId } : {}), id: contributionId, userId, createdAt: now, updatedAt: now } as InvestmentContribution;
      const mirror = { ...withoutUndefined(mirrorOf(vars, ids)), id: transactionId, userId, createdAt: now, updatedAt: now } as Transaction;
      const paid = paidExpenseOf(vars);
      const expense = paid && expenseId ? ({ ...withoutUndefined(paid), id: expenseId, userId, createdAt: now, updatedAt: now } as Transaction) : undefined;
      return {
        contribution,
        mirror,
        expense,
        contributions: await editList(queryClient, investmentKeys.contributions(userId), upsertById(contribution)),
        transactions: await editList(queryClient, transactionKeys.all(userId), withRows(mirror, expense)),
      };
    },

    onError: (_error, _vars, context) => {
      restoreList(queryClient, context?.contributions);
      restoreList(queryClient, context?.transactions);
    },

    onSuccess: (_ids, _vars, context) => {
      if (!context) return;
      confirmList(queryClient, investmentKeys.contributions(userId), upsertById(context.contribution));
      confirmList(queryClient, transactionKeys.all(userId), withRows(context.mirror, context.expense));
    },
  });
}

// ─── useDeleteContribution ────────────────────────────────────────────────────
// Takes the contribution's mirrored transaction with it — see `deleteContribution`
// for how that one is recognised.

export function useDeleteContribution() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  return useOnceMutation({
    onceBy: (contribution: InvestmentContribution) => contribution.id,
    mutationFn: (contribution: InvestmentContribution) => deleteContribution(userId, contribution),
    onSuccess: ({ transactionId, expenseId: stored }, contribution) => {
      // An old pair is tied only on this device (`pairOldGoalSpends`): the server had no expense to name.
      const expenseId = stored ?? queryClient.getQueryData<Transaction[]>(transactionKeys.all(userId))?.find((t) => t.id === transactionId)?.paidExpenseId;
      confirmList(queryClient, investmentKeys.contributions(userId), removeWhere<InvestmentContribution>((c) => c.id === contribution.id));
      if (transactionId) confirmList(queryClient, transactionKeys.all(userId), removeWhere<Transaction>((t) => t.id === transactionId));
      if (expenseId) confirmList<Transaction>(queryClient, transactionKeys.all(userId), (rows) => rows.map((t) => (t.id === expenseId ? withLessFromGoal(t, contribution.amount) : t)));
    },
  });
}
