import { doc, getDoc, collection, getDocs, deleteField, writeBatch, type Query } from "../firestoreApi";
import { db } from "../config";
import { commitLogged } from "../syncList";
import { meterRead } from "../../lib/readMeter";
import { cleanTextFields, isPlainObject } from "../../shared/utils/cleanText";

// Firestore rejects undefined values: strip them before every write. User text is cleaned on the way (`cleanTextFields`).

/** Every `undefined` taken out at any depth: Firestore refuses one anywhere in a document. Dates, Timestamps and sentinels stay. */
export function withoutUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) return value.filter((item) => item !== undefined).map((item) => withoutUndefinedDeep(item)) as T;
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, withoutUndefinedDeep(v)])) as T;
}

/**
 * The fields of an UPDATE as written (docs/DATA_FLOW.md «Clearing a field»):
 *   • `undefined` — the form did not touch it: the stored value stays;
 *   • `null` — the user cleared it: `deleteField()`.
 * The cache patch applies the same rule (`mergeFields` in `lib/listCache.ts`), so screen and server agree.
 */
export const forUpdate = (obj: object): Record<string, unknown> =>
  cleanTextFields(Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === null ? deleteField() : withoutUndefinedDeep(v)])));

export type Write = (batch: ReturnType<typeof writeBatch>) => void;

/** A query read from the server, counted by name while developing — see `readMeter`. */
export const readAll = async (label: string, q: Query) => {
  const snap = await getDocs(q);
  meterRead(label, snap.size, !!snap.metadata?.fromCache);
  return snap;
};

/**
 * A fresh document id, made on this device with no round trip. Unlike with `addDoc`, the row put on screen at Save already
 * carries the id it will keep, so the cache is corrected in place instead of re-reading the collection.
 */
export const newDocId = (collectionName: string) => doc(collection(db, collectionName)).id;

/** Firestore allows 500 writes per batch; stay clear of it. */
export const DELETE_CHUNK = 450;

/** A delete, or an update of the fields given. */
export type WriteOp = { ref: ReturnType<typeof doc>; data?: Record<string, unknown> };

export const putOps = (ops: WriteOp[]) => (batch: ReturnType<typeof writeBatch>) => {
  for (const op of ops) {
    if (op.data) batch.update(op.ref, op.data);
    else batch.delete(op.ref);
  }
};

/**
 * Writes in batches, in the order given; up to the chunk size it is one atomic batch. Beyond it, callers put the document
 * that makes the rest visible (the goal, say) last, so a failure part-way leaves it on screen to be deleted again. No device
 * is told of what goes (`commitLogged`): for deleting an account, and a bulk clear, which has its own word (`noteReset`).
 */
export const commitUnlogged = async (ops: WriteOp[]) => {
  for (let i = 0; i < ops.length; i += DELETE_CHUNK) {
    const batch = writeBatch(db);
    putOps(ops.slice(i, i + DELETE_CHUNK))(batch);
    await batch.commit();
  }
};

/** Of these ids, the ones still there — never a delete of a missing one (it fails the batch). One read each. */
export const allStillThere = async (name: string, ids: string[]): Promise<string[]> => {
  const present = await Promise.all(ids.map((id) => stillThere(name, id)));
  return ids.filter((_, i) => present[i]);
};

/**
 * Deletes records that must go together: each group whole in one batch, joining the current one while it fits under the chunk
 * size. In the order given: the goal last, so a failure part-way leaves it on screen. `updates` and `added` go first, with the
 * first batch.
 */
export const commitDeleteGroups = async (userId: string, groups: ReturnType<typeof doc>[][], updates: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[] = [], added: Write[] = []) => {
  let pending: ReturnType<typeof doc>[] = [];
  let changes: Write[] = [...updates.map(({ ref, data }): Write => (batch) => batch.update(ref, data)), ...added];
  const send = async () => {
    if (pending.length + changes.length === 0) return;
    await commitLogged(userId, (batch) => {
      changes.forEach((write) => write(batch));
      pending.forEach((ref) => batch.delete(ref));
    });
    changes = [];
    pending = [];
  };
  // More changes than a batch holds: the full ones go ahead, by themselves.
  while (changes.length > DELETE_CHUNK) {
    const ahead = changes.splice(0, DELETE_CHUNK);
    await commitLogged(userId, (batch) => ahead.forEach((write) => write(batch)));
  }
  for (const group of groups) {
    if (changes.length + pending.length + group.length > DELETE_CHUNK) await send();
    pending.push(...group);
  }
  await send();
};

/**
 * A document, or undefined when it is gone: naming a missing one in a batch would fail all of it. The live rules answer a
 * read of a missing document with «permission-denied»; any other failure is thrown.
 */
export const readIfThere = async (name: string, id: string) => {
  const snap = await getDoc(doc(db, name, id)).catch((err: { code?: string }) => {
    if (err?.code === "permission-denied") return undefined;
    throw err;
  });
  meterRead(name, 1, !!snap?.metadata?.fromCache);
  return snap?.exists() ? snap : undefined;
};

/**
 * Whether a document a batch is about to delete or update is still there; one read (`readIfThere`). Unsure (offline, no cached
 * copy) counts as there.
 */
export const stillThere = async (collectionName: string, id: string) => {
  try {
    return (await readIfThere(collectionName, id)) !== undefined;
  } catch {
    return true;
  }
};
