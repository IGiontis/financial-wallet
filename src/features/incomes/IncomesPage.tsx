import { toast } from "react-toastify";
import { celebrateSave, sendOff, useSavedFlash } from "../../shared/feedback/saveFeedback";
import { useMemo, useState } from "react";
import { Col, Row } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { addMonths, startOfMonth } from "date-fns";
import { PageShell } from "../../shared/components/PageShell";
import { SkeletonCard, SkeletonHeading, SkeletonRows, Skeleton, SkeletonChartCard, SkeletonSummary } from "../../shared/components/Skeletons";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { usePageLoad } from "../../shared/hooks/usePageLoad";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useLocalStorage } from "../../shared/hooks/useLocalStorage";
import { useNarrowScreen } from "../../shared/hooks/useNarrowScreen";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { toISOMonth } from "../../shared/utils/dates";
import { useCategories } from "../transactions/hooks/useTransactions";
import { frequentCategoryIds } from "../categories/frequentCategories";
import { IncomeCategoriesContext } from "./components/incomeIconContext";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { useDeclinedSalaries, useIncomes, useRecordArrival, useUndoArrival } from "./useIncomes";
import {
  KIND_ICON,
  expectedAmount,
  undoableArrivals,
  type ArrivalUndo,
  incomeRows,
  incomeWindow,
  incomeMonthsAhead,
  incomeYear,
  isActiveIncome,
  monthSummary,
  salarySuggestion,
  suggestIncomeCategory,
  type Income,
  type IncomeStatus,
} from "./incomesUtils";
import { emptyDraft, incomeToDraft, type DraftStep, type IncomeDraft } from "./incomeForm";
import { makeFormats } from "./incomeText";
import { IncomeMonthCard, IncomeTiles } from "./components/IncomeMonthCard";
import { IncomeSummary } from "./components/IncomeSummary";
import { IncomeList } from "./components/IncomeList";
import { IncomeManage } from "./components/IncomeManage";
import { IncomeCalendar } from "./components/IncomeCalendar";
import { IncomeYearCard } from "./components/IncomeYearCard";
import { IncomeMonthsAhead } from "./components/IncomeMonthsAhead";
import ArrivedSheet from "./components/ArrivedSheet";
import IncomeCard from "./components/IncomeCard";
import IncomeFormModal from "./components/IncomeFormModal";
import { ConfirmSheet } from "./components/ConfirmSheet";
import ThisTimeSheet from "./components/ThisTimeSheet";
import { ViewSwitch } from "../../shared/components/ViewSwitch";
import { PageHeader } from "../../shared/components/PageHeader";
import { SectionTabs } from "../layout/SectionTabs";
import { FiBarChart2, FiCalendar, FiGitCommit, FiList } from "react-icons/fi";
import { CalendarTimeline } from "../calendar/components/CalendarTimeline";
import styles from "./css/IncomesPage.module.css";
import { usePageAdd } from "../../shared/hooks/usePageAdd";

// «Έσοδα»: the one place the regular money in lives — salary, a rent you
// collect, an allowance, a pension, a steady second job. The Planner and the
// Overview are to read it from here (phase 2) rather than keep copies.
//
// Option 1 of the design, «Λίστα σαν τα Πάγια», as the base: the month on
// top, then «Περιμένεις» and «Ήρθαν». The month card carries option 3's bar,
// split per income; a second tab shows option 2's calendar of the month; and
// tapping an income opens option 4's card with its six-month history. «Η
// χρονιά» sits beside the list on a desktop and is the third tab on a phone,
// as on the Bills page.

type IncomesView = "list" | "calendar" | "timeline" | "year";

interface FormState {
  draft: IncomeDraft;
  isEdit: boolean;
  step?: DraftStep;
  /** A fresh sheet every time it opens, rather than one remembering the last. */
  key: number;
}

/**
 * What waits for a yes. `back` is the income whose card the question was asked
 * from: the card makes way for the question, and comes back after it.
 */
type Confirming = { kind: "delete"; income: Income; back?: string } | { kind: "undo"; income: Income; arrival: ArrivalUndo; back?: string };

interface ArrivingState {
  incomeId: string;
  status: IncomeStatus;
  /** From «Ναι, ήταν μέσα»: the reading the money was already in. */
  readingAt?: Date;
}

/**
 * The three pages of «Έσοδα», as «Πάγια» has them.
 *
 *   overview — to read: three answers, no more (`IncomeSummary`, R57). The «+» adds an income here too.
 *   record   — to act: every income with «Ήρθε», as a list or a calendar.
 *   all      — every figure and the list, together.
 */
export type IncomesPageView = "overview" | "record" | "manage" | "all";

export default function IncomesPage({ view: page = "all" }: { view?: IncomesPageView }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const showFigures = page === "all";
  const showList = page === "record" || page === "all";
  const f = useMemo(() => makeFormats(i18n.resolvedLanguage ?? "en"), [i18n.resolvedLanguage]);
  const { format: formatCurrency, convert } = useCurrencyConverter();
  const { incomes, statuses, transactions, overrides, lastReadingAt, now, missing, listMissing, saveIncome, removeIncome, setOverride } = useIncomes();
  // The skeleton for a few seconds at most, then the page — see `usePageLoad`.
  const load = usePageLoad(missing);
  // The income just added, edited or marked arrived lights once its sheet has gone.
  const incomeFlash = useSavedFlash("incomes", useMemo(() => incomes.map((i) => i.id), [incomes]));
  const { data: categories = [] } = useCategories();
  const accounts = useAccountList();
  const recordArrival = useRecordArrival();
  const undoArrival = useUndoArrival(overrides, setOverride);
  const deleteGuard = useOfflineGuard("delete");
  const [declined, decline] = useDeclinedSalaries();

  // Below the desktop breakpoint the year is a tab rather than a column, so it
  // is never mounted twice. Per device: how you like to read is not a fact
  // about your money.
  const compact = useNarrowScreen("(max-width: 991.98px)");
  const [storedView, setView] = useLocalStorage<IncomesView>("incomes-view", "list");
  // The year is a tab only on «Όλα» on a phone: «Εισπράξεις» has no year.
  const yearTab = compact && page === "all";
  const view: IncomesView = storedView === "year" && !yearTab ? "list" : storedView === "calendar" || storedView === "timeline" || storedView === "year" ? storedView : "list";

  const [form, setForm] = useState<FormState | null>(null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [arriving, setArriving] = useState<ArrivingState | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [thisTime, setThisTime] = useState<{ incomeId: string; status: IncomeStatus } | null>(null);

  const byId = useMemo(() => new Map(incomes.map((i) => [i.id, i])), [incomes]);
  const archived = useMemo(() => incomes.filter((i) => !isActiveIncome(i)), [incomes]);
  const summary = useMemo(() => monthSummary(statuses, toISOMonth(now)), [statuses, now]);
  const nextMonthDate = useMemo(() => startOfMonth(addMonths(now, 1)), [now]);
  const nextSummary = useMemo(() => monthSummary(statuses, toISOMonth(nextMonthDate)), [statuses, nextMonthDate]);
  const rows = useMemo(() => incomeRows(incomes, statuses, now), [incomes, statuses, now]);
  const year = useMemo(() => incomeYear(incomes, transactions, now), [incomes, transactions, now]);
  // The income categories picked most lately, first in the form's picker (R46).
  const frequentIncome = useMemo(() => frequentCategoryIds(transactions, "income", now), [transactions, now]);
  const monthsAhead = useMemo(() => incomeMonthsAhead(incomes, transactions, now), [incomes, transactions, now]);
  const bounds = useMemo(() => incomeWindow(now), [now]);
  const salaryIncome = incomes.find((i) => i.isSalary && isActiveIncome(i));
  // Only on an empty page, and never a second time for the same salary.
  const suggestion = useMemo(() => (incomes.length === 0 ? salarySuggestion(transactions, now, declined) : undefined), [incomes.length, transactions, now, declined]);

  const accountName = (id: string | undefined) => (id ? accounts.find((a) => a.id === id)?.name : undefined);
  const categoryFor = (income: Income) => categories.find((c) => c.id === income.categoryId && c.type === "income") ?? suggestIncomeCategory(income.kind, categories);

  // ── Opening things ────────────────────────────────────────────────────────
  // One sheet at a time: whatever opens next closes the one it came from.

  const openNew = (preset: Partial<IncomeDraft> = {}) => {
    // Nothing written in: no name and no category — the form asks both, and the
    // kind is read off the category at save. Only the salary found in the
    // records comes with its category (the salary one), as it comes with its amount.
    const salaryCategory = preset.kind === "salary" ? suggestIncomeCategory("salary", categories)?.id : undefined;
    setCardId(null);
    setForm({
      // The yes / no answers are filled in by the form (on «Ναι»; «Is it your salary?»
      // asked while another income is the salary) — the salary found in the records says so.
      draft: emptyDraft(now, { ...(salaryCategory ? { categoryId: salaryCategory } : {}), ...preset }),
      isEdit: false,
      key: Date.now(),
    });
  };
  // The floating «+» opens a new income here, as the header's «+» does — and,
  // like it, not before the list has loaded (R02; the list lives on the user doc).
  usePageAdd(t("incomes.new"), () => !listMissing && openNew());

  const openEdit = (income: Income, step?: DraftStep) => {
    setCardId(null);
    setForm({ draft: incomeToDraft(income, convert, now), isEdit: true, step, key: Date.now() });
  };

  const openArrive = (income: Income, status: IncomeStatus, readingAt?: Date) => {
    setCardId(null);
    setArriving({ incomeId: income.id, status, readingAt });
  };

  // One sheet at a time here too: the question replaces the card or form it
  // was asked from.
  const askDelete = (income: Income, back?: string) => {
    setCardId(null);
    setForm(null);
    setConfirming({ kind: "delete", income, back });
  };

  // Every time that came, whatever settled it — its records or a word.
  const undoable = (income: Income) => undoableArrivals(income, statuses, transactions);
  // From the row's ⋮ the latest one; from the card the one tapped. Named with
  // its date on the question so it is clear which one goes. From the card, the
  // question gives way back to it.
  const askUndo = (income: Income, arrival: ArrivalUndo | undefined = undoable(income)[0], back?: string) => {
    if (!arrival) return;
    setCardId(null);
    setConfirming({ kind: "undo", income, arrival, back });
  };

  const closeConfirm = (reopen: boolean) => {
    if (reopen && confirming?.back && byId.has(confirming.back)) setCardId(confirming.back);
    setConfirming(null);
  };

  // Handed to `ConfirmSheet`, which waits for it, locked: an undo deletes
  // records and so waits for the server, 7 s at most (`answerOrLetGo`).
  const confirm = () => {
    if (!confirming) return;
    if (confirming.kind === "delete") {
      sendOff("incomes", confirming.income.id);
      removeIncome(confirming.income.id);
      closeConfirm(false);
      toast.success(t("toasts.incomeDeleted", { name: confirming.income.name }));
      return;
    }
    return undoArrival(confirming.arrival, () => closeConfirm(false));
  };

  /** A word about one time («όχι ακόμα», «δεν θα έρθει»…), said back. */
  const say = (key: string, value: Parameters<typeof setOverride>[1]) => {
    setOverride(key, value);
    toast.success(t("toasts.saved"));
  };

  const acceptSuggestion = () => {
    if (!suggestion) return;
    openNew({
      kind: "salary",
      amount: String(Number(convert(suggestion.pattern.amount).toFixed(2))),
      day: String(suggestion.pattern.dayOfMonth),
      start: suggestion.since,
      isSalary: true,
    });
  };

  const handleBankAnswer = (income: Income, status: IncomeStatus, yes: boolean) => {
    // «Όχι ακόμα» is the Planner's «περίμενε»: an answer, so it is not asked
    // again, and the occurrence goes back to being due or late on its own day.
    if (yes) openArrive(income, status, lastReadingAt);
    else say(status.key, { state: "waiting" });
  };

  const arrivingIncome = arriving ? byId.get(arriving.incomeId) : undefined;
  const cardIncome = cardId ? byId.get(cardId) : undefined;

  return (
    // Every income on the page shows its category's icon (`useIncomeIcon`).
    <IncomeCategoriesContext.Provider value={categories}>
    <PageShell>
      {/* The shared header card; the add on every view, «Σύνοψη» too. */}
      {/* Greyed out until the list has come: the incomes are saved as one list, and one
          added to a list not yet read would write over those already there. */}
      {/* No link tabs: «Σύνοψη · … · Όλα» are the sidebar's children — one row of tabs or
          selectors per page, and the views below get the room (owner, 2026-11-17), so this
          card holds the title alone; the list's view switch stays with the list. */}
      <PageHeader title={t("incomes.title")} subtitle={t("incomes.subtitle")} addLabel={t("incomes.new")} onAdd={() => openNew()} addDisabled={listMissing}>
        {/* The section's pages are the header's tabs (owner, 2026-12-04); the views stay below. */}
        <SectionTabs section="incomes" />
      </PageHeader>

      {load === "waiting" ? (
        <PageWaiting />
      ) : load === "loading" ? (
        // By what this page shows: the figures and the side column only on «Όλα» (R52).
        <Row className={`g-3 g-lg-4 ${showFigures ? "" : "justify-content-center"}`} aria-busy>
          <Col xs={12} lg={showFigures ? 7 : 12} xl={showFigures ? 8 : 9}>
            {page === "overview" && <SkeletonSummary />}
            {showFigures && (
              <>
                <SkeletonCard className="mb-3">
                  <SkeletonHeading width="50%" />
                  <Skeleton height={10} style={{ borderRadius: "var(--radius-pill)" }} />
                </SkeletonCard>
                <SkeletonCard className="mb-3">
                  <SkeletonHeading width="45%" />
                  <SkeletonRows count={2} icon={false} />
                </SkeletonCard>
              </>
            )}
            {showList && (
              <div className="d-flex justify-content-end mb-3">
                <Skeleton height={34} width={220} style={{ borderRadius: "var(--radius-choice)" }} />
              </div>
            )}
            {page !== "overview" && (
              <SkeletonCard>
                <SkeletonRows count={5} />
              </SkeletonCard>
            )}
          </Col>
          {showFigures && !compact && (
            <Col xs={12} lg={5} xl={4}>
              <SkeletonChartCard height={180} />
            </Col>
          )}
        </Row>
      ) : incomes.length === 0 ? (
        <div className={`${styles.card} p-4 text-center mx-auto`} style={{ maxWidth: 560 }}>
          <div style={{ fontSize: 40 }} aria-hidden>
            {KIND_ICON.salary}
          </div>
          <p className="fw-semibold mb-1">{t("incomes.empty.title")}</p>
          <p className="small text-body-secondary mb-3">{t("incomes.empty.hint")}</p>

          {suggestion && (
            <div className={`${styles.suggestion} mb-3`}>
              <div className="fw-semibold">{t("incomes.empty.foundTitle", { amount: formatCurrency(suggestion.pattern.amount), day: suggestion.pattern.dayOfMonth })}</div>
              <div className="small text-body-secondary mb-2">{t("incomes.empty.foundBody", { count: suggestion.pattern.occurrences })}</div>
              <div className="d-flex gap-2">
                <ActionButton intent="add" size="sm" onClick={acceptSuggestion}>
                  {t("incomes.empty.add")}
                </ActionButton>
                <ActionButton intent="cancel" size="sm" onClick={() => decline(suggestion.signature)}>
                  {t("incomes.empty.no")}
                </ActionButton>
              </div>
            </div>
          )}

          <ActionButton intent="secondary" onClick={() => openNew()}>
            + {t("incomes.new")}
          </ActionButton>
        </div>
      ) : (
        <Row className={`g-3 g-lg-4 ${showFigures ? "" : "justify-content-center"}`}>
          <Col xs={12} lg={showFigures ? 7 : 12} xl={showFigures ? 8 : 9}>
            {showFigures && (
              <>
                <IncomeMonthCard summary={summary} incomes={byId} formatCurrency={formatCurrency} f={f} monthDate={now} />
                <IncomeTiles year={year} incomes={incomes} formatCurrency={formatCurrency} now={now} />
                <IncomeMonthsAhead months={monthsAhead} incomes={incomes} transactions={transactions} formatCurrency={formatCurrency} f={f} locale={i18n.resolvedLanguage ?? "en"} />
              </>
            )}

            {page === "manage" && (
              <IncomeManage
                flash={incomeFlash}
                incomes={incomes}
                f={f}
                now={now}
                onEdit={(income) => openEdit(income)}
                onDelete={(income) => askDelete(income)}
                deleteLocked={deleteGuard.locked}
                deleteReason={deleteGuard.reason}
                // Off is archived, as the list's own «Αρχειοθέτηση» does; on again restores it.
                onToggle={(income, active) => {
                  saveIncome({ ...income, active: active ? undefined : false });
                  toast.success(t(active ? "toasts.incomeResumed" : "toasts.incomePaused", { name: income.name }));
                }}
              />
            )}

            {page === "overview" && (
              <IncomeSummary
                summary={summary}
                statuses={statuses}
                incomes={incomes}
                transactions={transactions}
                ahead={monthsAhead}
                formatCurrency={formatCurrency}
                f={f}
                now={now}
                onOpenMonth={() => navigate("/incomes/record")}
                onOpenIncome={setCardId}
              />
            )}

            {showList && (
            <div className="d-flex justify-content-end mb-3">
              <ViewSwitch
                label={t("incomes.title")}
                value={view}
                onChange={setView}
                stackOnPhone
                options={[
                  { id: "list", label: t("incomes.tabs.list"), icon: FiList },
                  { id: "calendar", label: t("incomes.tabs.calendar"), icon: FiCalendar },
                  { id: "timeline", label: t("incomes.tabs.timeline"), icon: FiGitCommit },
                  ...(yearTab ? [{ id: "year" as const, label: t("incomes.tabs.year"), icon: FiBarChart2 }] : []),
                ]}
              />
            </div>
            )}

            {showList && view === "list" && (
              <IncomeList
                rows={rows}
                archived={archived}
                nextMonth={nextSummary}
                nextMonthDate={nextMonthDate}
                incomes={byId}
                formatCurrency={formatCurrency}
                accountName={accountName}
                lastReadingAt={lastReadingAt}
                f={f}
                now={now}
                onOpen={(income) => setCardId(income.id)}
                onArrive={(income, status) => openArrive(income, status)}
                onBankAnswer={handleBankAnswer}
                onSetDay={(income) => openEdit(income, 2)}
                onEdit={(income) => openEdit(income)}
                onRestore={(income) => {
            saveIncome({ ...income, active: undefined });
            toast.success(t("toasts.incomeResumed", { name: income.name }));
          }}
                onDelete={(income) => askDelete(income)}
                onThisTime={(income, status) => setThisTime({ incomeId: income.id, status })}
                canUndoArrival={(income) => undoable(income).length > 0}
                onUndoArrival={askUndo}
                flash={incomeFlash}
              />
            )}

            {showList && view === "timeline" && (
              // The calendar's own sources, so a day there and on «Ημερολόγιο» agree.
              <CalendarTimeline side="in" formatCurrency={formatCurrency} locale={i18n.resolvedLanguage ?? "en"} />
            )}

            {showList && view === "calendar" && (
              <IncomeCalendar
                statuses={statuses}
                incomes={byId}
                formatCurrency={formatCurrency}
                f={f}
                now={now}
                bounds={bounds}
                onOpen={(income) => setCardId(income.id)}
                onArrive={(income, status) => openArrive(income, status)}
                // «Νέο έσοδο στις 15;» — the «Πότε» step already says monthly, on the 15th.
                onNewOnDay={(day) => openNew({ frequency: "monthly", day: String(day) })}
              />
            )}

            {showList && view === "year" && <IncomeYearCard year={year} formatCurrency={formatCurrency} f={f} />}
          </Col>

          {!compact && showFigures && (
            <Col xs={12} lg={5} xl={4}>
              <IncomeYearCard year={year} formatCurrency={formatCurrency} f={f} />
            </Col>
          )}
        </Row>
      )}

      {cardIncome && (
        <IncomeCard
          income={cardIncome}
          statuses={statuses}
          expected={expectedAmount(cardIncome, transactions)}
          arrivals={undoable(cardIncome)}
          onUndoArrival={(income, arrival) => askUndo(income, arrival, income.id)}
          accountName={accountName(cardIncome.accountId)}
          formatCurrency={formatCurrency}
          f={f}
          now={now}
          onClose={() => setCardId(null)}
          onEdit={(income) => openEdit(income)}
          onArrive={(income, status) => openArrive(income, status)}
          onRestore={(income) => {
            saveIncome({ ...income, active: undefined });
            toast.success(t("toasts.incomeResumed", { name: income.name }));
          }}
          onDelete={(income) => askDelete(income, income.id)}
        />
      )}

      {arriving && arrivingIncome && (
        <ArrivedSheet
          income={arrivingIncome}
          status={arriving.status}
          options={statuses}
          expected={expectedAmount(arrivingIncome, transactions)}
          readingAt={arriving.readingAt}
          accounts={accounts}
          category={categoryFor(arrivingIncome)}
          f={f}
          onClose={() => setArriving(null)}
          onConfirm={(status, input) => {
            void recordArrival(arrivingIncome, status, input);
            celebrateSave({ kind: "new", collection: "incomes", id: arrivingIncome.id });
            setArriving(null);
          }}
        />
      )}

      {form && (
        <IncomeFormModal
          key={form.key}
          draft={form.draft}
          isEdit={form.isEdit}
          startStep={form.step}
          categories={categories}
          accounts={accounts}
          frequentCategories={frequentIncome}
          salaryName={salaryIncome && salaryIncome.id !== form.draft.id ? salaryIncome.name : undefined}
          f={f}
          now={now}
          onClose={() => setForm(null)}
          // Delete far left on an edit: the page's own confirm asks.
          onDelete={
            form.isEdit && form.draft.id && byId.get(form.draft.id)
              ? () => askDelete(byId.get(form.draft.id!)!)
              : undefined
          }
          deleteLocked={deleteGuard.locked}
          deleteReason={deleteGuard.reason}
          onSave={(income) => {
            saveIncome(income);
            // A new income's id is given at save: the row that appears is lit.
            celebrateSave({ kind: form.isEdit ? "edit" : "new", collection: "incomes", id: income.id || undefined });
            toast.success(t(form.isEdit ? "toasts.incomeUpdated" : "toasts.incomeCreated", { name: income.name }));
            setForm(null);
          }}
        />
      )}

      {thisTime && byId.get(thisTime.incomeId) && (
        <ThisTimeSheet
          income={byId.get(thisTime.incomeId)!}
          status={thisTime.status}
          override={overrides[thisTime.status.key]}
          formatCurrency={formatCurrency}
          f={f}
          onClose={() => setThisTime(null)}
          onArrive={(income, status) => openArrive(income, status)}
          onSay={say}
        />
      )}

      {confirming?.kind === "delete" && (
        <ConfirmSheet
          title={t("incomes.confirm.deleteTitle")}
          body={t("incomes.confirm.deleteBody", { name: confirming.income.name })}
          hint={t("incomes.confirm.deleteHint")}
          confirmLabel={t("common.delete")}
          onConfirm={confirm}
          onClose={() => closeConfirm(true)}
        />
      )}

      {confirming?.kind === "undo" && (
        <ConfirmSheet
          title={t("incomes.confirm.undoTitle")}
          body={t(confirming.arrival.transactionIds.length > 0 ? "incomes.confirm.undoBody" : "incomes.confirm.undoBodyNoRecord", {
            amount: formatCurrency(confirming.arrival.amount),
            date: f.weekdayDate.format(confirming.arrival.date),
            name: confirming.income.name,
          })}
          confirmLabel={t("incomes.card.undoRecord")}
          // Offline only a record cannot be deleted; a word can still be taken back.
          lockedReason={deleteGuard.locked && confirming.arrival.transactionIds.length > 0 ? deleteGuard.reason : undefined}
          onConfirm={confirm}
          onClose={() => closeConfirm(true)}
        />
      )}
    </PageShell>
    </IncomeCategoriesContext.Provider>
  );
}
