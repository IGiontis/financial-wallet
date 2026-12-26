import type { UseMutationResult } from "@tanstack/react-query";
import { cleanTextFields } from "./cleanText";
import { markPending, type PendingRef } from "./pendingRecords";

/**
 * Starts a mutation and hands back a promise that is already done: a Firestore write settles only when the server answers, so
 * a dialog awaiting it offline would hang. A rejected write is reported after the dialog has closed, in `onFailure`, off the
 * write's own promise: TanStack drops its per-call callbacks with the dialog. `records` stay pending meanwhile.
 */
export function saveWithoutWaiting<TData, TError, TVars, TCtx>(
  mutation: UseMutationResult<TData, TError, TVars, TCtx>,
  vars: TVars,
  onFailure?: (error: TError) => void,
  records: readonly PendingRef[] = [],
): Promise<void> {
  const release = markPending(records, "save");
  // User text is cleaned here too, so the row put on screen before the write is
  // the one stored: the same names, without stray spaces (`cleanTextFields`).
  let write: Promise<TData>;
  try {
    write = Promise.resolve(mutation.mutateAsync(cleanTextFields(vars)));
  } catch (error) {
    write = Promise.reject(error);
  }
  write.then(release, (error: TError) => {
    release();
    onFailure?.(error);
  });
  return Promise.resolve();
}
