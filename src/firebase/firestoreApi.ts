import * as sdk from "firebase/firestore";
import { isDemo } from "../demo/demoMode";
import * as memory from "../demo/memoryFirestore";
import { accountDeletingError, isDeletingAccount, refuseWhileDeleting } from "./deletionGate";

// The data layer's Firestore calls: the SDK's own, or the demo's in-memory store (`demo/memoryFirestore`), chosen when called.
// Nothing of the SDK is touched before a call: tests replace the module with stand-ins that lack the rest. The exception is
// `Timestamp`, re-exported as the module loads: a value class that is the same in both.

/** One call, sent where the page is. */
function routed<F extends (...args: never[]) => unknown>(real: () => F, demo: unknown): F {
  return ((...args: Parameters<F>) => (isDemo() ? (demo as F) : real())(...args)) as F;
}

export const collection = routed(() => sdk.collection, memory.collection);
export const doc = routed(() => sdk.doc, memory.doc);
export const query = routed(() => sdk.query, memory.query);
export const where = routed(() => sdk.where, memory.where);

export const getDoc = routed(() => sdk.getDoc, memory.getDoc);
export const getDocs = routed(() => sdk.getDocs, memory.getDocs);
/** The device's cache only: never a read that is billed. The demo has only the one store. */
export const getDocsFromCache = routed(() => sdk.getDocsFromCache, memory.getDocs);
export const getCountFromServer = routed(() => sdk.getCountFromServer, memory.getCountFromServer);
// The server's answer or an error, never the device's cache: what the account deletion sweeps must be what is really there.
// The demo has only the one store.
export const getDocsFromServer = routed(() => sdk.getDocsFromServer, memory.getDocs);
export const getDocFromServer = routed(() => sdk.getDocFromServer, memory.getDoc);

const nothingToWaitFor = async () => {};
export const waitForPendingWrites = routed(() => sdk.waitForPendingWrites, nothingToWaitFor);
export const terminate = routed(() => sdk.terminate, nothingToWaitFor);
export const clearIndexedDbPersistence = routed(() => sdk.clearIndexedDbPersistence, nothingToWaitFor);

/**
 * A write that is refused while an account is being deleted (`deletionGate`). A rejected promise rather than a throw, so a
 * caller that fires and forgets still gets a promise.
 */
function gated<F extends (...args: never[]) => Promise<unknown>>(write: F): F {
  return ((...args: Parameters<F>) => (isDeletingAccount() ? Promise.reject(accountDeletingError()) : write(...args))) as F;
}

export const setDoc = gated(routed<typeof sdk.setDoc>(() => sdk.setDoc, memory.setDoc));
export const addDoc = gated(routed<typeof sdk.addDoc>(() => sdk.addDoc, memory.addDoc));
export const updateDoc = gated(routed<typeof sdk.updateDoc>(() => sdk.updateDoc, memory.updateDoc));
export const deleteDoc = routed(() => sdk.deleteDoc, memory.deleteDoc);

const openBatch = routed(() => sdk.writeBatch, memory.writeBatch);
/** A batch whose sets and updates wait on the same gate; its deletes do not, being what the deletion itself is made of. */
export const writeBatch = ((...args: Parameters<typeof sdk.writeBatch>) => {
  const batch = openBatch(...args);
  const set = batch.set.bind(batch) as (...a: unknown[]) => typeof batch;
  const update = batch.update.bind(batch) as (...a: unknown[]) => typeof batch;
  return Object.assign(batch, {
    set: (...a: unknown[]) => {
      refuseWhileDeleting();
      return set(...a);
    },
    update: (...a: unknown[]) => {
      refuseWhileDeleting();
      return update(...a);
    },
  });
}) as typeof sdk.writeBatch;

export const serverTimestamp = routed(() => sdk.serverTimestamp, memory.serverTimestamp);
export const deleteField = routed(() => sdk.deleteField, memory.deleteField);
/** Entries put in a list, or taken out, by the server on its own copy: what another device wrote in it stays. */
export const arrayUnion = routed(() => sdk.arrayUnion, memory.arrayUnion);
export const arrayRemove = routed(() => sdk.arrayRemove, memory.arrayRemove);
export const increment = routed(() => sdk.increment, memory.increment);

/** `new FieldPath(...)`: what a function returns is what `new` hands back, so the one name serves both worlds. */
export const FieldPath = function FieldPath(...fieldNames: string[]) {
  return isDemo() ? new memory.MemoryFieldPath(...fieldNames) : new sdk.FieldPath(...fieldNames);
} as unknown as typeof sdk.FieldPath;
export type FieldPath = sdk.FieldPath;

// A plain value class: no connection behind it in either world. The demo store
// keeps Dates, and turns any Timestamp handed to it into one.
export { Timestamp } from "firebase/firestore";

export type { DocumentData, DocumentSnapshot, Query, QueryDocumentSnapshot } from "firebase/firestore";
