import type { QueryClient } from "@tanstack/react-query";
import { holdKey, isWaiting, keepWorkspaceValue, whenLate, workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
import type { Transaction } from "../../shared/types/IndexTypes";
import { ACCOUNTS_KEY, CHECK_INS_KEY, cleanAccounts, withCounted, withLateReading, type BalanceCheckIn, type CountedChange } from "./accountsUtils";

/** A reading that comes late needs the records, to say what a card nobody read in it held. */
export const joinLateReadings = (transactionsKey: (userId: string) => readonly unknown[]) =>
  whenLate(CHECK_INS_KEY, {
    join: (queryClient, userId, workspace) => {
      const transactions = queryClient.getQueryData<Transaction[]>(transactionsKey(userId));
      return transactions && ((list, entry) => withLateReading(list as BalanceCheckIn[], entry as BalanceCheckIn, cleanAccounts(workspace[ACCOUNTS_KEY]), transactions));
    },
    refresh: (queryClient, userId) => queryClient.refetchQueries({ queryKey: transactionsKey(userId) }),
  });

const held = (queryClient: QueryClient, userId: string) =>
  queryClient.getQueryData<Record<string, unknown>>(workspaceKeys.all(userId))?.[CHECK_INS_KEY] as BalanceCheckIn[] | undefined;

/** The corrected readings on screen with the corrected record, before the server has either. Hands back what `settleReadings` needs. */
export function showReadings(queryClient: QueryClient, userId: string, counted: CountedChange | undefined) {
  const before = held(queryClient, userId);
  if (!counted || !Array.isArray(before)) return undefined;
  const shown = withCounted(counted, before);
  if (shown === before) return undefined;
  keepWorkspaceValue(queryClient, userId, CHECK_INS_KEY, shown);
  holdKey(CHECK_INS_KEY, true);
  // As the cache holds it: it may keep parts of the old list, and hand back another object.
  return { before, shown: held(queryClient, userId) };
}

/**
 * The save has answered: the readings as it `wrote` them (another device's among them), or, refused, as they were. A reading
 * taken here meanwhile, or one still waiting to go up (it carries the correction itself), is left alone.
 */
export function settleReadings(queryClient: QueryClient, userId: string, preview: ReturnType<typeof showReadings>, wrote: BalanceCheckIn[] | undefined) {
  if (preview) holdKey(CHECK_INS_KEY, false);
  if (preview && held(queryClient, userId) !== preview.shown) return;
  if (wrote && isWaiting(userId, CHECK_INS_KEY)) return;
  const now = wrote ?? preview?.before;
  if (now) keepWorkspaceValue(queryClient, userId, CHECK_INS_KEY, now);
}
