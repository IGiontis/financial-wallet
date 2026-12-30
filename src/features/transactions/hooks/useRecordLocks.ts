import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../shared/hooks/useAuth";
import { getDebtPayments, getDebts } from "../../../firebase/firestore";
import { computeDebtStatus } from "../../debts/debtsUtils";
import { debtKeys } from "../../debts/useDebts";
import { investmentKeys } from "../../budget/investmentKeys";
import { useTransactions } from "./useTransactions";
import { coveredExpenseIndex, mayBeCovered, recordLock, type RecordLock } from "../linkedRecords";
import type { DebtWithStatus, InvestmentGoal, Transaction } from "../../../shared/types/IndexTypes";

export interface LockState {
  lock: RecordLock | undefined;
  /** A plain expense whose debts aren't in yet: whether it is covered isn't known. */
  pending: boolean;
}

/**
 * Which records on the Transactions page are half of a linked set (`recordLock`). Usually no read: the debts are the shared list, as
 * old as it is (a covered debt is written only from screens that update it), read only when `fetch` asks and nothing has loaded
 * them since the last return to the app (`refreshOnReturn`). The goals — names, for debts that don't name their expense, and
 * whether one is open — come from the cache alone.
 */
export function useRecordLocks(fetch: boolean) {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";
  const debts = useQuery<DebtWithStatus[]>({
    queryKey: debtKeys.all(userId),
    enabled: fetch && !!userId,
    staleTime: Infinity,
    // The same read as `useDebts`, under the same key.
    queryFn: async () => {
      const [list, payments] = await Promise.all([getDebts(userId), getDebtPayments(userId)]);
      return list.map((debt) => computeDebtStatus(debt, payments));
    },
  });
  // Read from the cache without observing the query: an observer with no way to fetch would turn every refetch of the goals into a
  // "No queryFn" error and raise the «δεν φόρτωσαν» bar for nothing.
  const client = useQueryClient();
  const goalsKey = investmentKeys.goals(userId);
  const goalsData = useSyncExternalStore(
    useCallback((onChange: () => void) => client.getQueryCache().subscribe(onChange), [client]),
    () => client.getQueryData<InvestmentGoal[]>(goalsKey),
  );
  const { data: transactions } = useTransactions();

  const covered = useMemo(() => coveredExpenseIndex(debts.data ?? [], transactions ?? [], goalsData ?? []), [debts.data, transactions, goalsData]);
  const known = !!debts.data || debts.isError;

  return useCallback(
    (tx: Transaction): LockState => ({ lock: recordLock(tx, covered, debts.data, goalsData), pending: !known && mayBeCovered(tx) }),
    [covered, debts.data, goalsData, known],
  );
}
