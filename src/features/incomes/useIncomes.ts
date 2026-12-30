import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { undoArrival } from "../../firebase/firestore";
import { confirmList, editList, removeWhere, restoreList, type ListSnapshot } from "../../lib/listCache";
import { useAuth } from "../../shared/hooks/useAuth";
import { useOnceMutation } from "../../shared/hooks/useOnceMutation";
import { keepWorkspaceValue, useWorkspace, useWorkspaceMissing, useWorkspaceSetting, workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
import type { Transaction } from "../../shared/types/IndexTypes";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { transactionKeys, useCreateTransaction, useTransactions } from "../transactions/hooks/useTransactions";
import { useMoneyAccounts } from "../accounts/useMoneyAccounts";
import type { OccurrenceOverride } from "../plannerPage/plannerActuals";
import { PLANNER_KEYS, cleanOverrides, withOverride } from "../plannerPage/plannerInputs";
import {
  DECLINED_SALARY_KEY,
  INCOMES_KEY,
  arrivalTransaction,
  cleanIncomes,
  incomeWindow,
  lateCount,
  needsYou,
  resolveIncomes,
  upsertIncome,
  type ArrivalInput,
  type ArrivalUndo,
  type Income,
  type IncomeOccurrence,
  type IncomeStatus,
} from "./incomesUtils";
import { useIncomesMigration } from "./useIncomesMigration";
import { useToday } from "../../shared/hooks/useToday";
import { answerOrLetGo } from "../../shared/utils/pendingRecords";

/**
 * The list itself, checked. Every screen that reads the incomes comes through here, so the one-time move of the old
 * Planner's incomes (`useIncomesMigration`) starts here too. `isLoading` while the list may only look empty: the account's
 * copy has not arrived and this device has none, or the move is about to write it.
 */
export function useIncomeList() {
  const [stored] = useWorkspaceSetting<Income[]>(INCOMES_KEY, []);
  const incomes = useMemo(() => cleanIncomes(stored), [stored]);
  const { isLoading: workspaceLoading } = useWorkspace();
  const { pending } = useIncomesMigration();
  // `isLoading` turns false when the account's read fails; `missing` does not:
  // a list nobody has read yet must not be shown as «no incomes» (`usePageLoad`).
  const workspaceMissing = useWorkspaceMissing(INCOMES_KEY);
  return { incomes, isLoading: (workspaceLoading && incomes.length === 0) || pending, missing: workspaceMissing || pending };
}

/**
 * The incomes, where each one stands, and the ways to change them. The Planner puts the same list through the same
 * resolver, so the screens cannot disagree. No read of its own: user document and transactions list. `now` is the app's one
 * day (`useToday`), steady between renders, moved on at midnight.
 */
export function useIncomes(now?: Date) {
  const shared = useToday();
  const today = now ?? shared;

  const [, setStored] = useWorkspaceSetting<Income[]>(INCOMES_KEY, []);
  // Until the account's copy arrives the list is this device's cache, which
  // may be empty on a new device: say "loading" rather than "no incomes yet".
  const { incomes, isLoading: listLoading, missing: listMissing } = useIncomeList();

  const transactionsQuery = useTransactions();
  const { data: transactions = [], isLoading: transactionsLoading } = transactionsQuery;
  const isLoading = transactionsLoading || listLoading;
  const missing = listMissing || transactionsQuery.data === undefined;
  const { latest } = useMoneyAccounts();
  const lastReadingAt = latest?.at;

  // The Planner's own store of what was said about single occurrences. Shared
  // on purpose: «δεν θα έρθει αυτή τη φορά» said here has to be true there too.
  const [storedOverrides, setStoredOverrides] = useWorkspaceSetting<Record<string, OccurrenceOverride>>(PLANNER_KEYS.occurrences, {});
  const overrides = useMemo(() => cleanOverrides(storedOverrides), [storedOverrides]);

  const span = useMemo(() => incomeWindow(today), [today]);
  const statuses = useMemo(
    () => resolveIncomes(incomes, { transactions, overrides, lastReadingAt, now: today }, span.from, span.to),
    [incomes, transactions, overrides, lastReadingAt, today, span],
  );

  // Late, or waiting for the bank question — oldest first, for the badge and
  // for the Overview's «Θέλει εσένα».
  const attention = useMemo(() => statuses.filter(needsYou), [statuses]);

  const saveIncome = useCallback((income: Income) => setStored((previous) => upsertIncome(cleanIncomes(previous), income)), [setStored]);
  const removeIncome = useCallback((id: string) => setStored((previous) => cleanIncomes(previous).filter((i) => i.id !== id)), [setStored]);
  /** Says something about one occurrence, or (`undefined`) takes it back. */
  const setOverride = useCallback(
    (key: string, value: OccurrenceOverride | undefined) => setStoredOverrides((previous) => withOverride(previous, key, value, today)),
    [setStoredOverrides, today],
  );

  return {
    incomes,
    statuses,
    attention,
    /** For the amber badge in the menu. */
    lateCount: useMemo(() => lateCount(statuses), [statuses]),
    overrides,
    transactions,
    lastReadingAt,
    now: today,
    isLoading,
    /** Nothing to show yet — for `usePageLoad`. */
    missing,
    /** The list itself has not come: an income added now would write over the ones already saved. */
    listMissing,
    saveIncome,
    removeIncome,
    setOverride,
  };
}

/**
 * How many incomes are late or wait for the bank question: the menu's badge. No read of its own: the transactions are only
 * listened for (`fetch: false`), and until some screen has loaded them it shows nothing, since against an empty list every
 * income would look late.
 */
export function useIncomesNeedingAttention(): number {
  const [stored] = useWorkspaceSetting<Income[]>(INCOMES_KEY, []);
  const incomes = useMemo(() => cleanIncomes(stored), [stored]);
  const { data: transactions } = useTransactions({ fetch: false });
  const { latest } = useMoneyAccounts({ fetch: false });
  const lastReadingAt = latest?.at;
  const [storedOverrides] = useWorkspaceSetting<Record<string, OccurrenceOverride>>(PLANNER_KEYS.occurrences, {});
  const overrides = useMemo(() => cleanOverrides(storedOverrides), [storedOverrides]);

  return useMemo(() => {
    if (incomes.length === 0 || !transactions) return 0;
    // Read afresh whenever the inputs change: the menu stays mounted for as long as the app is open, which can be days.
    const now = new Date();
    const span = incomeWindow(now);
    return lateCount(resolveIncomes(incomes, { transactions, overrides, lastReadingAt, now }, span.from, span.to));
  }, [incomes, transactions, overrides, lastReadingAt]);
}

/** The salary suggestions answered «Όχι», kept with the account so no device asks again. */
export function useDeclinedSalaries(): [string[], (signature: string) => void] {
  const [stored, setStored] = useWorkspaceSetting<string[]>(DECLINED_SALARY_KEY, []);
  const declined = useMemo(() => (Array.isArray(stored) ? stored.filter((s): s is string => typeof s === "string") : []), [stored]);
  const decline = useCallback(
    (signature: string) => setStored((previous) => (Array.isArray(previous) && previous.includes(signature) ? previous : [...(Array.isArray(previous) ? previous : []), signature])),
    [setStored],
  );
  return [declined, decline];
}

/**
 * «Ήρθε»: writes the income transaction through the ordinary create hook, on screen before the network has answered; a
 * failed write puts everything back and says so.
 */
export function useRecordArrival() {
  const { t } = useTranslation();
  const createTransaction = useCreateTransaction();
  return useCallback(
    (income: Pick<Income, "id" | "name">, occurrence: Pick<IncomeOccurrence | IncomeStatus, "due">, input: ArrivalInput) => {
      const saved = saveWithoutWaiting(createTransaction, arrivalTransaction(income, occurrence, input), () => toast.error(t("incomes.arrived.failed")));
      // Said as it is applied, like every optimistic save; a lost write says so and is put back.
      toast.success(t("toasts.arrivalRecorded", { name: income.name }));
      return saved;
    },
    [createTransaction, t],
  );
}

interface UndoVars {
  transactionIds: string[];
  /** The word «ήρθε» kept about the same time, when there is one. */
  said?: { time: string; word: OccurrenceOverride };
}

/** An arrival's records, and the word about the same time, gone in one write (`undoArrival`): off the screen at once, back together if refused. */
function useRemoveArrival() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const key = transactionKeys.all(userId);
  const without = ({ transactionIds }: UndoVars) => removeWhere<Transaction>((row) => transactionIds.includes(row.id));

  /** Changes this screen's copy of the words; one not loaded yet comes from the account as it is. */
  const editWords = (edit: (words: Record<string, OccurrenceOverride>) => Record<string, OccurrenceOverride>) => {
    const words = queryClient.getQueryData<Record<string, unknown>>(workspaceKeys.all(userId))?.[PLANNER_KEYS.occurrences];
    if (words) keepWorkspaceValue(queryClient, userId, PLANNER_KEYS.occurrences, edit(cleanOverrides(words)));
  };
  const takeBack = ({ said }: UndoVars) => said && editWords((words) => Object.fromEntries(Object.entries(words).filter(([time]) => time !== said.time)));

  return useOnceMutation<void, Error, UndoVars, { transactions: ListSnapshot<Transaction> }>({
    onceBy: ({ transactionIds }) => transactionIds.join("|"),
    mutationFn: ({ transactionIds, said }) => undoArrival(userId, transactionIds, said && { map: PLANNER_KEYS.occurrences, time: said.time }),
    onMutate: async (vars) => {
      takeBack(vars);
      return { transactions: await editList(queryClient, key, without(vars)) };
    },
    onError: (_err, { said }, context) => {
      restoreList(queryClient, context?.transactions);
      // Something said of the same time meanwhile is the newer word.
      if (said) editWords((words) => ({ [said.time]: said.word, ...words }));
    },
    onSuccess: (_void, vars) => {
      // Again: a read answered before the write may have brought them back.
      takeBack(vars);
      confirmList(queryClient, key, without(vars));
    },
  });
}

/**
 * Takes back one time that came (`ArrivalUndo`), so it is due again: its records with the word about it, or, when only a word
 * settled it, the word.
 */
export function useUndoArrival(overrides: Record<string, OccurrenceOverride>, setOverride: (key: string, value: OccurrenceOverride | undefined) => void) {
  const { t } = useTranslation();
  const removeArrival = useRemoveArrival();
  // With records it waits for the server (online only), 7 s at most (`answerOrLetGo`); a failure leaves the time «ήρθε» and says
  // so. `close` lets the sheet that asked go: once it went, or at 7 s, with the answer as a toast when it comes.
  return ({ key, transactionIds }: ArrivalUndo, close: () => void) => {
    const word = key ? overrides[key] : undefined;
    const said = key && word?.state === "received" ? { time: key, word } : undefined;
    return answerOrLetGo(async () => (transactionIds.length > 0 ? removeArrival.mutateAsync({ transactionIds, said }) : said && setOverride(said.time, undefined)), {
      records: transactionIds.map((id) => ["transactions", id] as const),
      close,
      succeeded: () => toast.success(t("toasts.arrivalUndone")),
      failed: () => toast.error(t("incomes.card.undoFailed")),
    });
  };
}
