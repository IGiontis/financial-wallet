import { clearIndexedDbPersistence, terminate } from "./firestoreApi";
import { db } from "./config";

/** Clearing the disk takes a moment; one that hangs must not hold up the page that is leaving. */
const CLEAR_LIMIT_MS = 3_000;

/**
 * Firestore's own copy of the account on this device's disk, cleared: its documents, and any write still queued. Firestore is
 * shut down for it, so only a full page load may follow. Refused while another tab has it open; then it stays, without a word.
 */
export async function clearFirestoreCopy(): Promise<void> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  const cleared = (async () => {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  })().catch(() => {});
  await Promise.race([cleared, new Promise<void>((resolve) => (limit = setTimeout(resolve, CLEAR_LIMIT_MS)))]);
  clearTimeout(limit);
}
