import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { getUser, saveWorkspaceValue } from "../../firebase/firestore";
import { exchangeRateKeys } from "./useCurrencyConverter";
import { isDemo, onDemoReseed } from "../../demo/demoMode";
import { toast } from "react-toastify";
import i18n from "../../i18n";

// The planner's own state, kept with the account so every device shares it. localStorage is the cache: the first paint and
// the offline read come from it, and it is pushed up when this device has a plan and the account has none.

export const workspaceKeys = {
  all: (userId: string) => ["workspace", userId] as const,
};

/** How long to wait after the last change before writing. Dragging a slider
 *  fires sixty times a second; the account does not need to hear about each. */
const SETTLE_MS = 700;

/**
 * The demo's stand-in for localStorage, in memory: nothing of its made-up account may be left on the device, least of all
 * under the keys a real account's plan is cached by.
 */
const demoCache = new Map<string, string>();

const readRaw = (key: string): string | null => {
  if (isDemo()) return demoCache.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const parseRaw = <T,>(raw: string | null): T | undefined => {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
};

const readCache = <T,>(key: string): T | undefined => parseRaw<T>(readRaw(key));

const writeCache = (key: string, value: unknown) => {
  if (isDemo()) {
    demoCache.set(key, JSON.stringify(value));
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full or blocked store is not a reason to lose the edit — the account
    // copy is the one that matters, and it is already on its way.
  }
};

/**
 * When each key was last written on this device: a read already in flight cannot know of a later edit, so its answer must
 * not undo one. Outside React, because two screens share it.
 */
const writtenAt = new Map<string, number>();

/** Keys whose last write the account refused: the next set sends again even when the value looks unchanged. */
const refused = new Set<string>();

/** Bumped when the demo's account is made afresh: a save still waiting would write the old account's value into the new one, so it is dropped. */
let generation = 0;

/**
 * Forgets every copy this module keeps of the demo's workspace once its account is made again (`demo/demoSession`): keys the
 * new account does not set would otherwise go on showing, or saving, what the visitor had before.
 */
export function resetWorkspaceDeviceCache() {
  demoCache.clear();
  writtenAt.clear();
  refused.clear();
  generation += 1;
}
onDemoReseed(resetWorkspaceDeviceCache);

/** A value on screen and on this device, with no write of its own: the account gets it from whoever calls. */
export function keepWorkspaceValue(queryClient: QueryClient, userId: string, key: string, value: unknown) {
  writeCache(key, value);
  writtenAt.set(key, Date.now());
  queryClient.setQueryData<Record<string, unknown>>(workspaceKeys.all(userId), (old) => ({ ...(old ?? {}), [key]: value }));
}

/** The whole workspace object for the signed-in user. */
export function useWorkspace() {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";
  const queryClient = useQueryClient();

  return useQuery<Record<string, unknown>>({
    queryKey: workspaceKeys.all(userId),
    enabled: !!userId,
    // Read rarely: it changes only when this user changes it, and every change
    // is written into this cache before it is sent.
    staleTime: 1000 * 60 * 30,
    queryFn: async () => {
      const startedAt = Date.now();
      // The document the profile and currency read, under their key, so the read at start-up is shared. Only an answer from the
      // last two seconds is reused: an older one could predate a workspace write the merge below does not cover.
      const user = await queryClient.fetchQuery({ queryKey: exchangeRateKeys.user(userId), queryFn: () => getUser(userId), staleTime: 2000 });
      const remote = user?.workspace ?? {};

      // Whatever this device changed while the answer was on its way is newer than the answer.
      const merged: Record<string, unknown> = { ...remote };
      for (const [key, at] of writtenAt) {
        if (at < startedAt) continue;
        const pending = readCache<unknown>(key);
        if (pending !== undefined) merged[key] = pending;
      }
      return merged;
    },
  });
}

/**
 * Whether values read from these keys may only look empty: the account's copy has not come (or its read failed) and this
 * device holds none. For `usePageLoad`: an empty list must not say «nothing here» before anyone has looked.
 */
export function useWorkspaceMissing(...keys: string[]): boolean {
  const { data } = useWorkspace();
  return data === undefined && keys.every((key) => readRaw(key) === null);
}

/**
 * One value out of it, with the shape `useState` has. No local copy: every edit goes into the query cache before it is sent,
 * so the page never shows something different from what is being saved. Until the account's copy arrives (first paint,
 * offline) this device's cache stands in.
 */
export function useWorkspaceSetting<T>(key: string, initial: T): [T, (value: T | ((previous: T) => T)) => void] {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";
  const queryClient = useQueryClient();
  const { data: workspace, isSuccess } = useWorkspace();

  const stored = workspace && key in workspace ? (workspace[key] as T) : undefined;

  // The stand-in must be the same object from one render to the next, or whatever waits for the value to settle (the planner's
  // debounced salary) re-renders for ever. So the device's copy is parsed only when its text changes, and the default is the
  // one from the first render.
  const raw = stored === undefined || stored === null ? readRaw(key) : null;
  const cached = useMemo(() => parseRaw<T>(raw), [raw]);
  const [firstInitial] = useState(initial);
  const value = stored ?? cached ?? firstInitial;

  // Nothing in the account yet and something here: this device's plan goes up, once.
  const pushed = useRef(false);
  useEffect(() => {
    if (!isSuccess || !workspace || !userId || pushed.current) return;
    if (key in workspace) return;
    // A write of its own already carries the value up; this is only for the
    // device that arrives with a plan and never touches it.
    if (writtenAt.has(key)) return;

    const cached = readCache<T>(key);
    if (cached === undefined) return;

    pushed.current = true;
    void saveWorkspaceValue(userId, key, cached);
    queryClient.setQueryData<Record<string, unknown>>(workspaceKeys.all(userId), (old) => ({ ...(old ?? {}), [key]: cached }));
  }, [isSuccess, workspace, key, userId, queryClient]);

  // The save waiting for the typing to stop. Sent at once when the screen goes or the page is hidden or closed: cancelled, the
  // edit would stay on this device only, and the next cold start would put the account's old value back.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    const flush = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const send = pending.current;
      pending.current = null;
      send?.();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, []);

  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      const held = queryClient.getQueryData<Record<string, unknown>>(workspaceKeys.all(userId));
      const previous = (held?.[key] as T) ?? readCache<T>(key) ?? initial;
      const resolved = next instanceof Function ? next(previous) : next;

      // The account already holds exactly this value: nothing to write. Exact, not by meaning, as a value may carry a timestamp.
      // A value whose last write was refused is sent again, though it looks the same.
      if (held && key in held && !refused.has(key) && JSON.stringify(held[key]) === JSON.stringify(resolved)) return;

      // The screen and this device change now; the account catches up once the
      // typing, or the dragging, stops.
      keepWorkspaceValue(queryClient, userId, key, resolved);

      if (!userId) return;
      if (timer.current) clearTimeout(timer.current);
      const madeUnder = generation;
      pending.current = () => {
        // Offline the write is queued and never fails here; a refusal is said
        // (the value stays on this device, the account did not take it).
        if (madeUnder === generation)
          Promise.resolve(saveWorkspaceValue(userId, key, resolved)).then(
            () => refused.delete(key),
            () => {
              refused.add(key);
              toast.error(i18n.t("toasts.settingNotSaved"));
            },
          );
      };
      timer.current = setTimeout(() => {
        timer.current = null;
        const send = pending.current;
        pending.current = null;
        send?.();
      }, SETTLE_MS);
    },
    [key, userId, initial, queryClient],
  );

  return [value, update];
}
