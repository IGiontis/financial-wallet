import { useMemo, useState, type ReactNode } from "react";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { celebrateSave, joinFlash, useSavedFlash } from "../../shared/feedback/saveFeedback";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { Skeleton, SkeletonRows } from "../../shared/components/Skeletons";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../shared/hooks/usePageLoad";
import { FiChevronDown, FiEdit2, FiEyeOff, FiGitMerge, FiRotateCcw, FiTrash2 } from "react-icons/fi";
import { ActionButton } from "../../shared/buttons";
import { categoryAliases, findScopeDuplicates, groupCategories, type CategoryGroup, type CategoryScope } from "../../shared/utils/categoryNames";
import { categoryLabel } from "../../shared/utils/categories";
import { canHide, seededName } from "../../shared/utils/categoryPresets";
import { similarPairs } from "../../shared/utils/nameMatch";
import { newCategoryIds, useCategories, useCreateCategoryScope, useUpdateCategoryGroup, useDeleteCategoryGroup, useTransactions } from "../transactions/hooks/useTransactions";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { answerOrLetGo } from "../../shared/utils/pendingRecords";
import { matchesQuery } from "../../shared/utils/search";
import { useInvestmentGoals } from "../budget/useInvestments";
import { useBills } from "../bills/useBills";
import { useIncomeList } from "../incomes/useIncomes";
import { INCOMES_KEY } from "../incomes/incomesUtils";
import { useWorkspaceSetting } from "../../shared/hooks/useWorkspaceSetting";
import { PLANNER_KEYS, cleanLines } from "../plannerPage/plannerInputs";
import type { BudgetLine } from "../plannerPage/plannerUtils";
import CategoryModal from "./CategoryModal";
import { CategoryDeleteModal } from "./CategoryDeleteModal";
import { typesToAdd } from "./categoryScope";
import { categoryUsage, totalUsage } from "./categoryUsage";
import { useCategoryPresets } from "./useCategoryPresets";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useLoadMore } from "../../shared/hooks/useLoadMore";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { SearchInput } from "../../shared/components/SearchInput";
import { RowMenu, type RowMenuEntry } from "../../shared/components/RowMenu";
import { CategoryMergeModal } from "../names/CategoryMergeModal";
import { SimilarPairs } from "../names/SimilarPairs";
import { recordsOf } from "../names/CategoryTarget";
import { groupKey, mergeTargets, type CategoryMergePlan } from "../names/categoryMerge";
import { useMergeCategories } from "../names/useNameActions";
import styles from "../names/css/Names.module.css";
import segmented from "../../shared/css/Segmented.module.css";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { RowsShift } from "../../shared/motion/RowsShift";

/** The three columns, in order: the column is the type (no badge). */
const COLUMNS: { scope: CategoryScope; label: string }[] = [
  { scope: "expense", label: "names.colExpense" },
  { scope: "income", label: "names.colIncome" },
  { scope: "both", label: "names.colBoth" },
];

/** Rows drawn at a time; the next ones arrive as the end comes into view. */
const PAGE = 40;

/**
 * Everything that can point at a category, from what the app already holds, with no read. `ready` once each list has
 * arrived: counting against one still on its way would leave records behind. `stored` carries the incomes and
 * Planner lines as stored, for a merge to rewrite.
 */
function useUsageSources() {
  const transactions = useTransactions();
  const bills = useBills();
  const goals = useInvestmentGoals();
  const { incomes, isLoading: incomesLoading } = useIncomeList();
  const [storedLines] = useWorkspaceSetting<BudgetLine[]>(PLANNER_KEYS.lines, []);
  const [storedIncomes] = useWorkspaceSetting<unknown[]>(INCOMES_KEY, []);
  const plannerLines = useMemo(() => cleanLines(storedLines), [storedLines]);
  const ready = transactions.isSuccess && bills.isSuccess && !goals.missing && !goals.isError && !incomesLoading;
  const sources = useMemo(() => ({ transactions: transactions.data ?? [], bills: bills.data ?? [], goals: goals.data, incomes, plannerLines }), [transactions.data, bills.data, goals.data, incomes, plannerLines]);
  const stored = useMemo(
    () => ({ ...sources, incomes: Array.isArray(storedIncomes) ? storedIncomes : [], plannerLines: Array.isArray(storedLines) ? (storedLines as unknown[]) : [] }),
    [sources, storedIncomes, storedLines],
  );
  return { ready, sources, stored };
}

/**
 * Every category with how many transactions each carries. The user's own can be edited (one write: a record keeps the id,
 * not the name), merged, or deleted — its records moved to another first. The ready ones are shared documents: a new name, a new
 * icon or hiding one is this user's alone (`useCategoryPresets`), and the hidden ones wait at the end. Listed by group, so a category that works both ways is one row.
 */
export default function CategoryManager() {
  const { t } = useTranslation();
  const categoriesQuery = useCategories();
  const { data: categories = [] } = categoriesQuery;
  // The skeleton for a few seconds at most, then the tab — see `usePageLoad`.
  const load = usePageLoad(noAnswerYet(categoriesQuery));

  const createCategory = useCreateCategoryScope();
  const updateCategory = useUpdateCategoryGroup();
  const deleteCategory = useDeleteCategoryGroup();
  const mergeCategories = useMergeCategories();
  const { change: changePresets } = useCategoryPresets();
  const deleteGuard = useOfflineGuard("delete");
  const { ready: usageReady, sources, stored } = useUsageSources();

  const [editing, setEditing] = useState<CategoryGroup | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CategoryGroup | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [merging, setMerging] = useState<{ drop: CategoryGroup; into?: CategoryGroup } | null>(null);
  const [query, setQuery] = useState("");

  const label = (g: CategoryGroup) => categoryLabel(g.name, t);
  const all = useMemo(() => groupCategories(categories).sort((a, b) => categoryLabel(a.name, t).localeCompare(categoryLabel(b.name, t))), [categories, t]);
  const isHidden = (g: CategoryGroup) => g.members.every((m) => m.hidden);
  const groups = useMemo(() => all.filter((g) => !isHidden(g)), [all]);
  // A renamed one is found by what it was, too.
  const found = useMemo(() => (query.trim() ? all.filter((g) => matchesQuery([categoryLabel(g.name, t), g.name, ...g.members.map((m) => categoryLabel(seededName(m), t))], query)) : all), [all, query, t]);
  const shown = useMemo(() => found.filter((g) => !isHidden(g)), [found]);
  const hidden = useMemo(() => found.filter(isHidden), [found]);
  // Phones show one column at a time, picked by the chips; wide screens all three.
  const [kind, setKind] = useState<CategoryScope>("expense");
  const byScope = useMemo(() => {
    const cols: Record<CategoryScope, CategoryGroup[]> = { expense: [], income: [], both: [] };
    for (const g of shown) cols[g.scope].push(g);
    return cols;
  }, [shown]);

  // Transactions per category document, counted once from the list held.
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of sources.transactions) if (tx.categoryId) map.set(tx.categoryId, (map.get(tx.categoryId) ?? 0) + 1);
    return map;
  }, [sources.transactions]);
  const countOf = (g: CategoryGroup) => recordsOf(g, counts);

  // Two rows that look like one, where one of them could go into the other.
  const pairs = useMemo(
    () =>
      similarPairs(
        groups,
        (g) => [categoryLabel(g.name, t), ...categoryAliases(g.name)],
        (a, b) => mergeTargets(a.members, b.members) !== null || mergeTargets(b.members, a.members) !== null,
      ),
    [groups, t],
  );

  // The category just made, edited or merged into lights once its dialog has gone.
  const categoryFlash = useSavedFlash("categories", useMemo(() => groups.flatMap((g) => g.members.map((m) => m.id)), [groups]));
  const defaultCount = categories.filter((c) => c.isDefault && !c.hidden).length;
  const hasOwn = categories.some((c) => !c.isDefault);

  // A new name is checked against the list: not before it has come.
  usePageAdd(t("categories.new"), () => load === "ready" && setCreating(true));

  // Delete and merge are online only: the dialog is locked for 7 s at most, then lets go, and the category stays disabled
  // until the answer, which the toast says (`answerOrLetGo`).
  const remove = (group: CategoryGroup, plan?: CategoryMergePlan) => {
    const ids = group.members.map((m) => m.id);
    return answerOrLetGo((): Promise<unknown> => (plan ? mergeCategories.mutateAsync(plan) : deleteCategory.mutateAsync(ids)), {
      records: [...ids, ...Object.values(plan?.pairs ?? {})].map((id) => ["categories", id] as const),
      close: () => setDeleteTarget((open) => (open && groupKey(open) === groupKey(group) ? null : open)),
      succeeded: () => {
        if (plan) celebrateSave({ kind: "edit", collection: "categories", id: Object.values(plan.pairs)[0] });
        toastDeleted(t("toasts.categoryDeleted", { name: label(group) }));
      },
      failed: () => toast.error(t("toasts.categoryDeleteFailed")),
    });
  };

  const hide = (group: CategoryGroup) => {
    changePresets(group.members.map((m) => m.id), { hidden: true });
    toast.success(t("toasts.categoryHidden", { name: label(group) }));
  };
  const unhide = (group: CategoryGroup) => {
    changePresets(group.members.map((m) => m.id), { hidden: undefined });
    celebrateSave({ kind: "edit", collection: "categories", id: group.members[0].id });
  };

  /** Hides a ready one that has records, once they have moved. */
  const moveAndHide = (group: CategoryGroup, plan: CategoryMergePlan) =>
    answerOrLetGo(() => mergeCategories.mutateAsync(plan), {
      records: Object.entries(plan.pairs).flat().map((id) => ["categories", id] as const),
      close: () => setDeleteTarget((open) => (open && groupKey(open) === groupKey(group) ? null : open)),
      succeeded: () => {
        celebrateSave({ kind: "edit", collection: "categories", id: Object.values(plan.pairs)[0] });
        hide(group);
      },
      failed: () => toast.error(t("names.saveFailed")),
    });

  /** Nothing in it: hidden at once, and one press brings it back. With records, asks where they go first. */
  const askHide = (group: CategoryGroup) => (totalUsage(categoryUsage(group.members.map((m) => m.id), sources)) === 0 ? hide(group) : setDeleteTarget(group));

  /** A ready one back to its own name and icon, unless another category has taken the name meanwhile. */
  const restore = (group: CategoryGroup) => {
    const ids = group.members.map((m) => m.id);
    const name = categoryLabel(seededName(group.members[0]), t);
    const taken = findScopeDuplicates(name, group.scope, categories.filter((c) => !ids.includes(c.id)))[0];
    if (taken) return void toast.error(t("categories.duplicateWarning", { name: `${taken.icon ?? ""} ${categoryLabel(taken.name, t)}`.trim() }));
    changePresets(ids, { name: undefined, icon: undefined });
    celebrateSave({ kind: "edit", collection: "categories", id: ids[0] });
    toast.success(t("toasts.categoryUpdated", { name }));
  };

  const merge = (plan: CategoryMergePlan) =>
    answerOrLetGo(() => mergeCategories.mutateAsync(plan), {
      records: [...plan.deleteIds, ...Object.values(plan.pairs)].map((id) => ["categories", id] as const),
      close: () => setMerging(null),
      succeeded: () => {
        celebrateSave({ kind: "edit", collection: "categories", id: Object.values(plan.pairs)[0] });
        toast.success(t("toasts.categoriesMerged"));
      },
      failed: () => toast.error(t("names.saveFailed")),
    });

  // Never waits for the server: on the list at once, the dialog closes with the toast, and a refusal later takes it off and
  // says so.
  const [runCreate, creatingNow] = useRunOnce();
  const create = (values: { name: string; icon: string; scope: CategoryScope }) =>
    runCreate(() => {
      const ids = newCategoryIds(values.scope);
      void saveWithoutWaiting(createCategory, { ...values, ids }, () => toast.error(t("toasts.categorySaveFailed")));
      celebrateSave({ kind: "new", collection: "categories", id: Object.values(ids)[0] });
      toast.success(t("toasts.categoryCreated", { name: values.name }));
      setCreating(false);
    });

  /** The one that goes into the other: one of the user's own, the less used. */
  const mergePair = ([a, b]: [CategoryGroup, CategoryGroup]) => {
    const aIntoB = mergeTargets(a.members, b.members) !== null;
    const bIntoA = mergeTargets(b.members, a.members) !== null;
    const drop = aIntoB && (!bIntoA || countOf(a) <= countOf(b)) ? a : b;
    setMerging({ drop, into: drop === a ? b : a });
  };

  /**
   * Saves an edit. Widening to «both» updates the existing documents first, then creates the missing half: a failure in
   * between leaves a one-sided category with its new name, not two halves that no longer match and list as two.
   */
  // Never waits for the server either: both writes are queued in that order (Firestore sends a device's writes in the order
  // made), and a refusal puts the list back and says so.
  const [runEdit, savingEdit] = useRunOnce();
  const saveEdit = (group: CategoryGroup, values: { name: string; icon: string; scope: CategoryScope }) =>
    runEdit(() => {
      const fields = { name: values.name, icon: values.icon };
      const own = group.members.filter((m) => !m.isDefault).map((m) => m.id);
      const missing = typesToAdd(group.scope, values.scope);
      const failed = () => toast.error(t("toasts.categorySaveFailed"));
      if (own.length > 0) void saveWithoutWaiting(updateCategory, { categoryIds: own, data: fields }, failed);
      // Its own name again is no change of name: it goes on following the language.
      for (const ready of group.members.filter((m) => m.isDefault))
        changePresets([ready.id], {
          name: values.name === categoryLabel(seededName(ready), t) ? undefined : values.name,
          icon: values.icon === (ready.seed ? ready.seed.icon : ready.icon) ? undefined : values.icon,
        });
      for (const type of missing) void saveWithoutWaiting(createCategory, { name: fields.name, icon: fields.icon, scope: type }, failed);
      celebrateSave({ kind: "edit", collection: "categories", id: group.members[0]?.id });
      toast.success(t("toasts.categoryUpdated", { name: values.name }));
      setEditing(null);
    });

  const readyEntries = (group: CategoryGroup): RowMenuEntry[] => [
    { label: t("categories.editReady"), icon: <FiEdit2 aria-hidden />, onSelect: () => setEditing(group) },
    ...(group.members.some((m) => m.seed) ? [{ label: t("categories.restore"), icon: <FiRotateCcw aria-hidden />, onSelect: () => restore(group) }] : []),
    // Not before every list has come: what uses it decides whether it asks.
    ...(group.members.every(canHide) ? [{ label: t("categories.hide"), icon: <FiEyeOff aria-hidden />, disabled: !usageReady, onSelect: () => askHide(group) }] : []),
  ];

  const entries = (group: CategoryGroup): RowMenuEntry[] => [
    { label: t("common.edit"), icon: <FiEdit2 aria-hidden />, onSelect: () => setEditing(group) },
    { label: t("names.mergeInto"), icon: <FiGitMerge aria-hidden />, onSelect: () => setMerging({ drop: group }) },
    { label: t("common.delete"), icon: <FiTrash2 aria-hidden />, danger: true, onSelect: () => setDeleteTarget(group) },
  ];

  /** What a renamed ready one was called, for its row; undefined when its name is its own. */
  const wasCalled = (group: CategoryGroup) => {
    const was = group.members.find((m) => m.seed && m.seed.name !== m.name);
    return was && categoryLabel(seededName(was), t);
  };

  // Loading: the intro and the search as they will be, then the three columns of rows (one on a phone, under the bar of
  // kinds).
  if (load === "loading")
    return (
      <div aria-busy>
        <p className={styles.intro}>{t("names.categoriesIntro")}</p>
        <div className={styles.toolbar}>
          <Skeleton height={38} style={{ borderRadius: "var(--radius-field)" }} />
        </div>
        <Skeleton height={12} width="40%" className="mb-3" />
        <Skeleton height={34} className="d-md-none mb-3" style={{ borderRadius: "var(--radius-choice)" }} />
        <div className={styles.columns}>
          {[0, 1, 2].map((i) => (
            <div key={i} className={`${styles.column} ${i === 0 ? "" : "d-none d-md-block"}`}>
              <Skeleton height={16} width="50%" className="mb-2 d-none d-md-block" />
              <SkeletonRows count={5} />
            </div>
          ))}
        </div>
      </div>
    );
  // Still nothing: a quiet line, never «no categories». The «+» waits for the
  // list — a new name is checked against the ones already there.
  if (load === "waiting")
    return (
      <>
        <p className={styles.intro}>{t("names.categoriesIntro")}</p>
        <PageWaiting />
      </>
    );

  const hiddenOpen = showHidden || !!query.trim();

  return (
    <>
      <p className={styles.intro}>{t("names.categoriesIntro")}</p>

      {/* The «+» is the header's, as on every page (NamesPage); the search has the row. */}
      <div className={styles.toolbar}>
        <SearchInput value={query} onChange={setQuery} placeholder={t("names.categorySearch")} ariaLabel={t("names.categorySearch")} />
      </div>
      <p className="text-body-secondary mb-3" style={{ fontSize: "var(--fs-small)" }}>
        {t("categories.builtInCount", { count: defaultCount })}
        {!hasOwn && ` · ${t("categories.noneYet")}`}
      </p>

      {!query.trim() && usageReady && (
        <SimilarPairs
          pairs={pairs}
          render={(g: CategoryGroup) => (
            <>
              {g.icon ?? "🧾"} {label(g)} <span className="text-body-secondary">({countOf(g)})</span>
            </>
          )}
          keyOf={groupKey}
          onMerge={mergePair}
        />
      )}

      {found.length === 0 ? (
        <p className="text-body-secondary mb-0" style={{ fontSize: "var(--fs-text)" }}>
          {t("names.noMatch")}
        </p>
      ) : (
        <>
          {/* Phones: the columns become filter chips, one list at a time. */}
          <div className={`${segmented.group} ${styles.chips} d-md-none mb-3`} role="group" aria-label={t("names.typeFilter")}>
            {COLUMNS.map((col) => (
              <button
                key={col.scope}
                type="button"
                aria-pressed={kind === col.scope}
                className={`${segmented.item} ${styles.chip} ${kind === col.scope ? segmented.active : ""}`}
                onClick={() => setKind(col.scope)}
              >
                {t(col.label)} <span className={styles.chipCount}>{byScope[col.scope].length}</span>
              </button>
            ))}
          </div>
          <RowsShift by={query} className={styles.columns}>
            {COLUMNS.map((col) => (
              <CategoryColumn key={col.scope} id={`categories-col-${col.scope}`} title={t(col.label)} items={byScope[col.scope]} chosen={kind === col.scope} resetKey={query}>
                {(group) => {
                  const own = group.members.every((m) => !m.isDefault);
                  const was = wasCalled(group);
                  return (
                    <li key={groupKey(group)} className={`${styles.row} ${joinFlash(group.members.map((m) => categoryFlash(m.id)))}`}>
                      <span className={styles.icon} aria-hidden>
                        {group.icon ?? "🧾"}
                      </span>
                      <span className={styles.name}>
                        {label(group)}
                        {was && <span className={styles.was}>{t("categories.was", { name: was })}</span>}
                      </span>
                      <span className={styles.meta}>
                        {usageReady ? t("names.records", { count: countOf(group) }) : "…"}
                        {!own && <span className="d-block">{t("names.builtInTag")}</span>}
                      </span>
                      <RowMenu label={t("common.rowActions", { name: label(group) })} entries={own ? entries(group) : readyEntries(group)} />
                    </li>
                  );
                }}
              </CategoryColumn>
            ))}
          </RowsShift>
        </>
      )}

      {hidden.length > 0 && (
        <section className={styles.hidden}>
          {/* A search that finds a hidden one opens them. */}
          <button type="button" className={styles.hiddenHead} aria-expanded={hiddenOpen} onClick={() => setShowHidden(!showHidden)}>
            <FiEyeOff aria-hidden />
            <span>{t("categories.hiddenTitle")}</span>
            <span className={styles.columnCount}>{hidden.length}</span>
            <FiChevronDown aria-hidden className={styles.hiddenArrow} />
          </button>
          {hiddenOpen && (
            <ul className={`${styles.list} ${styles.hiddenRows}`} aria-label={t("categories.hiddenTitle")}>
              {hidden.map((group) => (
                <li key={groupKey(group)} className={styles.row}>
                  <span className={styles.icon} aria-hidden>
                    {group.icon ?? "🧾"}
                  </span>
                  <span className={styles.name}>
                    {label(group)}
                    <span className={styles.was}>{t(COLUMNS.find((col) => col.scope === group.scope)!.label)}</span>
                  </span>
                  <ActionButton type="button" intent="secondary" size="sm" aria-label={t("categories.unhideNamed", { name: label(group) })} onClick={() => unhide(group)}>
                    {t("categories.unhide")}
                  </ActionButton>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {creating && (
        <CategoryModal
          existing={categories}
          scope="expense"
          isSaving={creatingNow}
          onClose={() => setCreating(false)}
          onUseExisting={(_category, name) => {
            setCreating(false);
            setQuery(name);
          }}
          onSubmit={(values) => void create(values)}
        />
      )}

      {editing && (
        <CategoryModal
          existing={categories}
          scope={editing.scope}
          category={editing.members.some((m) => m.isDefault) ? { ...editing, name: label(editing) } : editing}
          isSaving={savingEdit}
          onClose={() => setEditing(null)}
          onSubmit={(values) => void saveEdit(editing, values)}
        />
      )}

      {merging && (
        <CategoryMergeModal
          drop={merging.drop}
          into={merging.into}
          groups={groups}
          sources={stored}
          counts={counts}
          locked={deleteGuard.locked}
          lockReason={deleteGuard.reason}
          onClose={() => setMerging(null)}
          onMerge={merge}
        />
      )}

      {deleteTarget && (
        <CategoryDeleteModal
          drop={deleteTarget}
          hiding={deleteTarget.members.every((m) => m.isDefault)}
          groups={groups}
          sources={usageReady ? sources : null}
          stored={stored}
          counts={counts}
          locked={deleteGuard.locked}
          lockReason={deleteGuard.reason}
          onClose={() => setDeleteTarget(null)}
          onDelete={async () => {
            if (!deleteTarget.members.every((m) => m.isDefault)) return remove(deleteTarget);
            hide(deleteTarget);
            setDeleteTarget(null);
          }}
          onMove={(plan) => (plan.deleteIds.length === 0 ? moveAndHide(deleteTarget, plan) : remove(deleteTarget, plan))}
        />
      )}
    </>
  );
}

/**
 * One type's column: its title with how many it holds, its own list, a page at a time. `chosen` only matters on a phone,
 * where the others are hidden.
 */
function CategoryColumn({ id, title, items, chosen, resetKey, children }: { id: string; title: string; items: CategoryGroup[]; chosen: boolean; resetKey: unknown; children: (group: CategoryGroup) => ReactNode }) {
  const { t } = useTranslation();
  const { limit, hasMore, more, sentinel } = useLoadMore(items.length, PAGE, resetKey);
  return (
    <section className={`${styles.column} ${chosen ? "" : "d-none d-md-block"}`} aria-labelledby={id}>
      <h2 id={id} className={`stat-head ${styles.columnHead} d-none d-md-flex`}>
        <span>{title}</span> <span className={styles.columnCount}>{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="text-body-secondary mb-0" style={{ fontSize: "var(--fs-text)" }}>
          {t("names.colEmpty")}
        </p>
      ) : (
        <ul className={styles.list} aria-label={title}>
          {items.slice(0, limit).map(children)}
        </ul>
      )}
      {hasMore && (
        <>
          <div ref={sentinel} aria-hidden />
          <button type="button" className="btn btn-outline-secondary btn-sm w-100 mt-2" onClick={more}>
            {t("names.more", { count: items.length - limit })}
          </button>
        </>
      )}
    </section>
  );
}
