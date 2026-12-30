import type { Category } from "../../../shared/types/IndexTypes";
import { categoryAliases, normalizeCategoryName } from "../../../shared/utils/categoryNames";
import { offeredCategories, seededName } from "../../../shared/utils/categoryPresets";
import { type IncomeKind, INCOME_KINDS } from "./shape";

/** The seeded income category each kind lands in when the user has none of their own for it. */
const KIND_DEFAULT_CATEGORY: Record<IncomeKind, string | undefined> = {
  salary: "Salary",
  work: "Freelance",
  allowance: "Government Aid",
  pension: undefined,
  rent: undefined,
  other: "Other Income",
};

/** Names a category of the user's own would have for a kind, in both languages. */
const KIND_NAMES: Record<IncomeKind, string[]> = {
  salary: ["Salary", "Μισθός"],
  rent: ["Rent", "Ενοίκιο", "Ενοίκια"],
  allowance: ["Allowance", "Επίδομα", "Επιδόματα"],
  pension: ["Pension", "Σύνταξη"],
  work: ["Freelance", "Work", "Δουλειά"],
  other: ["Other Income"],
};

/**
 * The income category to suggest for a kind: one the user made for it first, then the seeded one that fits, then "Other
 * Income". A rent or a pension has no seeded income category (the seeded "Rent" is an expense), so those two fall through.
 */
export function suggestIncomeCategory(kind: IncomeKind, categories: Category[]): Category | undefined {
  const income = offeredCategories(categories).filter((c) => c.type === "income");
  const wanted = new Set(KIND_NAMES[kind].map(normalizeCategoryName));
  const own = income.find((c) => categoryAliases(seededName(c)).some((alias) => wanted.has(normalizeCategoryName(alias))));
  if (own) return own;
  const seeded = KIND_DEFAULT_CATEGORY[kind];
  return (seeded && income.find((c) => seededName(c) === seeded)) || income.find((c) => seededName(c) === "Other Income") || income[0];
}

/**
 * The kind an income is stored with, read off its category (the form does not ask it); the reverse of
 * `suggestIncomeCategory`. A category that is none of the kinds' is «other».
 */
export function kindForCategory(category: Pick<Category, "name" | "seed"> | undefined): IncomeKind {
  if (!category) return "other";
  const names = [category.name, ...categoryAliases(seededName(category))].map(normalizeCategoryName);
  for (const kind of INCOME_KINDS) {
    if (kind === "other") continue;
    if (KIND_DEFAULT_CATEGORY[kind] === seededName(category)) return kind;
    const wanted = new Set(KIND_NAMES[kind].map(normalizeCategoryName));
    if (names.some((n) => wanted.has(n))) return kind;
  }
  return "other";
}
