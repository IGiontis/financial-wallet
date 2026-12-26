import { collection, getDocs, writeBatch, doc, query, where } from "./firestoreApi";
import { db } from "./config";
import { DEFAULT_CATEGORIES } from "./defaultCategories";
import { isDemo } from "../demo/demoMode";
import { isDeletingAccount } from "./deletionGate";

// Bump this whenever DEFAULT_CATEGORIES changes, so existing installs re-run
// the check once and pick up the new entries.
const SEED_VERSION = String(DEFAULT_CATEGORIES.length);
const SEED_FLAG_KEY = "categories-seeded-version";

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

    const snapshot = await getDocs(query(collection(db, "categories"), where("isDefault", "==", true)));

    // Build a set of "name|type" keys that already exist in Firestore
    const existingKeys = new Set<string>();
    snapshot.forEach((doc) => {
      const d = doc.data();
      existingKeys.add(`${d.name}|${d.type}`);
    });

    // Only insert categories that are genuinely missing
    const toInsert = DEFAULT_CATEGORIES.filter((cat) => !existingKeys.has(`${cat.name}|${cat.type}`));

    if (toInsert.length > 0) {
      const batch = writeBatch(db);
      toInsert.forEach((cat) => {
        const ref = doc(collection(db, "categories"));
        batch.set(ref, { ...cat, createdAt: new Date(), updatedAt: new Date() });
      });
      await batch.commit();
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
    console.error("Failed to seed categories:", err);
  }
};
