import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { addMonths, startOfMonth } from "date-fns";
import { FiAlertTriangle, FiCheckCircle } from "react-icons/fi";
import { PageShell } from "../../shared/components/PageShell";
import { PageHeader } from "../../shared/components/PageHeader";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { MonthNav } from "../../shared/components/MonthNav";
import { Skeleton, SkeletonCard } from "../../shared/components/Skeletons";
import { noAnswerYet, usePageLoad } from "../../shared/hooks/usePageLoad";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { useToday } from "../../shared/hooks/useToday";
import { useWorkspaceMissing, useWorkspaceSetting } from "../../shared/hooks/useWorkspaceSetting";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { celebrateSave, sendOff, useSavedFlash } from "../../shared/feedback/saveFeedback";
import { useCategories, useTransactions } from "../transactions/hooks/useTransactions";
import { cleanLines, lineFromDraft, PLANNER_KEYS } from "../plannerPage/plannerInputs";
import { categoryOwners } from "../plannerPage/lineSpending";
import type { BudgetLine } from "../plannerPage/plannerUtils";
import EntryEditor, { type EntryDraft } from "../plannerPage/components/EntryEditor";
import LineSpendSheet from "../plannerPage/components/LineSpendSheet";
import { budgetMonth, type LimitRow, type LimitState } from "./budgetMonth";
import styles from "./css/BudgetsPage.module.css";
import { RowMenu } from "../../shared/components/RowMenu";
import { ConfirmSheet } from "../incomes/components/ConfirmSheet";
import { lineWhenLabel } from "../plannerPage/lineWhen";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { useWayBack } from "../../shared/hooks/useWayBack";
import { RollingFigure } from "../../shared/motion/RollingFigure";
import { StepSlide } from "../../shared/motion/StepSlide";

/** How far back the months go — the same two years a limit's own sheet steps through. */
const MONTHS_BACK = 24;

/**
 * «Προϋπολογισμοί» (R30, owner 2026-12-07, design Α): the Planner's limits as a
 * page of their own — one month at a time, what each has taken and what is
 * left, with the month's total on top. Tapping a limit opens its months
 * (`LineSpendSheet`, the Planner's own); «+» adds a limit with the Planner's
 * editor. The lines ARE the Planner's (`planner-lines`): no second store, and
 * whatever changes here changes there.
 */
export function BudgetsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format: formatCurrency } = useCurrencyConverter();
  // The app's one day: «~€/μέρα» moves on at midnight with the page left open (R59).
  const now = useToday();
  // No month picked is the one we are in, so it turns with the calendar.
  const [picked, setPicked] = useState<Date | null>(null);
  const month = useMemo(() => picked ?? startOfMonth(now), [picked, now]);
  const setMonth = (next: Date) => setPicked(next.getTime() === startOfMonth(now).getTime() ? null : next);

  const transactionsQuery = useTransactions();
  const { data: transactions = [] } = transactionsQuery;
  const { data: categories = [] } = useCategories();
  const [storedLines, setLines] = useWorkspaceSetting<BudgetLine[]>(PLANNER_KEYS.lines, []);
  const linesMissing = useWorkspaceMissing(PLANNER_KEYS.lines);
  // The whole stored list, so the old income lines kept there are written back as they were.
  const allLines = useMemo(() => cleanLines(storedLines), [storedLines]);
  const lines = useMemo(() => allLines.filter((l) => l.kind !== "income"), [allLines]);
  const view = useMemo(() => budgetMonth(lines, transactions, month, now), [lines, transactions, month, now]);
  const hasLimits = lines.some((l) => (l.categoryIds?.length ?? 0) > 0);
  const flash = useSavedFlash("plannerLines", useMemo(() => lines.map((l) => l.id), [lines]), "card");

  const [editor, setEditor] = useState<EntryDraft | null>(null);
  const [viewLine, setViewLine] = useState<string | null>(null);
  const addLimit = () => setEditor({ label: "", amount: "" });
  usePageAdd(t("budgets.add"), addLimit);

  const openEditor = (line: BudgetLine) =>
    setEditor({ id: line.id, label: line.label, amount: String(line.amount), from: line.from, to: line.to, yearly: line.yearly, until: line.until, months: line.months, categoryIds: line.categoryIds });

  const save = (draft: EntryDraft) => {
    const entry = lineFromDraft(draft, t("planner.lineFallbackName"));
    setLines(draft.id ? allLines.map((l) => (l.id === draft.id ? entry : l)) : [...allLines, entry]);
    celebrateSave({ kind: draft.id ? "edit" : "new", collection: "plannerLines", id: entry.id });
    toast.success(t(draft.id ? "toasts.plannerLineUpdated" : "toasts.plannerLineAdded", { name: entry.label }));
    setEditor(null);
  };

  const way = useWayBack("plannerLines");
  const closeEditor = () => {
    setEditor(null);
    way.back();
  };

  const removeLine = (id: string, label: string) => {
    way.done();
    sendOff("plannerLines", id);
    setLines(allLines.filter((l) => l.id !== id));
    setEditor(null);
    setViewLine(null);
    toastDeleted(t("toasts.plannerLineDeleted", { name: label || t("planner.lineFallbackName") }));
  };
  // A limit of the grey list, asked about before it goes (its ⋮ → «Διαγραφή»).
  const [deleting, setDeleting] = useState<BudgetLine | null>(null);

  const load = usePageLoad(noAnswerYet(transactionsQuery) || linesMissing);
  const header = <PageHeader title={t("budgets.title")} subtitle={t("budgets.subtitle")} addLabel={t("budgets.add")} onAdd={addLimit} addDisabled={linesMissing} />;

  const editorDialog = editor && (
    <EntryEditor
      mode="line"
      draft={editor}
      formatCurrency={formatCurrency}
      categories={categories}
      takenBy={categoryOwners(lines)}
      onDelete={editor.id && !editor.categoryIds?.length ? () => removeLine(editor.id!, editor.label) : undefined}
      onSave={(draft) => save(draft)}
      onClose={closeEditor}
    />
  );

  if (load === "loading") {
    return (
      // The page's own header and month bar, the month's total, then the limits two to a row
      // from a laptop up, as the list lays them (R52).
      <PageShell>
        {header}
        <MonthNav month={month} onChange={setMonth} first={addMonths(startOfMonth(now), -MONTHS_BACK)} now={now} />
        <div aria-busy>
          <SkeletonCard className="mb-3">
            <Skeleton height={14} width="30%" />
            <Skeleton height={28} width="50%" style={{ marginTop: 6 }} />
            <Skeleton height={8} style={{ marginTop: 10 }} />
          </SkeletonCard>
          <ul className={styles.list}>
            {[0, 1, 2, 3].map((i) => (
              <li key={i}>
                <SkeletonCard>
                  <Skeleton height={16} width="45%" />
                  <Skeleton height={8} style={{ marginTop: 10 }} />
                  <Skeleton height={12} width="60%" style={{ marginTop: 10 }} />
                </SkeletonCard>
              </li>
            ))}
          </ul>
        </div>
      </PageShell>
    );
  }
  if (load === "waiting") {
    return (
      <PageShell>
        {header}
        <PageWaiting />
        {editorDialog}
      </PageShell>
    );
  }

  const current = month.getTime() === startOfMonth(now).getTime();
  const over = view.left < 0;

  return (
    <PageShell>
      {header}

      {!hasLimits ? (
        // The true empty state: an invitation with the page's add.
        <section className={`card ${styles.empty}`}>
          <div className="card-body p-4 text-center">
            <h2 className="h6 fw-semibold mb-2">{t("budgets.emptyTitle")}</h2>
            <p className="small text-body-secondary mb-3">{t("budgets.emptyBody")}</p>
            <button type="button" className="btn btn-primary" onClick={addLimit}>
              {t("budgets.add")}
            </button>
          </div>
        </section>
      ) : (
        <>
          <MonthNav month={month} onChange={setMonth} first={addMonths(startOfMonth(now), -MONTHS_BACK)} now={now} />

          {view.rows.length > 0 ? (
            <StepSlide at={month.getTime()}>
              {/* The month as a whole: what went, of what was allowed, and what is left. */}
              <section className={`card mb-3 ${styles.total}`} aria-label={t("budgets.spent")}>
                <div className="card-body">
                  <div className={styles.totalLabel}>{t("budgets.spent")}</div>
                  <div className={styles.totalFigure}>
                    <RollingFigure>{formatCurrency(view.spent)}</RollingFigure> <span className={styles.totalOf}>{t("budgets.ofLimit", { amount: formatCurrency(view.limit) })}</span>
                  </div>
                  <Bar share={view.limit > 0 ? view.spent / view.limit : 0} state={over ? "over" : "ok"} total />
                  <div className={styles.totalFoot}>
                    {over
                      ? t("budgets.overBy", { amount: formatCurrency(-view.left) })
                      : current && view.daysLeft
                        ? t("budgets.leftDays", { amount: formatCurrency(view.left), count: view.daysLeft })
                        : t("budgets.leftPast", { amount: formatCurrency(view.left) })}
                  </div>
                </div>
              </section>

              <ul className={styles.list} aria-label={t("budgets.title")}>
                {view.rows.map((row) => (
                  <li key={row.line.id}>
                    <LimitCard row={row} current={current} formatCurrency={formatCurrency} className={flash(row.line.id)} onOpen={() => setViewLine(row.line.id)} />
                  </li>
                ))}
              </ul>
            </StepSlide>
          ) : (
            <p className={`small text-body-secondary ${styles.quiet}`}>{t("budgets.noneThisMonth")}</p>
          )}

          {view.unmeasured.length > 0 && (
            <section className={styles.unmeasured} aria-label={t("budgets.unmeasuredTitle")}>
              <div className="stat-head">{t("budgets.unmeasuredTitle")}</div>
              <p className="small text-body-secondary mb-2">{t("budgets.unmeasuredHint")}</p>
              <ul className={styles.list}>
                {view.unmeasured.map((line) => (
                  <li key={line.id}>
                    <button type="button" className={`${styles.card} ${styles.cardQuiet} ${flash(line.id)}`} onClick={() => openEditor(line)}>
                      <span className={styles.name}>{line.label}</span>
                      <span className={styles.limitOnly}>{t("budgets.limitOf", { amount: formatCurrency(line.amount) })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* The limits that do not run in the month shown (owner, 2026-12-09: «μία γκρι
              ενότητα»): a later start, a season of other months, or one that is over —
              said for each, with its ⋮ to change or delete it. They count in nothing above. */}
          {view.elsewhere.length > 0 && (
            <section className={styles.away} aria-label={t("budgets.awayTitle")}>
              <div className="stat-head">{t("budgets.awayTitle")}</div>
              <p className="small text-body-secondary mb-2">{t("budgets.awayHint")}</p>
              <ul className={styles.list}>
                {view.elsewhere.map(({ line, status }) => (
                  <li key={line.id} className={`${styles.awayRow} ${flash(line.id)}`}>
                    <span className={styles.awayText}>
                      <span className={styles.awayName}>
                        {line.label}
                        <span className={styles.awayTag}>{t(status === "later" ? "budgets.awayLater" : "budgets.awayEnded")}</span>
                      </span>
                      <span className={styles.awayWhen}>
                        {[lineWhenLabel(line, t, i18n.resolvedLanguage ?? "en"), t("budgets.limitOf", { amount: formatCurrency(line.amount) })].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <RowMenu
                      label={t("budgets.awayActions", { name: line.label })}
                      entries={[
                        { label: t("common.edit"), onSelect: () => openEditor(line) },
                        { label: t("common.delete"), danger: true, onSelect: () => setDeleting(line) },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className={`small text-body-secondary mt-3 mb-0 ${styles.quiet}`}>{t("budgets.samePlanner")}</p>
        </>
      )}

      {viewLine &&
        (() => {
          const line = lines.find((l) => l.id === viewLine);
          if (!line) return null;
          return (
            <LineSpendSheet
              line={line}
              categories={categories}
              transactions={transactions}
              now={now}
              formatCurrency={formatCurrency}
              locale={lang}
              initialMonth={month}
              onClose={() => setViewLine(null)}
              onEdit={() => {
                way.from(() => setViewLine(line.id));
                setViewLine(null);
                openEditor(line);
              }}
              onDelete={() => removeLine(line.id, line.label)}
            />
          );
        })()}
      {editorDialog}
      {deleting && (
        <ConfirmSheet
          title={t("budgets.deleteTitle")}
          body={t("budgets.deleteBody", { name: deleting.label })}
          confirmLabel={t("common.delete")}
          onConfirm={() => {
            removeLine(deleting.id, deleting.label);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </PageShell>
  );
}

/** One limit: what is left, the bar, «X από Y», a day's share this month, and its state in an icon and a word. */
function LimitCard({ row, current, formatCurrency, className, onOpen }: { row: LimitRow; current: boolean; formatCurrency: (n: number) => string; className: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const over = row.state === "over";
  return (
    <button type="button" className={`${styles.card} ${className}`} onClick={onOpen} aria-label={t("budgets.open", { name: row.line.label })}>
      <span className={styles.cardTop}>
        <span className={styles.name}>{row.line.label}</span>
        <span className={`${styles.left} ${over ? styles.leftOver : styles.leftOk}`}>
          <span className={styles.leftLabel}>{over ? t("budgets.overLabel") : t(current ? "budgets.leftLabel" : "budgets.leftLabelPast")}</span>
          {formatCurrency(Math.abs(row.left))}
        </span>
      </span>
      <Bar share={row.share} state={row.state} />
      <span className={styles.cardFoot}>
        <span>
          {t("budgets.spentOf", { spent: formatCurrency(row.spent), limit: formatCurrency(row.limit) })}
          {row.perDay !== undefined && <> · {t("budgets.perDay", { amount: formatCurrency(row.perDay) })}</>}
        </span>
        <State state={row.state} />
      </span>
    </button>
  );
}

function Bar({ share, state, total = false }: { share: number; state: LimitState; total?: boolean }) {
  const tone = state === "over" ? styles.fillOver : state === "near" ? styles.fillNear : total ? styles.fillTotal : styles.fillOk;
  return (
    <span className={styles.track} aria-hidden>
      <span className={`${styles.fill} ${tone}`} style={{ width: `${Math.min(Math.max(share, 0), 1) * 100}%` }} />
    </span>
  );
}

/** Rule 14: an icon and a word, never the colour alone. */
function State({ state }: { state: LimitState }) {
  const { t } = useTranslation();
  const Icon = state === "ok" ? FiCheckCircle : state === "near" ? null : FiAlertTriangle;
  return (
    <span className={`${styles.state} ${state === "over" ? styles.stateOver : state === "near" ? styles.stateNear : styles.stateOk}`}>
      {Icon ? <Icon size={13} aria-hidden /> : <span aria-hidden>!</span>}
      {t(`budgets.state_${state}`)}
    </span>
  );
}

export default BudgetsPage;
