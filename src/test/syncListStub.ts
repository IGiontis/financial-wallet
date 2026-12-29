import { db } from "../firebase/config";
import { writeBatch } from "../firebase/firestoreApi";

type Batch = ReturnType<typeof writeBatch>;

/**
 * Stands in for `firebase/syncList` where only what reaches the collections matters: the writes go in a plain batch, with no
 * deletion log. `onGone` hears what each batch deleted, once it has gone through.
 */
export const syncListStub = (onGone: (userId: string, name: string, ids: string[]) => void = () => {}) => ({
  syncedList: async () => [],
  noteReset: async () => {},
  shareUserRead: () => {},
  commitLogged: async (userId: string, write: (batch: Batch) => void) => {
    const batch = writeBatch(db);
    const gone = new Map<string, string[]>();
    const remove = batch.delete.bind(batch);
    batch.delete = (ref) => {
      // The stand-in stores of some tests name a reference's collection `col`.
      const name = (ref as { col?: string }).col ?? ref.parent.id;
      gone.set(name, [...(gone.get(name) ?? []), ref.id]);
      return remove(ref);
    };
    write(batch);
    await batch.commit();
    gone.forEach((ids, name) => onGone(userId, name, ids));
  },
});
