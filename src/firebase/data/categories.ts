import { doc, collection, serverTimestamp, writeBatch } from "../firestoreApi";
import { db } from "../config";
import { commitLogged, syncedList } from "../syncList";
import { DEFAULT_CATEGORIES_KEY, readDefaultCategories, type KeptCategories } from "../seedCategories";
import { localGet } from "../../lib/localStore";
import { requireConnection } from "../../shared/utils/offlinePolicy";
import { cleanDocument } from "../../shared/utils/cleanText";
import type { Category, TransactionType, CreateCategoryDTO, UpdateCategoryDTO } from "../../shared/types/IndexTypes";
import { forUpdate } from "./writes";

// This fixes the duplicate categories issue by deduplicating by name+type
// instead of just id (which fails when seed runs twice creating same name but different id)

/** How long the shared default categories are kept on the device before being read again. */
const DEFAULT_CATEGORIES_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** The seeded categories every user shares, read (thirty-odd documents) once a week per device: they change only with the seed. */
const getDefaultCategories = async (): Promise<Category[]> => {
  const kept = await localGet<KeptCategories>(DEFAULT_CATEGORIES_KEY);
  if (kept && Array.isArray(kept.rows) && kept.rows.length > 0 && Date.now() - kept.at < DEFAULT_CATEGORIES_KEEP_MS) return kept.rows;
  return readDefaultCategories();
};

/**
 * The shared defaults and the user's own categories (`syncedList`). The own ones have `userId` set and the defaults carry
 * none, so the two never overlap.
 */
export const getCategories = async (userId: string) => {
  const [userCats, defaultCats] = await Promise.all([syncedList<Category>("categories", userId), getDefaultCategories()]);

  // Merge — user categories take priority over defaults with the same name+type
  const all = [...defaultCats, ...userCats];

  // Deduplicate by name+type (prevents duplicates if seed ran multiple times)
  return Array.from(new Map(all.map((c) => [`${c.type}-${c.name}`, c])).values());
};

/**
 * Creates one category per type in a single batch, so a pair cannot half-exist. A category that is both income and expense
 * is two documents sharing a name, as in the seeded list: a form only offers the categories of the type it records.
 * `isDefault: false` and a real `userId` keep them out of everyone else's list; the seeded ones carry `userId: null`.
 */
export const createCategories = async (userId: string, data: Omit<CreateCategoryDTO, "type">, types: TransactionType[], ids: Partial<Record<TransactionType, string>> = {}): Promise<Record<string, string>> => {
  const batch = writeBatch(db);
  const created: Record<string, string> = {};

  for (const type of types) {
    // Under the id the screen already shows it with, when it has one (`newDocId`).
    const ref = ids[type] ? doc(db, "categories", ids[type]) : doc(collection(db, "categories"));
    batch.set(ref, {
      ...cleanDocument({ ...data, type, userId, isDefault: false }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    created[type] = ref.id;
  }

  await batch.commit();
  return created;
};

/** Renames or restyles every document in a "both" pair at once. */
export const updateCategories = async (categoryIds: string[], data: UpdateCategoryDTO) => {
  const batch = writeBatch(db);

  for (const id of categoryIds) {
    batch.update(doc(db, "categories", id), {
      ...forUpdate(data),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
};

/** Removes a whole pair, so "both" never half-disappears either. */
export const deleteCategories = async (userId: string, categoryIds: string[]) => {
  // Not queued: see `offlinePolicy`. A deletion decided against an offline
  // copy of the account is the one write with nothing to undo it.
  requireConnection("delete");
  await commitLogged(userId, (batch) => {
    for (const id of categoryIds) batch.delete(doc(db, "categories", id));
  });
};
