import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { getUser, saveWorkspaceValue } from "../../firebase/firestore";
import { exchangeRateKeys } from "./useCurrencyConverter";
import { isDemo, onDemoReseed } from "../../demo/demoMode";
import { deviceOwner } from "../../lib/sessionHint";
import { withinLimit } from "../../lib/withinLimit";
import { reportAppError } from "../../lib/errorReport";
import { laidOn, same, type LateAdd } from "../utils/lateChange";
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

/** How old the read of the user's document at start-up may be and still be shared. */
const SHARED_READ_MS = 2000;

/** How long one read of the account's own copy may take before it is asked again. */
export const ACCOUNT_COPY_MS = 15_000;

/** The account not reached: asked again after this, twice as long each time, up to the second. A connection that returns asks at once. */
export const ASK_AGAIN_MS = 5000;
const ASK_AGAIN_MAX_MS = 5 * 60_000;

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

/** A change as a function of the value before it; a late one may need the rest of the account's workspace too (`whenLate`). */
type Change = (previous: unknown, workspace: Record<string, unknown>) => unknown;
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
  /** The value on this device before the first of them, and with all of them in. */
  base: unknown;
  value: unknown;
  lastChange: number;
  /** Reads of the account's copy that brought none, since the last change or the last connection. */
  tries: number;
  /** `base` and `value` are on the device's disk (`LATE_KEY`): the change can wait for a connection, even with the app closed. */
  onDisk: boolean;
  /** It has waited for a connection, or since an earlier opening: another device may have written much since, so it never goes whole. */
  late?: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** The account's copy is on its way, and will take whatever is added until it comes. */
  asking?: boolean;
}
const waiting = new Map<string, Waiting>();
const idOf = (userId: string, key: string) => `${userId}/${key}`;
const heldWorkspace = (queryClient: QueryClient, userId: string) => queryClient.getQueryData<Record<string, unknown>>(workspaceKeys.all(userId));

/** The accounts whose own copy has come: before it, what the query holds is only what was changed here, and says nothing of the other keys. */
const accountsRead = new Set<string>();

/** Changes the account refused: made again with the key's next one, which is sent even when the value looks unchanged. */
const refused = new Map<string, Pick<Waiting, "changes" | "base">>();

/** Under this key, on the device: the changes of lists and maps not sent yet, each key's value before them and after. */
export const LATE_KEY = "workspace-late";
type Late = Record<string, { base?: unknown; value: unknown }>;
const readLate = (): Late => (isDemo() ? {} : (parseRaw<Late>(readRaw(LATE_KEY)) ?? {}));

function writeLate(key: string, late: Late[string] | undefined): boolean {
  if (isDemo()) return false;
  const all = readLate();
  if (!late && !(key in all)) return true;
  if (late) all[key] = late;
  else delete all[key];
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(LATE_KEY);
    else localStorage.setItem(LATE_KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

/** The entry's change on the disk, as it stands; a plain value waits for nothing, so it has no place there. */
const toDisk = (entry: Waiting) => {
  entry.onDisk = writeLate(entry.key, entry.changes ? { base: entry.base, value: entry.value } : undefined) && entry.changes !== null;
};

/** A list that is read together with records of its own. */
interface LateJoin {
  /** What a late entry does beyond standing last. Undefined: the records have not come yet. */
  join: (queryClient: QueryClient, userId: string, account: Record<string, unknown>) => LateAdd | undefined;
  /** Asks for the records again: beside a newer list, older ones say money is missing. */
  refresh: (queryClient: QueryClient, userId: string) => Promise<unknown>;
}
const lateJoins = new Map<string, LateJoin>();
export const whenLate = (key: string, join: LateJoin) => void lateJoins.set(key, join);

/** The lists of an account's copy that are newer than those on screen bring their records with them. */
function refreshRecords(queryClient: QueryClient, userId: string, account: Record<string, unknown>) {
  const held = heldWorkspace(queryClient, userId);
  for (const [key, { refresh }] of lateJoins) if (held && key in held && !waiting.has(idOf(userId, key)) && !same(held[key], account[key])) void refresh(queryClient, userId);
}

/** A key's late changes as one: what the device's value has different, laid on the account's. */
const asOne = ({ key, userId, queryClient, base, value }: Pick<Waiting, "key" | "userId" | "queryClient" | "base" | "value">): Changes => [
  (stored, workspace) => laidOn(stored, base, value, lateJoins.get(key)?.join(queryClient, userId, workspace)),
];
/** How many times a late change is put off for what its list needs, before it goes without. */
const WAITS_FOR_JOIN = 3;

/** What an earlier opening of the app left unsent, waiting again. */
function wake(queryClient: QueryClient, userId: string) {
  for (const [key, { base, value }] of Object.entries(readLate())) {
    const id = idOf(userId, key);
    if (waiting.has(id)) continue;
    const entry: Waiting = { id, userId, key, queryClient, changes: asOne({ key, userId, queryClient, base, value }), base, value, owner: deviceOwner(), lastChange: Date.now(), tries: 0, onDisk: true, late: true };
    entry.timer = setTimeout(() => void send(entry), SETTLE_MS);
    waiting.set(id, entry);
  }
}

/**
 * Forgets every copy this module keeps of the demo's workspace once its account is made again (`demo/demoSession`): keys the
 * new account does not set would otherwise go on showing, or saving, what the visitor had before.
 */
export function resetWorkspaceDeviceCache() {
  demoCache.clear();
  writtenAt.clear();
  refused.clear();
  accountsRead.clear();
  onHold.clear();
  for (const { timer } of waiting.values()) clearTimeout(timer);
  waiting.clear();
}
onDemoReseed(resetWorkspaceDeviceCache);

/** The last read of an account's copy still on its way, and when it was asked for. */
let copy: { userId: string; askedAt: number; answer: Promise<{ workspace: Record<string, unknown>; askedAt: number } | undefined> } | undefined;

/**
 * The account's own workspace, asked of the server after `since`: one read for the keys changed together, never an answer
 * asked for before the change. Undefined when it cannot be had.
 */
function accountCopy(userId: string, since: number) {
  if (copy?.userId === userId && copy.askedAt >= since) return copy.answer;
  const askedAt = Date.now();
  // No answer is not an empty account: put on screen, it would take every other setting off it.
  const asked = getUser(userId, true).then((user) => (user ? { workspace: user.workspace ?? {}, askedAt } : undefined));
  const answer = withinLimit(asked, ACCOUNT_COPY_MS).finally(() => {
    if (copy?.answer === answer) copy = undefined;
  });
  copy = { userId, askedAt, answer };
  return answer;
}

/**
 * The account's workspace as this device shows it: what waits here is made again on it (`base` and `value` with it), and what was
 * written here after it was `askedAt` stays. `asking`: the key it was asked for, whose copy is never older than its changes.
 */
function onAccount(queryClient: QueryClient, userId: string, account: Record<string, unknown>, askedAt: number, asking?: Waiting) {
  accountsRead.add(userId);
  const newer = (key: string) => onHold.has(key) || (writtenAt.get(key) ?? 0) >= askedAt;
  const held = heldWorkspace(queryClient, userId);
  const shown = { ...account };
  for (const key of writtenAt.keys()) {
    // The screen's before the disk's, which may have been full.
    const here = newer(key) ? (held?.[key] ?? readCache<unknown>(key)) : undefined;
    if (here !== undefined) shown[key] = here;
  }
  // Those that need the rest of the workspace come after it.
  for (const entry of [...waiting.values()].filter((one) => one.userId === userId).sort((a, b) => Number(lateJoins.has(a.key)) - Number(lateJoins.has(b.key)))) {
    const { key, changes } = entry;
    const stored = account[key] ?? undefined;
    if (changes && stored !== undefined && (entry === asking || !newer(key))) {
      try {
        Object.assign(entry, { base: stored, value: changes.reduce((value: unknown, change) => change(value, shown), stored) });
        toDisk(entry);
      } catch {
        // Something stored that no change can be made on: this device's value stands.
      }
    }
    shown[key] = entry.value;
  }
  return shown;
}

const letGo = ({ id, timer }: Waiting) => {
  clearTimeout(timer);
  waiting.delete(id);
};

/** Signed out, or someone else signed in, since the change: nothing of that account may be written any more, here or there. */
const accountLeft = ({ owner }: Waiting) => !isDemo() && owner !== deviceOwner();

/** Writes the value and takes the key off the waiting ones. Offline the write is queued and never fails here; a refusal is said. */
function write(entry: Waiting, value: unknown) {
  const { id, userId, key, changes, base } = entry;
  letGo(entry);
  if (accountLeft(entry)) return;
  writeLate(key, undefined);
  // A read of the workspace asked for before this does not know of it.
  writtenAt.set(key, Date.now());
  Promise.resolve(saveWorkspaceValue(userId, key, value)).then(
    () => refused.delete(id),
    () => {
      const next = waiting.get(id);
      if (next) {
        Object.assign(next, { changes: together(changes, next.changes), base });
        toDisk(next);
      } else refused.set(id, { changes: together(refused.get(id)?.changes ?? [], changes), base });
      toast.error(i18n.t("toasts.settingNotSaved"));
    },
  );
}

const offline = () => navigator.onLine === false;

/** Resolves once no save of this app is on its way. */
const savesAnswered = (queryClient: QueryClient) =>
  new Promise<void>((answered) => {
    const check = () => queryClient.isMutating() === 0 && (stop(), answered());
    const stop = queryClient.getMutationCache().subscribe(check);
    check();
  });

/**
 * Sends what a key has waiting. Changes given as functions are made again on the account's own copy, so what another device wrote
 * meanwhile stays; until that copy can be had they wait, on the device. With nothing stored yet, this device's value goes whole.
 */
async function send(entry: Waiting) {
  clearTimeout(entry.timer);
  // Nowhere on the device to keep it: Firestore's queue takes the whole value.
  if (!entry.changes || (!entry.onDisk && offline())) return write(entry, entry.value);
  if (entry.asking) return;
  if (offline()) return asLate(entry);
  const { id, userId, key, queryClient } = entry;
  const records = entry.late ? lateJoins.get(key) : undefined;
  if (records && !records.join(queryClient, userId, {}) && entry.tries < WAITS_FOR_JOIN) return askAgain(entry);
  entry.asking = true;
  if (records) {
    // The query library hears of the connection after this does, and asks nothing until then.
    await new Promise((heard) => setTimeout(heard, 0));
    // A save on its way may be refused, and what it changed here with it.
    await withinLimit(savesAnswered(queryClient), ACCOUNT_COPY_MS);
    await withinLimit(records.refresh(queryClient, userId), ACCOUNT_COPY_MS);
  }
  const account = await accountCopy(userId, entry.lastChange);
  entry.asking = false;
  // Sent whole meanwhile (the page was hidden, a plain value came), or the demo's account was made again.
  if (waiting.get(id) !== entry) return;
  if (accountLeft(entry)) return letGo(entry);
  if (!entry.changes) return write(entry, entry.value);
  if (!account) return entry.onDisk ? askAgain(entry) : write(entry, entry.value);

  // The whole of the account's copy goes on screen, not this key alone: it is here, and the lists belong together.
  refreshRecords(queryClient, userId, account.workspace);
  queryClient.setQueryData(workspaceKeys.all(userId), onAccount(queryClient, userId, account.workspace, account.askedAt, entry));
  if (!same(entry.value, account.workspace[key] ?? undefined)) {
    writeCache(key, entry.value);
    return write(entry, entry.value);
  }
  letGo(entry);
  writeCache(key, entry.value);
  writeLate(key, undefined);
}

/** Not sent when it was made: a list that has something to say about that takes its changes as one, by `whenLate`. */
const asLate = (entry: Waiting) => {
  entry.late = true;
  if (entry.changes && lateJoins.has(entry.key)) entry.changes = asOne(entry);
};

function askAgain(entry: Waiting) {
  asLate(entry);
  entry.timer = setTimeout(() => void send(entry), Math.min(ASK_AGAIN_MS * 2 ** entry.tries, ASK_AGAIN_MAX_MS));
  entry.tries += 1;
}

/** The connection is back, or the app is in front again: whatever could not be sent is tried now. */
function sendLate() {
  for (const entry of [...waiting.values()]) {
    if (!entry.tries && !entry.onDisk) continue;
    entry.tries = 0;
    if (entry.onDisk && !entry.asking) entry.late = true;
    void send(entry);
  }
}
window.addEventListener("online", sendLate);

/**
 * The page is going: everything waiting is sent now, whole, with no read to wait for. A change of a list that has waited already,
 * or has no connection, stays on the device instead, for the next opening. `leaving`: signed out, where the device keeps nothing, so all of it goes.
 */
export function sendWorkspaceNow({ leaving = false } = {}) {
  for (const entry of [...waiting.values()]) if (leaving || !entry.onDisk || !(entry.late || offline() || entry.tries > 0)) write(entry, entry.value);
}
window.addEventListener("pagehide", () => sendWorkspaceNow());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") sendWorkspaceNow();
  else sendLate();
});

/** Whether a change of this key has not reached the account yet. */
export const isWaiting = (userId: string, key: string) => waiting.has(idOf(userId, key));

function keepOnDevice(queryClient: QueryClient, userId: string, key: string, value: unknown) {
  writeCache(key, value);
  writtenAt.set(key, Date.now());
  queryClient.setQueryData<Record<string, unknown>>(workspaceKeys.all(userId), (old) => ({ ...(old ?? {}), [key]: value }));
}

/** Keys whose value here is a save's still on its way: no copy of the account takes their place on screen. */
const onHold = new Set<string>();
export const holdKey = (key: string, hold: boolean) => void (hold ? onHold.add(key) : onHold.delete(key));

/**
 * A value on screen and on this device, with no write of its own: the account gets it from whoever calls. Changes still waiting
 * carry it too, or they would go up without it.
 */
export function keepWorkspaceValue(queryClient: QueryClient, userId: string, key: string, value: unknown) {
  keepOnDevice(queryClient, userId, key, value);
  const entry = waiting.get(idOf(userId, key));
  if (!entry) return;
  entry.value = value;
  if (entry.changes) entry.changes = asOne(entry);
  toDisk(entry);
}

/** The account's workspace with what this device has not sent yet on it. */
export const withWaiting = (userId: string, workspace: Record<string, unknown> | undefined): Record<string, unknown> => ({
  ...workspace,
  ...Object.fromEntries([...waiting.values()].filter((entry) => entry.userId === userId).map(({ key, value }) => [key, value])),
});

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
      wake(queryClient, userId);
      // The document the profile and currency read, under their key, so the read at start-up is shared. Only an answer from the
      // last two seconds is reused, and none when something was written here since: it could predate that write.
      const written = [...writtenAt.values()].some((at) => at >= startedAt - SHARED_READ_MS);
      const user = await queryClient.fetchQuery({ queryKey: exchangeRateKeys.user(userId), queryFn: () => getUser(userId), staleTime: written ? 0 : SHARED_READ_MS });
      const remote = user?.workspace ?? {};

      // On screen the account's value takes the place of one it had refused: that change is over.
      for (const key of Object.keys(remote)) if ((writtenAt.get(key) ?? 0) < startedAt) refused.delete(idOf(userId, key));
      refreshRecords(queryClient, userId, remote);
      return onAccount(queryClient, userId, remote, startedAt);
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
    if (!isSuccess || !workspace || !userId || pushed.current || !accountsRead.has(userId)) return;
    if (key in workspace) return;
    // A write of its own already carries the value up; this is only for the
    // device that arrives with a plan and never touches it.
    if (writtenAt.has(key)) return;

    const cached = readCache<T>(key);
    if (cached === undefined) return;

    pushed.current = true;
    // Refused, it stays on this device, and the next start sends it again.
    saveWorkspaceValue(userId, key, cached).catch(reportAppError);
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
      keepOnDevice(queryClient, userId, key, resolved);

      if (!userId) return;
      if (!isDemo()) wake(queryClient, userId);
      const entry: Waiting = waiting.get(id) ?? { id, userId, key, queryClient, changes: [], base: previous, ...refused.get(id), owner: deviceOwner(), value: resolved, lastChange: 0, tries: 0, onDisk: false };
      refused.delete(id);
      waiting.set(id, entry);
      entry.changes = together(entry.changes, next instanceof Function ? [(before) => next(before as T)] : null);
      entry.value = resolved;
      entry.lastChange = Date.now();
      toDisk(entry);
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => void send(entry), SETTLE_MS);
    },
    [key, userId, initial, queryClient],
  );

  return [value, update];
}
