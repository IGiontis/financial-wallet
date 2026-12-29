import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../shared/hooks/useAuth";
import { getUser, updateUser } from "../../../firebase/firestore";
import { exchangeRateKeys } from "../../../shared/hooks/useCurrencyConverter";
import { offeredPayees } from "../../names/payeeNames";
import { addPayee, removePayee, renamePayee } from "../payeeStore";
import { useTransactions } from "./useTransactions";
import type { User } from "../../../shared/types/IndexTypes";

/**
 * The payees: every name a transaction carries, from the list the device already holds, and the hand-kept ones, an array on the
 * user document. That one is already fetched by the currency converter, so sharing its query key adds no reads — only one write
 * per edit.
 */
export function usePayees(): {
  /** What the picker offers, the most used first. */
  payees: string[];
  /** The hand-kept ones. */
  saved: string[];
  /** False until the stored list is known, so an edit can't overwrite nothing. */
  isReady: boolean;
  add: (name: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
} {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  const { data: userData } = useQuery({
    queryKey: exchangeRateKeys.user(userId),
    queryFn: () => getUser(userId),
    enabled: !!userId,
    staleTime: 1000 * 60 * 30,
  });

  // Every edit is the same shape: show the next list at once, persist, and put the old one back if the write fails.
  const commit = useCallback(
    async (next: string[], previous: string[]) => {
      if (!userId || next === previous) return;

      queryClient.setQueryData<User | null>(exchangeRateKeys.user(userId), (old) => (old ? { ...old, savedPayees: next } : old));

      try {
        await updateUser(userId, { savedPayees: next });
      } catch {
        queryClient.setQueryData<User | null>(exchangeRateKeys.user(userId), (old) => (old ? { ...old, savedPayees: previous } : old));
        throw new Error("payee-save-failed");
      }
    },
    [userId, queryClient],
  );

  const { data: records } = useTransactions({ fetch: false });
  const stored = useMemo(() => userData?.savedPayees ?? [], [userData?.savedPayees]);

  const payees = useMemo(() => offeredPayees(stored, records ?? []), [stored, records]);

  const add = useCallback((name: string) => commit(addPayee(stored, name), stored), [commit, stored]);
  const rename = useCallback((from: string, to: string) => commit(renamePayee(stored, from, to), stored), [commit, stored]);
  const remove = useCallback((name: string) => commit(removePayee(stored, name), stored), [commit, stored]);

  return { payees, saved: stored, isReady: !!userData, add, rename, remove };
}
