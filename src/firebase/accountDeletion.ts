import { db } from "./config";
import { DEMO_UNAVAILABLE, deleteAccount, logout, reauthenticate, reauthenticateWithGoogle } from "./auth";
import { deleteAllUserData, type AccountWipe } from "./firestore";
import { beginAccountDeletion, endAccountDeletion } from "./deletionGate";
import { clearIndexedDbPersistence, terminate } from "./firestoreApi";
import { queryClient } from "../lib/queryClient";
import { localDeletePrefix } from "../lib/localStore";
import { isDemo } from "../demo/demoMode";
import { requireConnection } from "../shared/utils/offlinePolicy";
import { forgetAccountStorage } from "../lib/sessionHint";

// The order keeps a failure from leaving half an account. Who it is comes first: Firebase refuses to delete a sign-in not used in
// the last few minutes, and learning that after the data was gone would leave a sign-in with nothing behind it. Then the write
// gate closes, the data goes (the profile last), then the sign-in, then this device's copy; a failure on the way is finished by
// deleting again. Not reached: a user deleted in the Firebase Console, whose documents stay until removed by hand.

export type DeletionStage = "identity" | "data" | "sign-in";

/** A deletion that stopped, with where: what is left differs at each stage. */
export class AccountDeletionError extends Error {
  readonly stage: DeletionStage;
  readonly code: string;

  constructor(stage: DeletionStage, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "AccountDeletionError";
    this.stage = stage;
    this.code = cause && typeof cause === "object" && "code" in cause ? String((cause as { code: unknown }).code) : "";
    this.cause = cause;
  }
}

/**
 * Signed out, and nothing of the account kept on this device: the screens' cache, the sync's lists (`sync:`; the shared
 * defaults under `ref:` stay), its keys in storage. Firestore keeps running, so no reload is needed.
 */
async function signOutAndForget() {
  await logout().catch(() => {});
  queryClient.clear();
  await localDeletePrefix("sync:");
  forgetAccountStorage();
}

/** Step 5. Each part on its own: one that fails does not keep the others from running. */
async function forgetOnThisDevice() {
  await signOutAndForget();
  // Firestore's cache on disk: cleared only once Firestore is shut down, and refused while another tab has it open; then it
  // holds no more than the sweep left, as the deleted documents are already gone from it.
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch {
    // See above.
  }
}

export interface DeleteMyAccount {
  uid: string;
  /** Signs in with Google: confirmed in Google's window rather than with a password. */
  google: boolean;
  password?: string;
  /** Where the page goes at the end, as a full load. Replaced in tests. */
  leave?: (path: string) => void;
}

/** Deletes the signed-in account and everything in it. See the order above. */
export async function deleteMyAccount({ uid, google, password = "", leave = (path) => window.location.replace(path) }: DeleteMyAccount): Promise<AccountWipe> {
  // The demo's account is made up, and there is no Firebase behind it.
  if (isDemo()) throw Object.assign(new Error("Not available in the demo."), { code: DEMO_UNAVAILABLE });
  requireConnection("delete");

  try {
    if (google) await reauthenticateWithGoogle();
    else await reauthenticate(password);
  } catch (err) {
    throw new AccountDeletionError("identity", err);
  }

  beginAccountDeletion(uid);
  await queryClient.cancelQueries().catch(() => {});

  let wipe: AccountWipe;
  try {
    wipe = await deleteAllUserData(uid);
  } catch (err) {
    endAccountDeletion();
    throw new AccountDeletionError("data", err);
  }

  try {
    await deleteAccount();
  } catch (err) {
    // The data is gone, only the sign-in is left. Kept signed in, every save would be refused by the gate without a word; so the
    // device signs out and forgets the account, and the gate opens again: signed out, nothing can write as it. Deleting again
    // finds nothing (or only the profile a Google sign-in makes) and removes the sign-in.
    await signOutAndForget();
    endAccountDeletion();
    throw new AccountDeletionError("sign-in", err);
  }

  await forgetOnThisDevice();
  leave("/login");
  return wipe;
}
