import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hashKey, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { getUser, saveWorkspaceValue } from "../../firebase/firestore";
import { exchangeRateKeys } from "./useCurrencyConverter";
import { isDemo, onDemoReseed } from "../../demo/demoMode";
import { deviceOwner } from "../../lib/sessionHint";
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

/** How long the account's own copy is waited for before a change goes up from this device's copy instead. */
export const ACCOUNT_COPY_MS = 3000;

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

/** Exactly the same value; the order of an object's fields is not part of it, as the server hands them back in its own. */
const same = (a: unknown, b: unknown) => hashKey([a]) === hashKey([b]);

/** A change as a function of the value before it. */
type Change = (previous: unknown) => unknown;
/** Changes in the order made. `null`: a plain value is among them, so they need no other copy: the value on this device is the answer. */
type Changes = Change[] | null;
const together = (first: Changes, then: Changes): Changes => first && then && [...first, ...then];

/** What one key has waiting to be sent. Outside React: every screen that uses the key adds to the same one, and it outlives them. */
interface Waiting {
  id: string;
  userId: string;
  key: string;
  queryClient: QueryClient;
  changes: Changes;
  /** Whose the device was when it was changed (`deviceOwner`). */
  owner: string | null;
  /** The value on this device with all of them in: what goes when the account's copy cannot be had. */
  value: unknown;
  lastChange: number;
  timer?: ReturnType<typeof setTimeout>;
  /** The account's copy is on its way, and will take whatever is added until it comes. */
  asking?: boolean;
}
const waiting = new Map<string, Waiting>();
const idOf = (userId: string, key: string) => `${userId}/${key}`;
const heldWorkspace = (queryClient: QueryClient, userId: string) => queryClient.getQueryData<Record<string, unknown>>(workspaceKeys.all(userId));

/** Changes the account refused: made again with the key's next one, which is sent even when the value looks unchanged. */
const refused = new Map<string, Changes>();
const refusedOf = (id: string): Changes => (refused.has(id) ? refused.get(id)! : []);

/**
 * Forgets every copy this module keeps of the demo's workspace once its account is made again (`demo/demoSession`): keys the
 * new account does not set would otherwise go on showing, or saving, what the visitor had before.
 */
export function resetWorkspaceDeviceCache() {
  demoCache.clear();
  writtenAt.clear();
  refused.clear();
  for (const { timer } of waiting.values()) clearTimeout(timer);
  waiting.clear();
}
onDemoReseed(resetWorkspaceDeviceCache);

/** The last read of an account's copy still on its way, and when it was asked for. */
let copy: { userId: string; askedAt: number; answer: Promise<Record<string, unknown> | undefined> } | undefined;

/**
 * The account's own workspace, asked of the server after `since`: one read for the keys changed together, never an answer
 * asked for before the change. Undefined when it cannot be had in time.
 */
function accountCopy(userId: string, since: number) {
  if (copy?.userId === userId && copy.askedAt >= since) return copy.answer;
  let limit: ReturnType<typeof setTimeout>;
  const tooLate = new Promise<undefined>((resolve) => (limit = setTimeout(() => resolve(undefined), ACCOUNT_COPY_MS)));
  const answer = Promise.race([getUser(userId, true), tooLate])
    .then((user) => user?.workspace)
    .catch(() => undefined)
    .finally(() => {
      clearTimeout(limit);
      if (copy?.answer === answer) copy = undefined;
    });
  copy = { userId, askedAt: Date.now(), answer };
  return answer;
}

const letGo = ({ id, timer }: Waiting) => {
  clearTimeout(timer);
  waiting.delete(id);
};

/** Signed out, or someone else signed in, since the change: nothing of that account may be written any more, here or there. */
const accountLeft = ({ owner }: Waiting) => !isDemo() && owner !== deviceOwner();

/** Writes the value and takes the key off the waiting ones. Offline the write is queued and never fails here; a refusal is said. */
function write(entry: Waiting, value: unknown) {
  const { id, userId, key, changes } = entry;
  letGo(entry);
  if (accountLeft(entry)) return;
  // A read of the workspace asked for before this does not know of it.
  writtenAt.set(key, Date.now());
  Promise.resolve(saveWorkspaceValue(userId, key, value)).then(
    () => refused.delete(id),
    () => {
      const next = waiting.get(id);
      if (next) next.changes = together(changes, next.changes);
      else refused.set(id, together(refusedOf(id), changes));
      toast.error(i18n.t("toasts.settingNotSaved"));
    },
  );
}

/**
 * Sends what a key has waiting. Changes given as functions are made again on the account's own copy, so what another device wrote
 * meanwhile stays; with no connection, no answer in time or nothing stored yet, this device's value goes whole.
 */
async function send(entry: Waiting) {
  clearTimeout(entry.timer);
  if (!entry.changes || navigator.onLine === false) return write(entry, entry.value);
  if (entry.asking) return;
  entry.asking = true;
  const { id, userId, key, queryClient } = entry;
  const account = await accountCopy(userId, entry.lastChange);
  // Sent whole meanwhile (the page was hidden, a plain value came), or the demo's account was made again.
  if (waiting.get(id) !== entry) return;
  if (accountLeft(entry)) return letGo(entry);

  const stored = account?.[key] ?? undefined;
  if (!entry.changes || stored === undefined) return write(entry, entry.value);
  let merged: unknown;
  try {
    merged = entry.changes.reduce((value: unknown, change) => change(value), stored);
  } catch {
    // Something stored that no change can be made on: replaced, as a whole write does.
    return write(entry, entry.value);
  }
  if (!same(merged, heldWorkspace(queryClient, userId)?.[key])) keepWorkspaceValue(queryClient, userId, key, merged);
  if (same(merged, stored)) letGo(entry);
  else write(entry, merged);
}

/** The page is going, or the account is being signed out of: everything waiting is sent now, whole, with no read to wait for. */
export function sendWorkspaceNow() {
  for (const entry of [...waiting.values()]) write(entry, entry.value);
}
window.addEventListener("pagehide", sendWorkspaceNow);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") sendWorkspaceNow();
});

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
      // On screen the account's value takes the place of one it had refused: that change is over.
      for (const key of Object.keys(remote)) if ((writtenAt.get(key) ?? 0) < startedAt) refused.delete(idOf(userId, key));
      for (const [key, at] of writtenAt) {
        if (at < startedAt) continue;
        const pending = readCache<unknown>(key);
        if (pending !== undefined) merged[key] = pending;
      }
      for (const entry of waiting.values()) if (entry.userId === userId) merged[entry.key] = entry.value;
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
 *
 * A list or a map is changed with a function, by id: it is made again on the account's own copy when it is sent (one read), so it
 * must not lean on what this screen holds, nor make an id, a date or a random number inside. A plain value replaces what is
 * there, with no read: for single settings.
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

  // Leaving the screen sends what is waiting without the pause: cancelled, the edit would stay on this device only.
  useEffect(
    () => () => {
      const entry = waiting.get(idOf(userId, key));
      if (entry) void send(entry);
    },
    [userId, key],
  );

  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      const id = idOf(userId, key);
      const held = heldWorkspace(queryClient, userId);
      const previous = (held?.[key] as T) ?? readCache<T>(key) ?? initial;
      const resolved = next instanceof Function ? next(previous) : next;

      // The account already holds exactly this value: nothing to write. A value whose last write was refused is sent again,
      // though it looks the same.
      if (held && key in held && !refused.has(id) && same(held[key], resolved)) return;

      // The screen and this device change now; the account catches up once the
      // typing, or the dragging, stops.
      keepWorkspaceValue(queryClient, userId, key, resolved);

      if (!userId) return;
      const entry: Waiting = waiting.get(id) ?? { id, userId, key, queryClient, changes: refusedOf(id), owner: deviceOwner(), value: resolved, lastChange: 0 };
      refused.delete(id);
      waiting.set(id, entry);
      entry.changes = together(entry.changes, next instanceof Function ? [next as Change] : null);
      entry.value = resolved;
      entry.lastChange = Date.now();
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => void send(entry), SETTLE_MS);
    },
    [key, userId, initial, queryClient],
  );

  return [value, update];
}
