import { doc, increment, updateDoc, type Query } from "./firestoreApi";
import { db } from "./config";
import { reportAppError } from "../lib/errorReport";
import { countOnServer } from "./serverCount";
import { FULL_SYNC_EVERY_MS, rowsOutOfStep } from "../lib/deltaSync";
import { localGet, localSet } from "../lib/localStore";

// What the weekly whole read of each list had to correct, and whether a count alone would have told: the figures that decide if
// a count can take its place (DECISIONS [sync:plan]). Numbers only, by collection, added up over the account's devices in
// `users/{uid}.syncCheck`: one write a device and week.

const FIELD = "syncCheck";

/** `reads`: weekly reads. `off`: those that corrected something; `missed`: those of them where the count was right all the same. */
type Findings = Partial<Record<"reads" | "off" | "missed" | "added" | "changed" | "removed" | "notCounted", number>>;

interface Waiting {
  sentAt: number;
  lists: Record<string, Findings>;
}

const waitingKey = (userId: string) => `sync:${userId}:check`;

/** After the last list: a write to the user's document still on its way would keep a list read meanwhile from being stored. */
export const SEND_AFTER_MS = 15_000;

let turn: Promise<unknown> = Promise.resolve();
let sending: ReturnType<typeof setTimeout> | undefined;

/** One at a time, for the lists of a start-up are read together. */
const inTurn = (work: () => Promise<void>) => (turn = turn.then(work).catch(reportAppError));

/** `whole`: what was read; `held`: the list as the device would have shown it without this read; `rows`: as the server has it. */
export async function noteWeeklyRead<T extends { id: string }>(userId: string, name: string, whole: Query, held: T[], rows: T[]) {
  const counted = await countOnServer(whole, name);
  const { added, changed, removed } = rowsOutOfStep(held, rows);
  const off = added + changed + removed > 0;
  const found = { reads: 1, off: +off, missed: +(off && counted === held.length), added, changed, removed, notCounted: +(counted === undefined) };
  await inTurn(async () => {
    const { sentAt, lists } = (await localGet<Waiting>(waitingKey(userId))) ?? { sentAt: 0, lists: {} };
    const sum: Findings = { ...lists[name] };
    for (const [what, n] of Object.entries(found) as [keyof Findings, number][]) if (n > 0) sum[what] = (sum[what] ?? 0) + n;
    await localSet(waitingKey(userId), { sentAt, lists: { ...lists, [name]: sum } } satisfies Waiting);
  });
  clearTimeout(sending);
  sending = setTimeout(() => void inTurn(() => send(userId)), SEND_AFTER_MS);
}

/** What waits, once a week at most; a list read whole on another day waits for the next. Taken off the device first: better lost than counted twice. */
async function send(userId: string) {
  const waiting = await localGet<Waiting>(waitingKey(userId));
  const now = Date.now();
  if (!waiting || Math.abs(now - waiting.sentAt) < FULL_SYNC_EVERY_MS) return;
  await localSet(waitingKey(userId), { sentAt: now, lists: {} } satisfies Waiting);
  const sums = Object.entries(waiting.lists).flatMap(([name, found]) => Object.entries(found).map(([what, n]) => [`${FIELD}.${name}.${what}`, increment(n)]));
  if (sums.length > 0) await updateDoc(doc(db, "users", userId), Object.fromEntries(sums));
}
