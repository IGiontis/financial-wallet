import { waitForPendingWrites } from "./firestoreApi";
import { db } from "./config";

/** Whether the server has answered every write this device has queued, waiting `limitMs` at most. At once when none is queued; no read. */
export async function queuedWritesLanded(limitMs: number): Promise<boolean> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  const landed = await Promise.race([
    waitForPendingWrites(db).then(
      () => true,
      () => false,
    ),
    new Promise<false>((resolve) => (limit = setTimeout(() => resolve(false), limitMs))),
  ]);
  clearTimeout(limit);
  return landed;
}
