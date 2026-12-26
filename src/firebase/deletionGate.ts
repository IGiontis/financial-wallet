// The session is still alive while its account is taken apart, and a late write (a debounced planner save, the category seed) would
// leave a document no one can ever reach. So every write through `firestoreApi` is refused while the gate is closed; deletes pass.
// It opens again only if the deletion fails; once the data is gone it stays shut until the page loads again.

let deletingUid: string | null = null;

export const ACCOUNT_DELETING = "account/deleting";

export function beginAccountDeletion(uid: string) {
  deletingUid = uid;
}

export function endAccountDeletion() {
  deletingUid = null;
}

export function isDeletingAccount(): boolean {
  return deletingUid !== null;
}

/** The refusal, as an error a screen can recognise by its `code`. */
export function accountDeletingError() {
  return Object.assign(new Error("The account is being deleted; nothing more is saved."), { code: ACCOUNT_DELETING });
}

/** Throws while the gate is closed. */
export function refuseWhileDeleting() {
  if (deletingUid !== null) throw accountDeletingError();
}
