import type { Category } from "../types/IndexTypes";

// What this user changed on the ready categories: another name, another icon, or hidden. The ready ones are documents every
// user shares, so nothing is written on them: the changes live on the user document and are laid over the list as it is read
// (`useCategories`). A renamed one keeps what it was in `seed`; code that looks for a ready one by name asks `seededName`.

export const CATEGORY_PRESETS_KEY = "category-presets";

export interface CategoryPreset {
  name?: string;
  icon?: string;
  hidden?: boolean;
}

/** By the ready category's id. */
export type CategoryPresets = Record<string, CategoryPreset>;

/** Where the app files what fits nowhere else: these two are always offered. */
const ALWAYS_OFFERED = ["Other Expense", "Other Income"];

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);

/** Only what changes something: no empty names, no entry with nothing in it. */
function tidy({ name, icon, hidden }: CategoryPreset): CategoryPreset | null {
  const kept: CategoryPreset = { ...(text(name) && { name }), ...(text(icon) && { icon }), ...(hidden === true && { hidden }) };
  return Object.keys(kept).length > 0 ? kept : null;
}

/** The stored value, whatever is in it, as presets. */
export function cleanPresets(stored: unknown): CategoryPresets {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  return Object.fromEntries(
    Object.entries(stored).flatMap(([id, preset]) => {
      const kept = preset && typeof preset === "object" ? tidy(preset as CategoryPreset) : null;
      return kept ? [[id, kept]] : [];
    }),
  );
}

/** The presets with `change` laid over what these ids had; a field given as undefined goes back to what it was. */
export function withPreset(presets: CategoryPresets, ids: readonly string[], change: CategoryPreset): CategoryPresets {
  const next = { ...presets };
  for (const id of ids) {
    const kept = tidy({ ...next[id], ...change });
    if (kept) next[id] = kept;
    else delete next[id];
  }
  return next;
}

/** The list as this user sees it. The user's own categories carry their changes themselves and are left alone. */
export function applyPresets(categories: Category[], presets: CategoryPresets): Category[] {
  return categories.map((category) => {
    const preset = category.isDefault ? presets[category.id] : undefined;
    if (!preset) return category;
    const { name = category.name, icon = category.icon, hidden } = preset;
    const changed = name !== category.name || icon !== category.icon;
    return { ...category, name, icon, ...(changed && { seed: { name: category.name, icon: category.icon } }), ...(hidden && { hidden }) };
  });
}

/** The name a category was made with: what the app knows a ready one by, whatever the user calls it. */
export const seededName = (category: Pick<Category, "name" | "seed">): string => category.seed?.name ?? category.name;

export const canHide = (category: Pick<Category, "name" | "seed" | "isDefault">): boolean => category.isDefault && !ALWAYS_OFFERED.includes(seededName(category));

/** The categories a form offers: not the hidden ones, unless already chosen in it. */
export const offeredCategories = <C extends Pick<Category, "id" | "hidden">>(categories: readonly C[], chosen: readonly string[] = []): C[] =>
  categories.filter((c) => !c.hidden || chosen.includes(c.id));
