import { doc, deleteDoc, collection, query, where, getDocsFromServer, getDocFromServer } from "../firestoreApi";
import { db } from "../config";
import { OWNED_COLLECTIONS, USERS_COLLECTION } from "../ownedCollections";
import { beginAccountDeletion } from "../deletionGate";
import { queuedWritesLanded } from "../queuedWrites";
import { meterRead } from "../../lib/readMeter";
import { localDeletePrefix } from "../../lib/localStore";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { commitUnlogged } from "./writes";

// Removes every document of a user before their sign-in is deleted, while they are still authenticated. The whole flow is
// `accountDeletion.deleteMyAccount`.

/** What a deletion removed: the first sweep, what later sweeps still found, and whether there was a profile. */
export interface AccountWipe {
  deleted: number;
  leftovers: number;
  profile: boolean;
}

/** Sweeps after the first that may still find something before the deletion gives up and says so. */
const LEFTOVER_SWEEPS = 3;

/** How long the writes this device still has queued get to reach the server first. */
const QUEUED_WRITES_WAIT_MS = 15_000;

/** Every document of the user's in the owned collections, as the server has them now. */
const ownedOnServer = async (userId: string) =>
  (
    await Promise.all(
      OWNED_COLLECTIONS.map(async (name) => {
        // A collection whose rules are not in the console yet refuses every read, and nobody could have written there either: it
        // holds nothing of the user's. Any other error still stops the deletion.
        const snap = await getDocsFromServer(query(collection(db, name), where("userId", "==", userId))).catch((err: unknown) => {
          if ((err as { code?: string })?.code === "permission-denied") return null;
          throw err;
        });
        if (!snap) return [];
        meterRead(`${name} (account deletion)`, snap.size, false);
        return snap.docs.map((d) => d.ref);
      }),
    )
  ).flat();

/**
 * Deletes everything of the user's in Firestore: closes the write gate (`deletionGate`; the caller opens it again on failure), lets
 * queued writes land, and sweeps until a sweep finds nothing. Read from the server: a cached copy could name a document already gone,
 * and the rules would refuse the whole batch. The profile goes last, so an account whose deletion failed can be deleted again.
 *
 * The gate is per tab: another tab or the installed app can still write for as long as its token lasts (up to an hour). Costs, with
 * N documents: N + 1 reads, then two sweeps of 11 (an empty query is billed as one read); N + 1 deletes.
 */
export const deleteAllUserData = async (userId: string): Promise<AccountWipe> => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  beginAccountDeletion(userId);

  await queuedWritesLanded(QUEUED_WRITES_WAIT_MS);

  const wipe: AccountWipe = { deleted: 0, leftovers: 0, profile: false };
  const profile = doc(db, USERS_COLLECTION, userId);
  for (let sweep = 0; ; sweep++) {
    const [refs, profileThere] = await Promise.all([ownedOnServer(userId), getDocFromServer(profile).then((snap) => snap.exists())]);
    if (refs.length === 0 && !profileThere) break;
    if (sweep > LEFTOVER_SWEEPS) {
      const remaining = refs.length + (profileThere ? 1 : 0);
      throw Object.assign(new Error(`Account deletion: ${remaining} documents keep coming back.`), { code: "account/leftovers", remaining });
    }
    if (refs.length > 0) {
      if (sweep === 0) wipe.deleted += refs.length;
      else wipe.leftovers += refs.length;
      await commitUnlogged(refs.map((ref) => ({ ref })));
      continue;
    }
    // The collections are empty: now the profile.
    await deleteDoc(profile);
    if (wipe.profile) wipe.leftovers += 1;
    wipe.profile = true;
  }

  // Nothing of theirs stays in this device's copy of the lists either.
  await localDeletePrefix(`sync:${userId}:`);
  return wipe;
};
