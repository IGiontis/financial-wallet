import { collection, getDocs, writeBatch, doc, query, where } from "./firestoreApi";
import { db } from "./config";
import { reportAppError } from "../lib/errorReport";
import { DEFAULT_CATEGORIES } from "./defaultCategories";
import { isDemo } from "../demo/demoMode";
import { isDeletingAccount } from "./deletionGate";
import { meterRead } from "../lib/readMeter";
import { localDelete, localSet } from "../lib/localStore";
import { firestoreToDate } from "../shared/utils/dates";
import type { Category } from "../shared/types/IndexTypes";

// Bump this whenever DEFAULT_CATEGORIES changes, so existing installs re-run
// the check once and pick up the new entries.
const SEED_VERSION = String(DEFAULT_CATEGORIES.length);
const SEED_FLAG_KEY = "categories-seeded-version";

/** Where the device keeps the shared defaults, and what it keeps there. */
export const DEFAULT_CATEGORIES_KEY = "ref:categories-default";
export type KeptCategories = { at: number; rows: Category[] };

const fromServer = async (): Promise<Category[]> => {
  const snap = await getDocs(query(collection(db, "categories"), where("isDefault", "==", true)));
  meterRead("categories (defaults)", snap.size, !!snap.metadata?.fromCache);
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Category);
  if (!snap.metadata?.fromCache && rows.length > 0) {
    // Plain values only on the device: the timestamps become dates.
    const kept: KeptCategories = { at: Date.now(), rows: rows.map(({ createdAt, updatedAt, ...rest }) => ({ ...rest, createdAt: firestoreToDate(createdAt), updatedAt: firestoreToDate(updatedAt) })) };
    await localSet(DEFAULT_CATEGORIES_KEY, kept);
  }
  return rows;
};

let reading: Promise<Category[]> | undefined;

/** The shared defaults, read from the server and kept on the device. One query for whoever asks while it is on its way: on a first open the list and the seed both do. */
export const readDefaultCategories = (): Promise<Category[]> => {
  reading ??= fromServer().finally(() => {
    reading = undefined;
  });
  return reading;
};

/**
 * Adds the DEFAULT_CATEGORIES (`defaultCategories.ts`) that are missing by name + type; never touches existing ones. Safe on
 * every app start: the localStorage flag keeps it to one collection read (~34 documents) per device per list revision.
 */
export const seedDefaultCategories = async (): Promise<void> => {
  // The demo's account comes with them, and its flag must not be left on a
  // device for the account someone signs in to later.
  if (isDemo()) return;
  // An account being deleted gets nothing new (see `deletionGate`, which would
  // refuse the write anyway — this saves the read before it).
  if (isDeletingAccount()) return;
  try {
    if (localStorage.getItem(SEED_FLAG_KEY) === SEED_VERSION) return;

    const existingKeys = new Set((await readDefaultCategories()).map((cat) => `${cat.name}|${cat.type}`));

    // Only insert categories that are genuinely missing
    const toInsert = DEFAULT_CATEGORIES.filter((cat) => !existingKeys.has(`${cat.name}|${cat.type}`));

    if (toInsert.length > 0) {
      const batch = writeBatch(db);
      toInsert.forEach((cat) => {
        const ref = doc(collection(db, "categories"));
        batch.set(ref, { ...cat, createdAt: new Date(), updatedAt: new Date() });
      });
      await batch.commit();
      // The copy just kept lacks them.
      await localDelete(DEFAULT_CATEGORIES_KEY);
    }

    // Only mark done once the check actually completed — a failure above leaves
    // the flag unset so the next start retries.
    localStorage.setItem(SEED_FLAG_KEY, SEED_VERSION);
  } catch (err) {
    // The security rules let a user create only their own categories, so a missing default is refused here and would be on every
    // start, at ~34 reads a try: marked done instead (the shared defaults are added in the Console). Anything else (offline, say)
    // retries next start.
    if ((err as { code?: string })?.code === "permission-denied") {
      localStorage.setItem(SEED_FLAG_KEY, SEED_VERSION);
      return;
    }
    reportAppError(err);
  }
};
