import { useEffect, useState } from "react";
import { devSkeletonHold } from "../utils/devSkeletonHold";

// A load can hang for minutes: a phone back from the background waiting on a fresh App Check token, a network that drops
// every answer, a read retried by `queryAutoRetry`. So the skeleton shows for `SKELETON_MAX_MS` at most; then the page's
// frame with `PageWaiting` — never an error, "try again" or an empty state that claims there is nothing.

/** The longest a page shows its skeleton — the one place to tune it. */
export const SKELETON_MAX_MS = 8_000;

/**
 * `loading` — nothing to show yet, inside `SKELETON_MAX_MS`: the skeleton; `ready` — everything it needs has an answer
 * (server or cache), a true empty state included; `waiting` — still nothing after that: the frame, with `PageWaiting`.
 */
export type PageLoad = "loading" | "ready" | "waiting";

/** A TanStack query result, or a data hook's own answer (`missing`) when its `data` is always filled. */
type QueryLike = { data?: unknown; missing?: boolean } | null | undefined;

/**
 * Whether any of these queries has nothing to show yet: never answered, or only failed, and nothing cached. Not TanStack's
 * `isLoading`, which turns false the moment a load fails: the page would say «nothing here» for a list never read.
 */
export function noAnswerYet(...queries: QueryLike[]): boolean {
  return queries.some((query) => !!query && (query.missing ?? query.data === undefined));
}

/** The page's loading state, from `missing` (`noAnswerYet`, or a data hook's own). The clock starts when the page opens with something missing. */
export function usePageLoad(missing: boolean, ms: number = SKELETON_MAX_MS): PageLoad {
  const [waitedOut, setWaitedOut] = useState(false);
  useEffect(() => {
    if (!missing || waitedOut) return;
    const timer = setTimeout(() => setWaitedOut(true), ms);
    return () => clearTimeout(timer);
  }, [missing, waitedOut, ms]);
  if (devSkeletonHold() === "page") return "loading";
  if (!missing) return "ready";
  return waitedOut ? "waiting" : "loading";
}
