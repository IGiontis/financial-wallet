import { useMemo, useState, type ReactNode } from "react";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { celebrateSave, joinFlash, useSavedFlash } from "../../shared/feedback/saveFeedback";
import { Alert, Modal, ModalHeader, ModalBody, ModalFooter } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { Skeleton, SkeletonRows } from "../../shared/components/Skeletons";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../shared/hooks/usePageLoad";
import { FiEdit2, FiGitMerge, FiTrash2 } from "react-icons/fi";
import { categoryAliases, groupCategories, type CategoryGroup, type CategoryScope } from "../../shared/utils/categoryNames";
import { categoryLabel } from "../../shared/utils/categories";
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
import { categoryUsage, totalUsage, type CategoryUsage } from "./categoryUsage";
import { typesToAdd } from "./categoryScope";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useLoadMore } from "../../shared/hooks/useLoadMore";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { SearchInput } from "../../shared/components/SearchInput";
import { RowMenu, type RowMenuEntry } from "../../shared/components/RowMenu";
import { CategoryMergeModal } from "../names/CategoryMergeModal";
import { SimilarPairs } from "../names/SimilarPairs";
import { groupKey, mergeTargets, type CategoryMergePlan } from "../names/categoryMerge";
import { useMergeCategories } from "../names/useNameActions";
import styles from "../names/css/Names.module.css";
import segmented from "../../shared/css/Segmented.module.css";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { RowsShift } from "../../shared/motion/RowsShift";

/** The three columns, in the order the owner picked: the column IS the type (no badge). */
const COLUMNS: { scope: CategoryScope; label: string }[] = [
  { scope: "expense", label: "names.colExpense" },
  { scope: "income", label: "names.colIncome" },
  { scope: "both", label: "names.colBoth" },
];

/** The kinds of record the delete dialog names, in the order it names them. */
const USAGE_KINDS: (keyof CategoryUsage)[] = ["transactions", "bills", "incomes", "plannerLines", "goals"];

/** Rows drawn at a time; the next ones arrive as the end comes into view. */
const PAGE = 40;

/**
 * Everything that can point at a category, from what the app already holds:
 * nothing is read to ask. `ready` once each list has arrived — counting
 * against a list still on its way would let a category in use be deleted.
 * `stored` carries the incomes and Planner lines as stored, for a merge to
 * rewrite: every entry, untouched but for its category.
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
 * «Κατηγορίες» on the «Δικαιούχοι & κατηγορίες» page (Settings links here):
 * every category, built-in and the user's own, with how many transactions each
 * carries. The user's own can be edited (a rename is one write — a record keeps
 * the category's id, not its name), merged into another, or deleted while
 * nothing uses them (item 28's guard).
 *
 * The built-in ones are shared documents, so they are listed to read and to
 * merge into, never edited. Listed by group rather than by document, so a
 * category that works both ways is one row, in the «Και τα δύο» column: three
 * columns by type (owner's option Β, 2026-11-16) — chips on a phone.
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
  const deleteGuard = useOfflineGuard("delete");
  const { ready: usageReady, sources, stored } = useUsageSources();

  const [editing, setEditing] = useState<CategoryGroup | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CategoryGroup | null>(null);
  const [merging, setMerging] = useState<{ drop: CategoryGroup; into?: CategoryGroup } | null>(null);
  const [query, setQuery] = useState("");

  const label = (g: CategoryGroup) => categoryLabel(g.name, t);
  const groups = useMemo(() => groupCategories(categories).sort((a, b) => categoryLabel(a.name, t).localeCompare(categoryLabel(b.name, t))), [categories, t]);
  const shown = useMemo(() => (query.trim() ? groups.filter((g) => matchesQuery([categoryLabel(g.name, t), g.name], query)) : groups), [groups, query, t]);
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
  const countOf = (g: CategoryGroup) => g.members.reduce((sum, m) => sum + (counts.get(m.id) ?? 0), 0);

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
  const defaultCount = categories.filter((c) => c.isDefault).length;
  const hasOwn = categories.some((c) => !c.isDefault);

  // A new name is checked against the list: not before it has come.
  usePageAdd(t("categories.new"), () => load === "ready" && setCreating(true));

  // Both halves of a «both» at once: a pair is deleted together, so it is in
  // use if either half is.
  const usage = useMemo(() => (deleteTarget && usageReady ? categoryUsage(deleteTarget.members.map((m) => m.id), sources) : null), [deleteTarget, usageReady, sources]);
  const inUse = usage !== null && totalUsage(usage) > 0;

  // The online-only ones (delete, merge) run once and wait for the server,
  // 7 s at most (`answerOrLetGo`): the dialog is locked meanwhile, then lets
  // go and the category stays disabled until the answer, which the toast says
  // (`.claude/rules/ui.md`).
  const [runDelete, deleting] = useRunOnce();
  const confirmDelete = () =>
    runDelete(() => {
      if (!deleteTarget || usage === null || inUse) return;
      const group = deleteTarget;
      const ids = group.members.map((m) => m.id);
      return answerOrLetGo(() => deleteCategory.mutateAsync(ids), {
        records: ids.map((id) => ["categories", id] as const),
        close: () => setDeleteTarget((open) => (open && groupKey(open) === groupKey(group) ? null : open)),
        succeeded: () => toastDeleted(t("toasts.categoryDeleted", { name: label(group) })),
        failed: () => toast.error(t("toasts.categoryDeleteFailed")),
      });
    });
  const closeDelete = () => {
    if (!deleting) setDeleteTarget(null);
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

  // A new category never waits for the server: it is on the list at once, the
  // dialog closes with the toast, and a refusal later takes it off and says so
  // (`saveWithoutWaiting`).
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
   * Saves an edit. Widening to «both» is the existing documents updated first,
   * then the missing half created under the new name — in that order, so a
   * failure in between leaves a one-sided category with its new name rather
   * than two halves that no longer match and list as two categories.
   */
  // Never waits for the server either: both writes are queued in that order
  // (Firestore sends a device's writes in the order made) and on screen at
  // once; a refusal puts the list back and says so.
  const [runEdit, savingEdit] = useRunOnce();
  const saveEdit = (group: CategoryGroup, values: { name: string; icon: string; scope: CategoryScope }) =>
    runEdit(() => {
      const fields = { name: values.name, icon: values.icon };
      const missing = typesToAdd(group.scope, values.scope);
      const failed = () => toast.error(t("toasts.categorySaveFailed"));
      void saveWithoutWaiting(updateCategory, { categoryIds: group.members.map((m) => m.id), data: fields }, failed);
      for (const type of missing) void saveWithoutWaiting(createCategory, { name: fields.name, icon: fields.icon, scope: type }, failed);
      celebrateSave({ kind: "edit", collection: "categories", id: group.members[0]?.id });
      toast.success(t("toasts.categoryUpdated", { name: values.name }));
      setEditing(null);
    });

  const entries = (group: CategoryGroup): RowMenuEntry[] => [
    { label: t("common.edit"), icon: <FiEdit2 aria-hidden />, onSelect: () => setEditing(group) },
    { label: t("names.mergeInto"), icon: <FiGitMerge aria-hidden />, onSelect: () => setMerging({ drop: group }) },
    { label: t("common.delete"), icon: <FiTrash2 aria-hidden />, danger: true, onSelect: () => setDeleteTarget(group) },
  ];

  // Loading: the intro and the search as they will be, then the three columns of rows (one on a
  // phone, under the bar of kinds) — not four bare rows where three columns will stand (R52).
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

  return (
    <>
      <p className={styles.intro}>{t("names.categoriesIntro")}</p>

      {/* The «+» is the header's, as on every page (NamesPage, 2026-12-09); the search has the row. */}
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

      {shown.length === 0 ? (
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
                  return (
                    <li key={groupKey(group)} className={`${styles.row} ${joinFlash(group.members.map((m) => categoryFlash(m.id)))}`}>
                      <span className={styles.icon} aria-hidden>
                        {group.icon ?? "🧾"}
                      </span>
                      <span className={styles.name}>{label(group)}</span>
                      <span className={styles.meta}>
                        {usageReady ? t("names.records", { count: countOf(group) }) : "…"}
                        {!own && <span className="d-block">{t("names.builtInTag")}</span>}
                      </span>
                      {own ? <RowMenu label={t("names.rowActions", { name: label(group) })} entries={entries(group)} /> : <span className={styles.menuSpace} aria-hidden />}
                    </li>
                  );
                }}
              </CategoryColumn>
            ))}
          </RowsShift>
        </>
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
          category={editing}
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

      <Modal isOpen={!!deleteTarget} toggle={closeDelete} backdrop={deleting ? "static" : true} keyboard={!deleting} centered>
        <ModalHeader toggle={deleting ? undefined : closeDelete}>{t("categories.deleteTitle")}</ModalHeader>
        <ModalBody>
          {usage === null ? (
            <Skeleton height={14} count={2} />
          ) : inUse ? (
            /* Refused rather than cascaded (item 28): deleting would leave those
               records with a category that no longer resolves. What should
               happen to them instead is still the owner's open question. */
            <Alert color="warning" className="mb-0" style={{ fontSize: "var(--fs-text)" }} data-testid="category-in-use">
              <p className="mb-1">{t("categories.deleteUsedBy", { name: deleteTarget ? label(deleteTarget) : "" })}</p>
              <ul className="mb-2 ps-3">
                {USAGE_KINDS.filter((kind) => usage[kind] > 0).map((kind) => (
                  <li key={kind}>{t(`categories.usage${kind[0].toUpperCase()}${kind.slice(1)}`, { count: usage[kind] })}</li>
                ))}
              </ul>
              <p className="mb-0">{t("categories.deleteUsedHint")}</p>
            </Alert>
          ) : (
            <p className="mb-0" style={{ fontSize: "var(--fs-lead)" }}>
              {t("categories.deleteConfirm", { name: deleteTarget ? label(deleteTarget) : "" })}
              {deleteTarget?.scope === "both" && <span className="d-block text-body-secondary mt-1" style={{ fontSize: "var(--fs-small)" }}>{t("categories.deleteBothNote")}</span>}
            </p>
          )}
        </ModalBody>
        {/* Refused: nothing to answer, the × closes it. */}
        {!inUse && (
          <ModalFooter>
            <ActionButton intent="cancel" onClick={closeDelete} disabled={deleting}>
              {t("common.cancel")}
            </ActionButton>
            {usage !== null && (
              <ActionButton intent="destroy" onClick={() => void confirmDelete()} disabled={deleting || deleteGuard.locked} title={deleteGuard.reason} aria-busy={deleting || undefined}>
                {deleting ? t("common.deleting") : t("common.delete")}
              </ActionButton>
            )}
          </ModalFooter>
        )}
      </Modal>
    </>
  );
}

/**
 * One type's column: its title with how many it holds (wide screens; on a
 * phone the chip says it), its own list, drawn a page at a time. `chosen`
 * only matters on a phone, where the other two are hidden.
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
