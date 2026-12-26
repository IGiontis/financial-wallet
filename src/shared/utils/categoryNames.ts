import type { Category, TransactionType } from "../types/IndexTypes";
import en from "../../i18n/locales/en.json";
import el from "../../i18n/locales/el.json";
import { CATEGORY_KEYS } from "./categories";
import { cleanLine, textKey } from "./cleanText";

// "ΕΝΟΙΚΙΟ", "Ενοίκιο", "ενοικιο" and "Rent" are one category to the reader; stored as four, every total and filter would be
// quietly wrong.

/** The app's one name key, `textKey`: case, accents, spacing and the final sigma do not matter. */
export function normalizeCategoryName(name: string): string {
  return textKey(name);
}

/** Every locale's translation table, for matching a name across languages. */
const TRANSLATIONS: Record<string, string>[] = [en.categories, el.categories];

/**
 * A category's stored name plus its label in every language: typing "Ενοίκιο" must find the seeded "Rent", which a plain
 * string comparison cannot see.
 */
export function categoryAliases(name: string): string[] {
  const key = CATEGORY_KEYS[name];
  if (!key) return [name];
  return [name, ...TRANSLATIONS.map((table) => table[key]).filter(Boolean)];
}

/** The existing category `name` would collide with, or undefined. Type-scoped: an expense and an income of one name are both legitimate. */
export function findDuplicateCategory(name: string, type: TransactionType, existing: Category[]): Category | undefined {
  const candidate = normalizeCategoryName(name);
  if (!candidate) return undefined;

  return existing.find((c) => c.type === type && categoryAliases(c.name).some((alias) => normalizeCategoryName(alias) === candidate));
}

/** Trimmed and collapsed, but with the user's own capitalisation preserved. */
export const cleanCategoryName = (name: string): string => cleanLine(name);

// A category that works both ways (betting, taxes) is stored as two documents sharing a name, one per type, because every
// form filters by type. `CategoryGroup` puts them back together for the screen that lists categories.

/** Deliberately NOT `TransactionType | "both"`: that union also carries "investment", a flag on a transaction, not a choosable category type. */
export type CategoryScope = "expense" | "income" | "both";

export const scopeTypes = (scope: CategoryScope): TransactionType[] => (scope === "both" ? ["expense", "income"] : [scope]);

export interface CategoryGroup {
  /** Shared display name, taken from the first document of the pair. */
  name: string;
  icon?: string;
  scope: CategoryScope;
  /** Every document behind this one row — one, or a matched pair. */
  members: Category[];
}

/**
 * One entry per category the user thinks they have, rather than per document. Grouped on the normalised name, and only when
 * both types are present: two expense categories that normalise alike are a duplicate, not a "both".
 */
export function groupCategories(categories: Category[]): CategoryGroup[] {
  const byKey = new Map<string, Category[]>();
  for (const category of categories) {
    const key = normalizeCategoryName(category.name);
    byKey.set(key, [...(byKey.get(key) ?? []), category]);
  }

  return Array.from(byKey.values())
    .map((members) => {
      const types = new Set(members.map((m) => m.type));
      return {
        name: members[0].name,
        icon: members[0].icon,
        scope: (types.has("expense") && types.has("income") ? "both" : members[0].type) as CategoryScope,
        members,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Existing categories a new one under `scope` would collide with, in every type it would occupy: "both" is refused when either half exists. */
export function findScopeDuplicates(name: string, scope: CategoryScope, existing: Category[]): Category[] {
  return scopeTypes(scope)
    .map((type) => findDuplicateCategory(name, type, existing))
    .filter((c): c is Category => !!c);
}
// ─── Icons ───────────────────────────────────────────────────────────────────

/**
 * The first user-perceived character, or "". Slicing would cut an emoji (a family or a flag is seven or more code units);
 * `Intl.Segmenter` knows the real boundaries, and `Array.from` at least splits on code points where it is unavailable.
 */
export function firstGrapheme(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";

  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const [first] = segmenter.segment(trimmed);
    return first?.segment ?? "";
  }

  return Array.from(trimmed)[0] ?? "";
}
