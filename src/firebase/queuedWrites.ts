import { waitForPendingWrites } from "./firestoreApi";
import { db } from "./config";
import { withinLimit } from "../lib/withinLimit";

/** Whether the server has answered every write this device has queued, waiting `limitMs` at most. At once when none is queued; no read. */
export async function queuedWritesLanded(limitMs: number): Promise<boolean> {
  return !!(await withinLimit(waitForPendingWrites(db).then(() => true), limitMs));
}
