import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SearchInput } from "../../shared/components/SearchInput";
import type { Category } from "../../shared/types/IndexTypes";
import { categoryLabel } from "../../shared/utils/categories";
import { matchesQuery, searchQuery } from "../../shared/utils/search";
import styles from "./css/CategoryPicker.module.css";

/**
 * Several categories at once, as the same cards `CategoryPicker` shows for one
 * (owner, 2026-12-08, design Α — the checkbox list «είναι hard»): a limit's
 * categories. A chosen card is the picker's chosen card with a ✓; the search
 * box is the one every search uses (`matchesQuery`).
 *
 * A category another limit already has (`takenBy`) is listed last, faded and
 * dashed, with that limit's name, and cannot be pressed — one category, one
 * limit, or the money would count twice. The ones already chosen when it opened
 * come first; the order does not move while the reader taps.
 */
export default function CategoryMultiPicker({
  categories,
  selected,
  onToggle,
  takenBy,
  ownerId,
  label,
}: {
  /** The side to list is the caller's: pass only those. */
  categories: Category[];
  selected: string[];
  onToggle: (categoryId: string) => void;
  /** Which other line has a category, by that line's name. */
  takenBy?: Map<string, { id: string; label: string }>;
  /** The line being edited: its own categories are not «taken». */
  ownerId?: string;
  /** Names the group for a screen reader. */
  label: string;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  // Chosen-first is decided once, from what it opened with, so a tap never moves a card.
  const [openedWith] = useState(() => new Set(selected));
  const chosen = new Set(selected);
  const takenOf = (id: string) => {
    const owner = takenBy?.get(id);
    return owner && owner.id !== ownerId ? owner : undefined;
  };

  const visible = useMemo(() => {
    const search = searchQuery(query);
    const rank = (c: Category) => (takenOf(c.id) ? 2 : openedWith.has(c.id) ? 0 : 1);
    return categories
      .filter((c) => matchesQuery([categoryLabel(c.name, t), c.name], search))
      .sort((a, b) => rank(a) - rank(b) || categoryLabel(a.name, t).localeCompare(categoryLabel(b.name, t)));
    // `takenOf` reads `takenBy` and `ownerId`, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, query, t, openedWith, takenBy, ownerId]);

  return (
    <div>
      <SearchInput size="sm" block className="mb-2" value={query} onChange={setQuery} placeholder={t("categories.filterPlaceholder")} />
      <p className={styles.chosenCount} aria-live="polite">
        {t("categories.chosenCount", { count: selected.length })}
      </p>
      {visible.length === 0 ? (
        <p className={styles.empty}>{t("categories.noneMatch")}</p>
      ) : (
        <div className={styles.grid} role="group" aria-label={label}>
          {visible.map((category) => {
            const owner = takenOf(category.id);
            const on = chosen.has(category.id);
            const name = categoryLabel(category.name, t);
            return (
              <button
                key={category.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={!!owner}
                aria-label={owner ? `${name} · ${t("planner.lineCategoryTaken", { name: owner.label })}` : name}
                className={`${styles.card} ${on ? styles.cardSelected : ""} ${owner ? styles.cardTaken : ""}`}
                onClick={() => onToggle(category.id)}
              >
                {on && (
                  <span className={styles.cardCheck} aria-hidden>
                    ✓
                  </span>
                )}
                <span className={styles.cardIcon} aria-hidden>
                  {category.icon ?? "🧾"}
                </span>
                <span className={styles.cardName}>{name}</span>
                {owner && <span className={styles.cardTakenBy}>{t("planner.lineCategoryTaken", { name: owner.label })}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
