import { useMemo, useState } from "react";
import { SearchInput } from "../../shared/components/SearchInput";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Category } from "../../shared/types/IndexTypes";
import { categoryLabel } from "../../shared/utils/categories";
import { matchesQuery, searchQuery } from "../../shared/utils/search";
import NewCategoryButton from "./NewCategoryButton";
import { settingsTabPath } from "../settings/settingsTabs";
import styles from "./css/CategoryPicker.module.css";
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
   * Beside the filter: a «+» that makes a category on the spot, or (`"link"`)
   * only a small way to where categories are managed — the owner's rule for
   * the new income / expense flows: a category is not made halfway through
   * writing down money. `"tile"`: the «+» as the first square of all the categories, «Νέα».
   */
  manage?: "create" | "link" | "tile";
  /**
   * The ids picked most lately, most used first (`frequentCategoryIds`): shown
   * first under «Συχνές», then a line and the rest A–Ω (R46, owner's «Α»,
   * 2026-12-08). While searching, one list — these first.
   */
  frequent?: readonly string[];
  /** The heading over the ones shown first, when they are not «Συχνές». */
  topTitle?: string;
  /** An answer that is no category, beside the ones shown first. */
  other?: { icon: string; label: string; selected: boolean; onChoose: () => void };
}

/**
 * Picking a category from the side the caller has already settled.
 *
 * This replaced a `<select>` holding thirty-odd options. On a phone that opened
 * a full-screen native list you scrolled blind — no icons, no grouping. Cards
 * show the icon, which is how people actually recognise these.
 *
 * It used to carry an expense/income tab strip too. Both callers ended up
 * fixing the type before the picker was reached — the add wizard asks it on a
 * screen of its own, and editing cannot swap it at all — so the strip was a
 * control nobody could operate, in two places, and it is gone.
 *
 * The filter box earns its place past a couple of dozen categories: scanning a
 * grid is fast until it isn't, and typing two letters beats scrolling.
 */
export default function CategoryPicker({ categories, value, type, onChange, invalid, manage = "create", frequent = [], topTitle, other }: CategoryPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const search = searchQuery(query);
    return categories
      .filter((c) => c.type === type)
      .filter((c) => matchesQuery([categoryLabel(c.name, t), c.name], search))
      .sort((a, b) => categoryLabel(a.name, t).localeCompare(categoryLabel(b.name, t)));
  }, [categories, type, query, t]);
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
      {/* The box keeps room for its words: on a narrow phone the link or «+» goes
          to the line under it rather than squeezing it to a stub (R10). */}
      <div className="d-flex flex-wrap gap-2 mb-2 align-items-center">
        <SearchInput size="sm" block className={styles.search} value={query} onChange={setQuery} placeholder={t("categories.filterPlaceholder")} />
        {manage === "link" ? (
          <Link to={settingsTabPath("data")} className="small text-nowrap flex-shrink-0 ms-auto">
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
