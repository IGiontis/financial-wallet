import { hashKey } from "@tanstack/react-query";

// The rules of the sync in `firebase/syncList.ts`, apart from Firestore. A list is read whole once per device, then only
// documents whose `updatedAt` is newer than the cursor; deletions come from a log on the user's own document. A weekly
// whole read heals what a failed log write or an old version of the app left out of step.

export const SYNC_VERSION = 1;
/** How long a deletion stays in the log on the user's document. */
export const DELETE_LOG_KEEP_MS = 60 * 24 * 60 * 60 * 1000;
/** How often the whole list is read anyway. */
export const FULL_SYNC_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
/** Changes are asked for from a little before the cursor, for a write stamped before it and seen only after: the overlap is read twice and merged by id. */
export const CURSOR_OVERLAP_MS = 60 * 1000;
/** With this many rows in the overlap (a bulk change stamps them all alike), counting them costs less than reading them again. */
export const COUNT_OVERLAP_FROM = 3;
/** Deletions used to be stamped by the device's clock, a number; those still in the log count this much later, for a clock behind. */
export const CLOCK_SKEW_MS = 2 * 60 * 1000;

/** One deletion in the log on the user's document. */
export interface DeleteEntry {
  /** The collection. */
  c: string;
  id: string;
  /** A document last changed up to here is deleted; one changed later was written again under the same id, and stays. */
  at: number;
}

export interface SyncState<T> {
  v: number;
  rows: T[];
  /** The newest `updatedAt` held, in milliseconds. */
  cursor: number;
  /** When the server was last asked, by this device's clock. */
  syncedAt: number;
  /** When the whole list was last read. */
  fullAt: number;
  /** The last bulk clear this device has seen on the user document; 0 for none, absent when it has not looked yet. */
  resetAt?: number;
}

/** `resetAt`: the last bulk clear the server knows of (0 for none), undefined when the server was not reached. */
export function needsFullSync(state: SyncState<unknown> | undefined, now: number, resetAt?: number): boolean {
  if (!state || state.v !== SYNC_VERSION || !Array.isArray(state.rows)) return true;
  // Far ahead of the clock too: written while the clock was wrong, it would put the whole read off for as long.
  if (Math.abs(now - state.fullAt) > FULL_SYNC_EVERY_MS) return true;
  // Deletions older than the log keeps them may have been dropped from it.
  if (now - state.syncedAt > DELETE_LOG_KEEP_MS) return true;
  if (resetAt === undefined) return false;
  // Another device cleared the data in bulk, which writes no log. Compared with the one seen before, as two clocks do not agree.
  return resetAt !== (state.resetAt ?? 0);
}

/** The newest `updatedAt` among the rows, or 0. */
export function newestUpdate<T>(rows: T[], updatedMs: (row: T) => number): number {
  let newest = 0;
  for (const row of rows) newest = Math.max(newest, updatedMs(row));
  return newest;
}

/** Where the changes are asked from: rows with no `updatedAt` count as 0 and are never in it. */
export const overlapFrom = (cursor: number) => Math.max(cursor - CURSOR_OVERLAP_MS, 0);

/** How many of the rows were last changed in the overlap before the cursor. */
export function rowsInOverlap<T>(rows: T[], cursor: number, updatedMs: (row: T) => number): number {
  return rows.filter((row) => updatedMs(row) > overlapFrom(cursor) && updatedMs(row) <= cursor).length;
}

/** How far a list is from what the server holds, in rows, compared to the last field. */
export function rowsOutOfStep<T extends { id: string }>(held: T[], server: T[]) {
  const before = new Map(held.map((row) => [row.id, row]));
  let added = 0;
  let changed = 0;
  for (const row of server) {
    const had = before.get(row.id);
    if (!had) added++;
    else if (hashKey([had]) !== hashKey([row])) changed++;
    before.delete(row.id);
  }
  return { added, changed, removed: before.size };
}

/** Changed documents replace or join the device's list; logged deletions for this collection leave it. */
export function mergeChanges<T extends { id: string }>(rows: T[], changed: T[], deletes: DeleteEntry[], collection: string, updatedMs: (row: T) => number): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const row of changed) byId.set(row.id, row);
  for (const entry of deletes) {
    if (entry.c !== collection) continue;
    const row = byId.get(entry.id);
    if (row && updatedMs(row) <= entry.at) byId.delete(entry.id);
  }
  return [...byId.values()];
}

/** A field of the log on the user document: one per deleted document, holding the server's time of it, so writing the same id again can take it back out (`commitLogged`). */
export const logKey = (collection: string, id: string) => `${collection}__${id}`;

/** When the server stamped a deletion; undefined for an older entry, a number by some device's clock. */
const stampedMs = (at: unknown): number | undefined => {
  if (at instanceof Date) return at.getTime();
  return typeof (at as { toMillis?: unknown } | null)?.toMillis === "function" ? (at as { toMillis: () => number }).toMillis() : undefined;
};

/** The log read back as entries. One the server has not stamped yet (`null`: a delete on its way, which may be refused) and anything malformed are skipped. */
export function logEntries(log: unknown): DeleteEntry[] {
  if (!log || typeof log !== "object") return [];
  const entries: DeleteEntry[] = [];
  for (const [key, value] of Object.entries(log as Record<string, unknown>)) {
    const split = key.indexOf("__");
    const at = stampedMs(value) ?? (typeof value === "number" ? value + CLOCK_SKEW_MS : undefined);
    if (split <= 0 || at === undefined) continue;
    entries.push({ c: key.slice(0, split), id: key.slice(split + 2), at });
  }
  return entries;
}

/** The documents of `collection` with a delete on its way: in the log, not stamped by the server yet. */
export function deletesOnTheirWay(log: unknown, collection: string): Set<string> {
  const prefix = logKey(collection, "");
  const waiting = Object.entries((log ?? {}) as Record<string, unknown>).filter(([key, at]) => at === null && key.startsWith(prefix));
  return new Set(waiting.map(([key]) => key.slice(prefix.length)));
}

/** Keys of the log old enough to drop. A device whose clock is ahead goes by the newest deletion the server stamped, or it would drop them all. */
export function expiredLogKeys(log: unknown, now: number): string[] {
  if (!log || typeof log !== "object") return [];
  const entries = Object.entries(log as Record<string, unknown>);
  const newest = Math.max(...entries.map(([, at]) => stampedMs(at) ?? 0));
  const today = newest > 0 ? Math.min(now, newest) : now;
  return entries
    .filter(([, at]) => at !== null)
    .filter(([, at]) => {
      const when = stampedMs(at) ?? at;
      return typeof when !== "number" || today - when > DELETE_LOG_KEEP_MS;
    })
    .map(([key]) => key);
}
