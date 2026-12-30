import { collection, deleteField, doc, FieldPath, getDoc, getDocs, getDocsFromCache, query, serverTimestamp, Timestamp, updateDoc, where, writeBatch, type DocumentData, type DocumentSnapshot, type QueryDocumentSnapshot } from "./firestoreApi";
import { db } from "./config";
import { reportAppError } from "../lib/errorReport";
import { queuedWritesLanded } from "./queuedWrites";
import { withItsDays } from "./storedDays";
import { countOnServer } from "./serverCount";
import { noteWeeklyRead } from "./weeklyCheck";
import { localDeletePrefix, localGet, localSet } from "../lib/localStore";
import { meterRead } from "../lib/readMeter";
import { COUNT_OVERLAP_FROM, deletesOnTheirWay, expiredLogKeys, logEntries, logKey, mergeChanges, needsFullSync, newestUpdate, overlapFrom, rowsInOverlap, SYNC_VERSION, type SyncState } from "../lib/deltaSync";

// The rules are in `lib/deltaSync.ts`; this part talks to Firestore and the device's store. Asking for changes filters on
// `userId` and `updatedAt`, which needs a composite index per collection: without it Firestore refuses the query, the list is
// read whole, and the changes query is not tried again until the app is reloaded.

const stateKey = (userId: string, name: string) => `sync:${userId}:${name}`;

/** The `code` of the error `syncedList` fails with when, offline, it has no answer at all for a list never read on this device. */
export const NO_ANSWER_YET = "no-answer-yet";

/** How long a list lets this device's queued writes go first. */
const QUEUED_FIRST_MS = 3000;

/** Collections whose changes query was refused for want of an index, this session. */
const noIndex = new Set<string>();

/** The two fields on the user document the sync keeps. */
const LOG_FIELD = "syncDeletes";
const RESET_FIELD = "syncResetAt";

type UserRead = { userId: string; at: number; promise: Promise<DocumentSnapshot<DocumentData>> };

/** The user's document, shared by the lists synced together at start-up so it is read once for all of them. */
let userRead: UserRead | undefined;
/** The app's own read of it (`getUser`), which the lists take when it fits. */
let appRead: UserRead | undefined;

const USER_SHARED_MS = 5000;
const usable = (read: UserRead | undefined, userId: string, now: number): read is UserRead => !!read && read.userId === userId && now - read.at <= USER_SHARED_MS;

/** Lets the lists use a read of the user's document the app makes anyway; the app itself always gets a fresh one. */
export function shareUserRead(userId: string, promise: UserRead["promise"]) {
  appRead = { userId, at: Date.now(), promise };
}

/** After a change to the log or the reset stamp: the next list asks again. */
const forgetUserReads = () => {
  userRead = undefined;
  appRead = undefined;
};

async function readUser(userId: string, now: number) {
  if (usable(appRead, userId, now)) {
    // Failed: read again below.
    const snap = await appRead.promise.catch(() => undefined);
    // Only the server's word: read before a queued delete landed, its log would leave the row on screen.
    if (snap && !snap.metadata?.fromCache && !snap.metadata?.hasPendingWrites) return snap;
  }
  if (!usable(userRead, userId, now)) {
    const promise = getDoc(doc(db, "users", userId));
    // Only the count: whoever waits for the read hears of its failure.
    void promise.then((snap) => meterRead("users (sync)", 1, !!snap.metadata?.fromCache)).catch(() => {});
    userRead = { userId, at: now, promise };
  }
  return userRead.promise;
}

/** Deletes of this session: how many are on their way, and a number that moves when one starts or ends. */
const deletes = { running: 0, turn: 0 };

/** Timestamps become Dates: the store on the device keeps plain values, and every reader takes either. */
function plain(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object" && !(value instanceof Date) && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

const updatedMs = (row: object) => {
  const updatedAt = (row as { updatedAt?: unknown }).updatedAt;
  return updatedAt instanceof Date ? updatedAt.getTime() : 0;
};

const errorCode = (err: unknown) => (err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "");

/**
 * Every document of `name` that belongs to the user. Whole the first time on a device; after that, the device's copy plus what
 * changed on the server since, usually nothing, which costs one read.
 */
export async function syncedList<T extends { id: string }>(name: string, userId: string, now: number = Date.now()): Promise<T[]> {
  return (await listAsStored<T>(name, userId, now)).map((row) => withItsDays(name, row));
}

/** `syncedList` with every date as the server holds it: what the device keeps. */
async function listAsStored<T extends { id: string }>(name: string, userId: string, now: number): Promise<T[]> {
  const toRow = (d: { id: string; data: () => DocumentData }) => ({ id: d.id, ...(plain(d.data()) as object) }) as T;
  // Written on this device and not yet taken by the server, which may refuse it: shown, never kept as the server's word.
  const pending = (d: { metadata?: { hasPendingWrites: boolean } }) => !!d.metadata?.hasPendingWrites;
  const { turn } = deletes;
  const state = await localGet<SyncState<T>>(stateKey(userId, name));
  // The changes query cannot find a document still queued: its `updatedAt` is the server's to give. So the queue goes first, and
  // what has not gone (offline, a slow line) is taken from the device, before the query: answered in between, it is in both.
  const landed = !state || noIndex.has(name) || (navigator.onLine && (await queuedWritesLanded(QUEUED_FIRST_MS)));
  const queued = landed ? [] : await queuedRows(name, userId, toRow);
  // Without it no reset and no log is known, and the list is still read.
  const userSnap = await readUser(userId, now).catch(() => undefined);
  const resetSeen = userSnap?.data()?.[RESET_FIELD];
  const resetAt = !userSnap || userSnap.metadata?.fromCache ? undefined : typeof resetSeen === "number" ? resetSeen : 0;

  const log = (userSnap?.data() as Record<string, unknown> | undefined)?.[LOG_FIELD];

  if (state && !noIndex.has(name)) {
    if (userSnap && !pruned.has(userSnap)) {
      pruned.add(userSnap);
      pruneLog(userId, log, now);
    }

    if (!needsFullSync(state, now, resetAt)) {
      try {
        const merged = (docs: QueryDocumentSnapshot<DocumentData>[]) => mergeChanges(state.rows, docs.map(toRow), logEntries(log), name, updatedMs);
        const worthCounting = landed && rowsInOverlap(state.rows, state.cursor, updatedMs) >= COUNT_OVERLAP_FROM;
        const after = worthCounting ? await changesAfter(name, userId, state.cursor, (docs) => rowsInOverlap(merged(docs.filter((d) => !pending(d))), state.cursor, updatedMs)) : undefined;
        const snap = after ?? (await changesFrom(name, userId, ">", overlapFrom(state.cursor)));
        const rows = merged(snap.docs);
        // Offline the answer came from the device's cache: shown, but not
        // taken as the server's word, so nothing is moved forward.
        if (!snap.metadata.fromCache) {
          const confirmed = snap.docs.filter((d) => !pending(d));
          // With a row waiting, what the server holds of it may be older than the rest: the cursor stays, and it is asked for again.
          const waiting = queued.length > 0 || confirmed.length < snap.docs.length;
          await localSet(stateKey(userId, name), {
            ...state,
            rows: waiting ? merged(confirmed) : rows,
            cursor: waiting ? state.cursor : Math.max(state.cursor, newestUpdate(confirmed.map(toRow), updatedMs)),
            syncedAt: now,
            ...(resetAt === undefined ? {} : { resetAt }),
          } satisfies SyncState<T>);
        }
        if (landed) return rows;
        // Shown only, never kept in the copy: the server may still refuse them.
        const leaving = deletesOnTheirWay(log, name);
        return mergeChanges(rows, queued, [], name, updatedMs).filter((row) => !leaving.has(row.id));
      } catch (err) {
        // No index yet: read it whole, as before. Anything else also falls
        // back to the whole read rather than leaving the screen empty. Told to us: read whole, a list costs hundreds of reads.
        reportAppError(err);
        if (errorCode(err) === "failed-precondition") {
          noIndex.add(name);
          // Firestore's message carries a link that creates the missing index in one click.
          console.warn(`[sync] ${name}: reading only what changed needs an index; until it exists the list is read whole.`, err);
        }
      }
    }
  }

  const whole = query(collection(db, name), where("userId", "==", userId));
  const snap = await getDocs(whole);
  meterRead(`${name} (whole)`, snap.size, snap.metadata.fromCache);
  // Nothing from the server or Firestore's cache: offline, on a device that has never read this list. Not «the list is empty»
  // (`.claude/rules/ui.md` rule 6). The device's copy speaks if there is one; otherwise the read fails and is tried again when
  // the connection returns (`queryAutoRetry`), while the page says it is waiting (`usePageLoad`).
  if (snap.metadata.fromCache && snap.empty) {
    if (state) return state.rows;
    throw Object.assign(new Error(`[sync] ${name}: no answer yet — offline, and never read on this device.`), { code: NO_ANSWER_YET });
  }
  const rows = snap.docs.map(toRow);
  // A delete on its way is not in the answer, though the server may refuse it: no copy is taken from one read in the meantime.
  const deleting = deletes.running > 0 || deletes.turn !== turn || !!userSnap?.metadata?.hasPendingWrites;
  // What the server holds of a row with a write on its way is not known either: the copy keeps the row it had, and its older
  // cursor, so the next read asks for it. With no copy before, none is taken.
  const waiting = snap.docs.some(pending);
  const before = state && state.v === SYNC_VERSION && Array.isArray(state.rows) ? state : undefined;
  if (!snap.metadata.fromCache && !deleting && (!waiting || before)) {
    const had = new Map(before?.rows.map((row) => [row.id, row]));
    const kept = waiting ? snap.docs.flatMap((d) => (pending(d) ? (had.get(d.id) ?? []) : toRow(d))) : rows;
    const cursor = newestUpdate(kept, updatedMs);
    await localSet(stateKey(userId, name), {
      v: SYNC_VERSION,
      rows: kept,
      cursor: waiting && before ? Math.min(cursor, before.cursor) : cursor,
      syncedAt: now,
      fullAt: now,
      ...(resetAt === undefined ? {} : { resetAt }),
    } satisfies SyncState<T>);
    // Read only because its week was up: what the changes query would have left wrong is told from the same answer.
    if (before && !waiting && resetAt !== undefined && !noIndex.has(name) && needsFullSync(before, now, resetAt) && !needsFullSync({ ...before, fullAt: now }, now, resetAt)) {
      const since = rows.filter((row) => updatedMs(row) > overlapFrom(before.cursor));
      void noteWeeklyRead(userId, name, whole, mergeChanges(before.rows, since, logEntries(log), name, updatedMs), rows);
    }
  }
  return rows;
}

/** The documents changed from a moment on. */
async function changesFrom(name: string, userId: string, from: ">" | ">=", ms: number) {
  const snap = await getDocs(query(collection(db, name), where("userId", "==", userId), where("updatedAt", from, Timestamp.fromMillis(ms))));
  meterRead(`${name} (changes)`, snap.size, snap.metadata.fromCache);
  return snap;
}

/**
 * Only what changed after the cursor, when the server counts in the overlap before it as many as the device would then hold
 * there (`heldThen`). Undefined when it does not, or when either was not answered: the overlap has to be read.
 */
async function changesAfter(name: string, userId: string, cursor: number, heldThen: (changed: QueryDocumentSnapshot<DocumentData>[]) => number) {
  // The cursor is in whole milliseconds, the server's stamps may be finer: its own millisecond belongs to the overlap.
  const next = cursor + 1;
  const snap = await changesFrom(name, userId, ">=", next);
  if (snap.metadata.fromCache) return undefined;
  // Asked last, so a row that moves between the two makes the numbers differ.
  const overlap = query(collection(db, name), where("userId", "==", userId), where("updatedAt", ">", Timestamp.fromMillis(overlapFrom(cursor))), where("updatedAt", "<", Timestamp.fromMillis(next)));
  const counted = await countOnServer(overlap, name);
  return counted === heldThen(snap.docs) ? snap : undefined;
}

/** The documents of `name` this device has saved and the server has not answered yet, from Firestore's own cache: no billed read. */
async function queuedRows<T>(name: string, userId: string, toRow: (d: { id: string; data: () => DocumentData }) => T): Promise<T[]> {
  // Nothing cached is nothing waiting.
  const held = await getDocsFromCache(query(collection(db, name), where("userId", "==", userId))).catch(() => undefined);
  return (held?.docs ?? []).filter((d) => d.metadata.hasPendingWrites).map((d) => toRow({ id: d.id, data: () => d.data({ serverTimestamps: "estimate" }) }));
}

/** The reads of the user's document whose log has been pruned: the lists share one, and one write is enough. */
const pruned = new WeakSet<DocumentSnapshot<DocumentData>>();

/** Drops log entries past their keeping time. Best effort: a failure only leaves them for next time. */
function pruneLog(userId: string, log: unknown, now: number) {
  const [first, ...rest] = expiredLogKeys(log, now).map((key) => new FieldPath(LOG_FIELD, key));
  // Refused, the next read of the log tries again.
  if (first) void updateDoc(doc(db, "users", userId), first, deleteField(), ...rest.flatMap((field) => [field, deleteField()])).catch(() => {});
}

type Batch = ReturnType<typeof writeBatch>;

/** The batch refused for its log alone: the rules, no user document, or a document that can hold no more. */
const LOG_REFUSED = new Set(["permission-denied", "not-found", "invalid-argument"]);

/**
 * Commits what `write` puts in a batch, with every deletion in it told to the user's other devices: the log on the user
 * document goes in the SAME batch, so a record is never gone without its entry. Every delete goes through here. `recreated`:
 * ids written again under a fixed id, whose old deletion leaves the log. Refused with the log, it goes once without it
 * (`write` runs again): the delete matters more, and other devices catch up at their next whole read.
 */
export async function commitLogged(userId: string, write: (batch: Batch) => void, recreated: Record<string, string[]> = {}) {
  const build = () => {
    const batch = writeBatch(db);
    const gone = new Map<string, string[]>();
    const remove = batch.delete.bind(batch);
    batch.delete = (ref) => {
      gone.set(ref.parent.id, [...(gone.get(ref.parent.id) ?? []), ref.id]);
      return remove(ref);
    };
    write(batch);
    return { batch, gone };
  };

  const { batch, gone } = build();
  const logged = (names: Iterable<[string, string[]]>, value: () => unknown) => [...names].flatMap(([name, ids]) => ids.map((id): [string, unknown] => [logKey(name, id), value()]));
  const entries = [...logged(Object.entries(recreated), deleteField), ...logged(gone, serverTimestamp)];
  if (entries.length === 0) {
    await batch.commit();
    return;
  }

  const [[key, value], ...rest] = entries;
  batch.update(doc(db, "users", userId), new FieldPath(LOG_FIELD, key), value, ...rest.flatMap(([k, v]) => [new FieldPath(LOG_FIELD, k), v]));
  deletes.running++;
  deletes.turn++;
  try {
    await batch.commit().catch(async (err: unknown) => {
      if (!LOG_REFUSED.has(errorCode(err))) throw err;
      await build().batch.commit();
      console.warn("[sync] The deletion log was refused; other devices catch up at their next whole read.", err);
    });
  } finally {
    deletes.running--;
    deletes.turn++;
    forgetUserReads();
  }
  await Promise.all([...gone].map(([name, ids]) => forgetLocally(userId, name, ids)));
}

/** Takes rows out of this device's copy of a list. */
async function forgetLocally(userId: string, name: string, ids: string[]) {
  const key = stateKey(userId, name);
  const state = await localGet<SyncState<{ id: string }>>(key);
  if (!state || !Array.isArray(state.rows)) return;
  const gone = new Set(ids);
  await localSet(key, { ...state, rows: state.rows.filter((row) => !gone.has(row.id)) });
}

/** After a bulk clear: every device reads its lists whole next time. */
export async function noteReset(userId: string) {
  forgetUserReads();
  await updateDoc(doc(db, "users", userId), { [RESET_FIELD]: Date.now() }).catch(reportAppError);
  await localDeletePrefix(`sync:${userId}:`);
}

/** On sign-out: nothing of anyone's stays behind in this store. */
export const forgetAllLocal = () => localDeletePrefix("sync:");
