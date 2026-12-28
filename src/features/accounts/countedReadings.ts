import type { QueryClient } from "@tanstack/react-query";
import { keepWorkspaceValue, workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
import { CHECK_INS_KEY, withCounted, type BalanceCheckIn, type CountedChange } from "./accountsUtils";

const held = (queryClient: QueryClient, userId: string) =>
  queryClient.getQueryData<Record<string, unknown>>(workspaceKeys.all(userId))?.[CHECK_INS_KEY] as BalanceCheckIn[] | undefined;

/** The corrected readings on screen with the corrected record, before the server has either. Hands back what `settleReadings` needs. */
export function showReadings(queryClient: QueryClient, userId: string, counted: CountedChange | undefined) {
  const before = held(queryClient, userId);
  if (!counted || !Array.isArray(before)) return undefined;
  const shown = withCounted(counted, before);
  if (shown === before) return undefined;
  keepWorkspaceValue(queryClient, userId, CHECK_INS_KEY, shown);
  // As the cache holds it: it may keep parts of the old list, and hand back another object.
  return { before, shown: held(queryClient, userId) };
}

/**
 * The save has answered: the readings as it `wrote` them (another device's among them), or, refused, as they were. A reading
 * taken here meanwhile is left alone.
 */
export function settleReadings(queryClient: QueryClient, userId: string, preview: ReturnType<typeof showReadings>, wrote: BalanceCheckIn[] | undefined) {
  if (preview && held(queryClient, userId) !== preview.shown) return;
  const now = wrote ?? preview?.before;
  if (now) keepWorkspaceValue(queryClient, userId, CHECK_INS_KEY, now);
}
