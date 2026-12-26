import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { useMutation, type MutateOptions, type UseMutationOptions, type UseMutationResult } from "@tanstack/react-query";

/**
 * The one way the app declares a write: `useMutation` with a guard, because the live rules refuse a delete of a missing document
 * and fail the whole batch. While the first is in flight, `mutate` drops a same action and `mutateAsync` returns its promise.
 * `onceBy` says what is the same: for a delete / online-only change the record (`(id) => id`); for an optimistic save
 * `sameCall`, the very same vars object — two saves with equal figures are two records and must both land.
 */
export type OnceMutationOptions<TData, TError, TVars, TCtx> = UseMutationOptions<TData, TError, TVars, TCtx> & {
  onceBy: (vars: TVars) => unknown;
  /**
   * «No change, no Save» one layer down: true when this update would write exactly what is stored (`sameAsStored`). Then
   * NOTHING runs — a write would still bump `updatedAt` and travel to every device by the delta sync — and the call resolves
   * with `undefined`.
   */
  unchangedWhen?: (vars: TVars) => boolean;
};

/** `onceBy` for an optimistic save: only the very same vars object is a repeat. */
export const sameCall = <T,>(vars: T): unknown => vars;

export function useOnceMutation<TData = unknown, TError = Error, TVars = void, TCtx = unknown>(
  options: OnceMutationOptions<TData, TError, TVars, TCtx>,
): UseMutationResult<TData, TError, TVars, TCtx> {
  const { onceBy, unchangedWhen, ...rest } = options;
  const mutation = useMutation<TData, TError, TVars, TCtx>(rest);
  const running = useRef(new Map<unknown, Promise<TData>>());
  // The latest `onceBy` / `unchangedWhen`, read when a call is made (always after a commit).
  const keyOf = useRef(onceBy);
  const unchangedOf = useRef(unchangedWhen);
  useLayoutEffect(() => {
    keyOf.current = onceBy;
    unchangedOf.current = unchangedWhen;
  });
  const start = mutation.mutateAsync;

  const mutateAsync = useCallback(
    (vars: TVars, callbacks?: MutateOptions<TData, TError, TVars, TCtx>): Promise<TData> => {
      if (unchangedOf.current?.(vars)) return Promise.resolve(undefined as TData);
      const key = keyOf.current(vars);
      const already = running.current.get(key);
      if (already) return already;
      const call = start(vars, callbacks).finally(() => {
        if (running.current.get(key) === call) running.current.delete(key);
      });
      running.current.set(key, call);
      return call;
    },
    [start],
  );

  const mutate = useCallback(
    (vars: TVars, callbacks?: MutateOptions<TData, TError, TVars, TCtx>) => {
      // As TanStack's own `mutate`: the error is the callbacks' and the
      // mutation's `onError`'s to report, not an unhandled rejection.
      mutateAsync(vars, callbacks).catch(() => undefined);
    },
    [mutateAsync],
  );

  return useMemo(() => ({ ...mutation, mutate, mutateAsync }) as UseMutationResult<TData, TError, TVars, TCtx>, [mutation, mutate, mutateAsync]);
}
