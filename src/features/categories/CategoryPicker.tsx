import { useMemo, useState } from "react";
import { SearchInput } from "../../shared/components/SearchInput";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Category } from "../../shared/types/IndexTypes";
import { categoryLabel } from "../../shared/utils/categories";
import { offeredCategories } from "../../shared/utils/categoryPresets";
import { matchesQuery, searchQuery } from "../../shared/utils/search";
import NewCategoryButton from "./NewCategoryButton";
import { settingsTabPath } from "../settings/settingsTabs";
import styles from "./css/CategoryPicker.module.css";
import press from "../../shared/css/PressArea.module.css";
import { FREQUENT } from "./frequentCategories";

type PickerType = "expense" | "income";

interface CategoryPickerProps {
  categories: Category[];
  /** Currently selected category id, or "" for none. */
  value: string;
  /** Which side to list. Settled by the caller before the picker is shown. */
  type: PickerType;
  onChange: (categoryId: string, category: Category) => void;
  invalid?: boolean;
  /**
   * Beside the filter: a «+» that makes a category on the spot; `"link"` only a small way to where categories are managed
   * (none is made halfway through writing down money); `"tile"` the «+» as the first square, «Νέα».
   */
  manage?: "create" | "link" | "tile";
  /**
   * The ids picked most lately, most used first (`frequentCategoryIds`): shown under «Συχνές», the rest A–Ω. While searching,
   * one list, these first.
   */
  frequent?: readonly string[];
  /** The heading over the ones shown first, when they are not «Συχνές». */
  topTitle?: string;
  /** An answer that is no category, beside the ones shown first. */
  other?: { icon: string; label: string; selected: boolean; onChoose: () => void };
}

/**
 * Picking a category from the side the caller has already settled. Cards with icons and a filter box: a native list of
 * thirty is scrolled blind.
 */
export default function CategoryPicker({ categories, value, type, onChange, invalid, manage = "create", frequent = [], topTitle, other }: CategoryPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const search = searchQuery(query);
    return offeredCategories(categories, [value])
      .filter((c) => c.type === type)
      .filter((c) => matchesQuery([categoryLabel(c.name, t), c.name], search))
      .sort((a, b) => categoryLabel(a.name, t).localeCompare(categoryLabel(b.name, t)));
  }, [categories, value, type, query, t]);
  // The frequent ones that are here, in their order; the rest A–Ω under them.
  const top = useMemo(() => frequent.map((id) => visible.find((c) => c.id === id)).filter((c): c is Category => !!c), [frequent, visible]);
  const rest = useMemo(() => visible.filter((c) => !top.includes(c)), [visible, top]);
  // Searching: one list, the frequent ones first — no line to look past.
  const split = (top.length > 0 || !!other) && query.trim() === "";

  const tile = (key: string, icon: string, name: string, selected: boolean, onClick: () => void) => (
    <button key={key} type="button" role="option" aria-selected={selected} className={`${styles.card} ${selected ? styles.cardSelected : ""}`} onClick={onClick}>
      <span className={styles.cardIcon} aria-hidden>
        {icon}
      </span>
      <span className={styles.cardName}>{name}</span>
    </button>
  );
  const card = (category: Category) => tile(category.id, category.icon ?? "🧾", categoryLabel(category.name, t), category.id === value, () => onChange(category.id, category));
  const create = (asTile?: boolean) => (
    <NewCategoryButton
      categories={categories}
      type={type}
      size="sm"
      tileClass={asTile ? `${styles.card} ${styles.cardNew}` : undefined}
      onCreated={(created) => onChange(created.id, created)}
    />
  );

  return (
    <div className={invalid ? styles.wrapInvalid : undefined}>
      {/* On a narrow phone the link or «+» goes to the line under the box, so it keeps room for its words. */}
      <div className="d-flex flex-wrap gap-2 mb-2 align-items-center">
        <SearchInput size="sm" block className={styles.search} value={query} onChange={setQuery} placeholder={t("categories.filterPlaceholder")} />
        {manage === "link" ? (
          <Link to={settingsTabPath("data")} className={`small text-nowrap flex-shrink-0 ms-auto ${press.area}`}>
            {t("categories.manageLink")}
          </Link>
        ) : (
          manage === "create" && create()
        )}
      </div>

      {visible.length === 0 ? (
        <>
          <p className={styles.empty}>{t("categories.noneMatch")}</p>
          {manage === "tile" && <div className={styles.grid}>{create(true)}</div>}
        </>
      ) : (
        <div className={styles.scroll} role="listbox">
          {split ? (
            <>
              <div role="group" aria-labelledby={`frequent-${type}`}>
                <p className={styles.groupHead} id={`frequent-${type}`}>
                  {topTitle ?? (
                    <>
                      {t("categories.frequent")} <span className={styles.groupHint}>· {t("categories.frequentWhen", { count: FREQUENT.months })}</span>
                    </>
                  )}
                </p>
                <div className={styles.grid}>
                  {top.map(card)}
                  {other && tile("other", other.icon, other.label, other.selected, other.onChoose)}
                </div>
              </div>
              {(rest.length > 0 || manage === "tile") && (
                <div role="group" aria-labelledby={`all-${type}`}>
                  <p className={styles.divider} id={`all-${type}`}>
                    {t("categories.allAZ")}
                  </p>
                  <div className={styles.grid}>
                    {manage === "tile" && create(true)}
                    {rest.map(card)}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className={styles.grid}>
              {manage === "tile" && create(true)}
              {[...top, ...rest].map(card)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
