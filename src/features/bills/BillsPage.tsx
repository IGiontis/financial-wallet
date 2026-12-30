import { useMemo, useState } from "react";
import { celebrateSave, useSavedFlash } from "../../shared/feedback/saveFeedback";
import { Col, Row } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { ViewSwitch } from "../../shared/components/ViewSwitch";
import { PageHeader } from "../../shared/components/PageHeader";
import { SectionTabs } from "../layout/SectionTabs";
import type { Bill, BillPayment, BillWithStatus, CreateBillDTO } from "../../shared/types/IndexTypes";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useCategories } from "../transactions/hooks/useTransactions";
import { useBills, useCreateBill, useUpdateBill, useDeleteBill, useMarkBillPaid, useSettleOverdue, useClearBill, useUnmarkBillPaid, useUpdateBillPayment } from "./useBills";
import { arrears, cashRunway, overdueBills, monthForecast, type MonthCell, yearAhead, isStoppedNow, paymentToUndo } from "./billsUtils";
import BillSummary from "./BillSummary";
import { categoryLabel } from "../../shared/utils/categories";
import { dateFormat } from "../../shared/utils/dates";
import { useLocalStorage } from "../../shared/hooks/useLocalStorage";
import { useNarrowScreen } from "../../shared/hooks/useNarrowScreen";
import { BillsSkeleton } from "./BillsSkeleton";
import { readStored } from "../../shared/hooks/usePageTab";
import { PAGE_VIEWS } from "../../shared/utils/pageTabLists";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../shared/hooks/usePageLoad";
import BillYearAhead from "./BillYearAhead";
import BillYearCost from "./BillYearCost";
import { BillManage } from "./BillManage";
import BillMonthTimeline from "./BillMonthTimeline";
import { monthTimeline } from "./monthTimeline";
import { useSalaryIncome } from "../incomes/useSalaryIncome";
import AddBillModal from "./AddBillModal";
import BillDetailModal, { type BillWindowView } from "./BillDetailModal";
import CategoryBillsModal from "./CategoryBillsModal";
import MarkPaidModal from "./MarkPaidModal";
import MonthBreakdownModal from "./MonthBreakdownModal";
import SettleOverdueModal from "./SettleOverdueModal";
import ClearBillModal from "./ClearBillModal";
import ActiveBillsModal from "./ActiveBillsModal";
import RunwaySheet from "./RunwaySheet";
import styles from "./css/BillsPage.module.css";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { answerOrLetGo } from "../../shared/utils/pendingRecords";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { PageShell } from "../../shared/components/PageShell";
import { usePendingRecords } from "../../shared/hooks/usePendingRecords";
import { DensitySwitch } from "../../shared/components/DensitySwitch";
import { useDensity } from "../../shared/hooks/useDensity";
import { billSections } from "./billSections";
import { billViewFrom, billViewFromOld, type BillView } from "./billViews";
import { useToday } from "../../shared/hooks/useToday";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { useArrivedId } from "../../shared/hooks/useArrivedId";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { useWayBack } from "../../shared/hooks/useWayBack";
import { BillViewToggle } from "./components/BillViewToggle";
import { PeriodSummary, NextMonthCard } from "./components/PeriodCards";
import { QuickStats } from "./components/QuickStats";
import { YearlyProjection } from "./components/YearlyProjection";
import { CashRunway } from "./components/CashRunway";
import { BillSections } from "./components/BillSections";
import { DeleteBillDialog } from "./components/DeleteBillDialog";
import { OverdueBillsSheet } from "./components/OverdueBillsSheet";
import { UndoPaymentDialog } from "./components/UndoPaymentDialog";

/**
 * The pages of «Πάγια»: `overview` to read, three answers and no more (`BillSummary`); `pay` the bills themselves, what is
 * late first; `manage` every bill by name, no figures; `all` every figure and the list together.
 */
export type BillsPageView = "overview" | "pay" | "manage" | "all";

export default function BillsPage({ view = "all" }: { view?: BillsPageView }) {
  const { t, i18n } = useTranslation();
  // What each page shows: the figures, the list, or both.
  const showFigures = view === "all";
  const showList = view === "pay" || view === "all";
  const billsQuery = useBills();
  const { data: bills = [] } = billsQuery;
  // The skeleton for a few seconds at most, then the page, even after a failed read: see `usePageLoad`.
  const load = usePageLoad(noAnswerYet(billsQuery));
  // The bill just added, edited or paid lights once its dialog has gone.
  const billFlash = useSavedFlash("bills", useMemo(() => bills.map((b) => b.id), [bills]));
  const { data: categories = [] } = useCategories();
  const { format: formatCurrency } = useCurrencyConverter();

  const createBill = useCreateBill();
  const updateBill = useUpdateBill();
  const deleteBill = useDeleteBill();
  // Deleting waits for a connection; everything else on this page is queued.
  const deleteGuard = useOfflineGuard("delete");
  const markPaid = useMarkBillPaid();
  const unmarkPaid = useUnmarkBillPaid();
  const updatePayment = useUpdateBillPayment();
  const settleOverdue = useSettleOverdue();
  const clearBill = useClearBill();

  const [showModal, setShowModal] = useState(false);
  const [editBill, setEditBill] = useState<Bill | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BillWithStatus | null>(null);
  // From a transaction's details: the bill it paid opens.
  const [arrivedBill] = useArrivedId("bill");
  const [detailBill, setDetailBill] = useState<{ id: string; opensOn?: BillWindowView } | null>(arrivedBill ? { id: arrivedBill } : null);

  const [openCategory, setOpenCategory] = useState<{ id: string; label: string } | null>(null);
  const [payingBill, setPayingBill] = useState<BillWithStatus | null>(null);
  // The month chosen from the year grid, if the form was opened that way.
  const [payingPeriod, setPayingPeriod] = useState<string | undefined>();
  // And which instalment of it, for a bill paid in parts.
  const [payingInstallment, setPayingInstallment] = useState<number | undefined>();
  // The bill whose overdue periods are being marked paid without a transaction.
  const [settlingBill, setSettlingBill] = useState<BillWithStatus | null>(null);
  // The bill a final, clearing figure is being recorded for (`ClearBillModal`).
  const [clearingBill, setClearingBill] = useState<BillWithStatus | null>(null);
  // Which month's breakdown is open: an offset in months from today (0 is this one), null when none.
  const [breakdownMonth, setBreakdownMonth] = useState<number | null>(null);
  const [showActive, setShowActive] = useState(false);
  // One of the "now / by …" figures opened, or the next payment's day: the
  // first checkpoints through the one tapped.
  const [runwayOpen, setRunwayOpen] = useState<{ upTo: number; title: string } | null>(null);
  const [showOverdue, setShowOverdue] = useState(false);
  // «Αναίρεση πληρωμής», waiting for its «Ναι».
  const [undoTarget, setUndoTarget] = useState<{ bill: BillWithStatus; payment: BillPayment } | null>(null);
  // Below the desktop breakpoint the year sat under the whole list, which meant
  // scrolling past every bill to reach it. Two views, one at a time.
  const compact = useNarrowScreen("(max-width: 991.98px)");
  const [mobileView, setMobileView] = useState<"bills" | "year">("bills");
  // One day for every card, so the month strips line up: the app's shared day, the one the menu's badge counts from, so a
  // page left open overnight moves to today with it.
  const now = useToday();

  const categoryFor = useMemo(() => {
    const map = new Map(categories.map((c) => [c.id, c]));
    return (id: string) => map.get(id);
  }, [categories]);

  // Computed once for both the card and the breakdown it opens, so the modal
  // can never disagree with the figure that was tapped to reach it.
  const forecast = useMemo(() => monthForecast(bills), [bills]);
  // The single source for both the summary card and the modal it opens, so the
  // two can never contradict each other.
  const thisMonth = useMemo(() => monthForecast(bills, now, 0), [bills, now]);
  const owed = useMemo(() => arrears(bills), [bills]);

  // Per device, not per account: how you like to read a list is not worth a read. A choice kept under the old key is read as
  // the view that took it in (`billViewFromOld`), until a new one is picked.
  const [storedBillView, setBillView] = useLocalStorage<unknown>(PAGE_VIEWS.bills, null);
  const billView: BillView = useMemo(() => (storedBillView === null ? billViewFromOld(readStored("bills-view")) : billViewFrom(storedBillView)), [storedBillView]);

  // How much each row of the list says — «Απλό · Κανονικό · Αναλυτικό», per device.
  const [density, setDensity] = useDensity("bills");
  const listShown = showList && billView === "list";

  const monthsAhead = useMemo(() => yearAhead(bills, now), [bills, now]);

  // The same pay day the planner works from — the salary on «Έσοδα» — since
  // a second guess here would be a second answer to "when do I get paid".
  const { thisMonth: pay } = useSalaryIncome(now);
  const timeline = useMemo(() => monthTimeline(bills, now, pay ? { ...pay, label: t("bills.timelineIncome") } : undefined), [bills, now, pay, t]);
  const monthTitleFmt = dateFormat("monthYear", i18n.resolvedLanguage ?? "en");

  const sections = useMemo(() => billSections(bills, now, t), [bills, t, now]);

  const way = useWayBack("bills");
  /** The bill's window gives way to what was pressed in it — cancelled there, it comes back, on the view that was on show. */
  const leaveDetail = (opensOn: BillWindowView = "bill") => {
    way.from(detailBill ? () => setDetailBill({ id: detailBill.id, opensOn }) : undefined);
    setDetailBill(null);
  };

  // Keep an open detail modal in sync after a payment lands or is undone.
  const liveDetailBill = detailBill ? (bills.find((b) => b.id === detailBill.id) ?? null) : null;
  const runway = useMemo(() => cashRunway(bills), [bills]);
  const runwayDateFmt = dateFormat("dayShort", i18n.resolvedLanguage ?? "en");
  // The dearest first, and the ones resting this period (paused, stopped, not begun) after all the rest.
  const activeBills = useMemo(
    () => bills.filter((b) => b.isActive).sort((a, b) => Number(isStoppedNow(a, now)) - Number(isStoppedNow(b, now)) || b.monthlyEquivalent - a.monthlyEquivalent),
    [bills, now],
  );
  const late = useMemo(() => overdueBills(bills), [bills]);
  const categoryBills = useMemo(
    () => (openCategory ? bills.filter((b) => b.isActive && b.categoryId === openCategory.id).sort((a, b) => b.monthlyEquivalent - a.monthlyEquivalent) : []),
    [bills, openCategory],
  );

  // Both close their dialog straight away: the cache is already updated optimistically, and a write that then fails rolls
  // itself back and says so.
  const handleConfirmPaid = (amountInBase: number, paidDate: Date, periodKey: string, installmentIndex?: number, accountId?: string, periodKeys?: string[]) => {
    if (!payingBill) return;
    const failed = () => toast.error(t("bills.markPaidFailed"));
    const touched: [string, string][] = [["bills", payingBill.id]];
    // Many periods at once: one payment, written with the rows it covers.
    if (periodKeys) void saveWithoutWaiting(clearBill, { bill: payingBill, periodKeys, amount: amountInBase, paidDate, accountId, together: true }, failed, touched);
    else void saveWithoutWaiting(markPaid, { bill: payingBill, paidDate, paidAmount: amountInBase, periodKey, installmentIndex, accountId }, failed, touched);
    celebrateSave({ kind: "new", collection: "bills", id: payingBill.id });
    setPayingBill(null);
  };

  // A clearing bill: shown at once, written in the background like any payment.
  const handleConfirmClear = (vars: { periodKeys: string[]; amount: number; paidDate: Date; accountId?: string; stopFrom?: string }) => {
    if (!clearingBill) return;
    const bill = clearingBill;
    void saveWithoutWaiting(clearBill, { bill, ...vars }, () => toast.error(t("bills.clear.failed")), [["bills", bill.id]]);
    celebrateSave({ kind: "new", collection: "bills", id: bill.id });
    toast.success(t("bills.clear.done", { name: bill.name, amount: formatCurrency(vars.amount), count: vars.periodKeys.length }));
    setClearingBill(null);
  };

  const handleUndoPayment = (bill: BillWithStatus) => {
    const payment = paymentToUndo(bill);
    if (!payment) return;
    // Asked first: it takes the payment back and deletes the expense it wrote. The dialog says which, how much and when.
    leaveDetail("actions");
    setUndoTarget({ bill, payment });
  };

  const closeUndo = () => {
    setUndoTarget(null);
    way.back();
  };

  // Correcting a payment edits the expense it wrote rather than adding another.
  const handleEditPayment = (payment: BillPayment, changes: { amount?: number; paidDate?: Date }) => {
    if (changes.amount === undefined && changes.paidDate === undefined) return;
    // Optimistic, like every payment here: the toast as the change is applied;
    // a write that is lost puts the payment back and says so.
    void saveWithoutWaiting(updatePayment, { paymentId: payment.id, transactionId: payment.transactionId, ...changes }, () => toast.error(t("bills.editPaymentFailed")));
    toast.success(t("toasts.paymentUpdated"));
  };

  const handlePayPeriod = (bill: BillWithStatus, cell: MonthCell) => {
    if (!cell.periodKey) return;
    leaveDetail("payments");
    setPayingPeriod(cell.periodKey);
    setPayingInstallment(cell.installment?.index);
    setPayingBill(bill);
  };

  const handleDeletePayment = (payment: BillPayment) => {
    void saveWithoutWaiting(unmarkPaid, { paymentId: payment.id, transactionId: payment.transactionId, covers: payment.covers }, () => toast.error(t("bills.undoPaymentFailed")));
    toast.success(t(payment.transactionId ? "toasts.paymentUndoneWithExpense" : "toasts.paymentUndone"));
  };

  // Closes on the optimistic row rather than the server's answer, like every
  // other save here — see `saveWithoutWaiting`.
  const handleSubmit = (data: CreateBillDTO): Promise<void> => {
    const failed = () => toast.error(t("bills.saveFailed"));
    // A new bill's id is not known here: the row that appears is the one lit.
    celebrateSave({ kind: editBill ? "edit" : "new", collection: "bills", id: editBill?.id });
    toast.success(t(editBill ? "toasts.billUpdated" : "toasts.billCreated", { name: data.name }));
    return editBill ? saveWithoutWaiting(updateBill, { billId: editBill.id, data }, failed) : saveWithoutWaiting(createBill, data, failed);
  };

  /** On / off from «Διαχείριση»: optimistic, said at once, put back if lost. */
  const toggleBill = (bill: Bill, active: boolean) => {
    void saveWithoutWaiting(updateBill, { billId: bill.id, data: { isActive: active } }, () => toast.error(t("bills.saveFailed")));
    toast.success(t(active ? "toasts.billResumed" : "toasts.billPaused", { name: bill.name }));
  };

  const openNew = () => {
    setEditBill(null);
    setShowModal(true);
  };
  // The floating «+» opens a new bill here, as the header's «+» does.
  usePageAdd(t("bills.newBill"), openNew);
  const openEdit = (bill: Bill) => {
    setEditBill(bill);
    setShowModal(true);
  };

  // Deletes are online only: the dialog is locked for 7 s at most, then lets go, and the bill stays disabled until the answer
  // (`answerOrLetGo`). Runs once.
  const [runDelete, deleting] = useRunOnce();
  // Records with an online-only action on its way (`answerOrLetGo`).
  const pending = usePendingRecords();
  const confirmDelete = () =>
    runDelete(() => {
      if (!deleteTarget) return;
      const bill = deleteTarget;
      return answerOrLetGo(() => deleteBill.mutateAsync(bill.id), {
        records: [["bills", bill.id]],
        close: () => {
          way.done();
          setDeleteTarget((open) => (open?.id === bill.id ? null : open));
        },
        succeeded: () => toastDeleted(t("toasts.billDeleted", { name: bill.name })),
        failed: () => toast.error(t("toasts.billDeleteFailed")),
      });
    });
  const closeDelete = () => {
    if (deleting) return;
    setDeleteTarget(null);
    way.back();
  };

  // On a phone the two halves of «Όλα» take turns.
  const turns = (
    <ViewSwitch
      block
      className="mb-3"
      label={t("bills.title")}
      value={mobileView}
      onChange={setMobileView}
      options={[
        { id: "bills", label: t("bills.tabBills") },
        { id: "year", label: t("bills.tabYear") },
      ]}
    />
  );
  // Views on the left, density on the right (stacked on a phone). Off «Λίστα» the density keeps its room, hidden, so nothing
  // moves when the view changes.
  const viewBar = (
    <div className={styles.viewBar}>
      <BillViewToggle view={billView} onChange={setBillView} />
      <div className={listShown ? undefined : styles.viewBarHidden} aria-hidden={!listShown || undefined} inert={!listShown}>
        <DensitySwitch value={density} onChange={setDensity} />
      </div>
    </div>
  );

  return (
    <PageShell>
      {/* The shared header card. The add on every view, «Σύνοψη» too. */}
      <PageHeader title={t("bills.title")} subtitle={t("bills.subtitle")} addLabel={t("bills.newBill")} onAdd={openNew}>
        {/* The section's pages are the header's tabs; the list's views and density stay below, with the list. */}
        <SectionTabs section="bills" />
      </PageHeader>

      {load === "waiting" && <PageWaiting />}

      {/* The switches are the page's own while it loads: how one likes to read the bills is already known. */}
      {load === "loading" && <BillsSkeleton page={view} view={billView} density={density} controls={viewBar} turns={turns} yearOnly={mobileView === "year"} />}

      {load === "ready" && (
        <Row className={`g-3 g-lg-4 ${showFigures ? "" : "justify-content-center"}`}>
          {/* Summary + list */}
          <Col xs={12} lg={showFigures ? 7 : 12} xl={showFigures ? 8 : 9}>
            {showFigures && (
              <>
                <PeriodSummary breakdown={thisMonth} formatCurrency={formatCurrency} onOpenBreakdown={() => setBreakdownMonth(0)} />
                {bills.length > 0 && <NextMonthCard forecast={forecast} formatCurrency={formatCurrency} onOpenBreakdown={() => setBreakdownMonth(1)} />}
                <QuickStats
                  bills={bills}
                  formatCurrency={formatCurrency}
                  onOpenActive={() => setShowActive(true)}
                  onOpenOverdue={() => setShowOverdue(true)}
                  onOpenNext={() => setRunwayOpen({ upTo: 0, title: t("bills.nextUp") })}
                />
              </>
            )}

            {/* On a phone the two halves of this page take turns. */}
            {view === "all" && compact && bills.length > 0 && turns}

            {bills.length === 0 ? (
              <div className="text-center text-body-secondary" style={{ padding: "3rem 0" }}>
                <p style={{ fontSize: 40 }}>🧾</p>
                <p className="fw-medium mb-1">{t("bills.noBillsYet")}</p>
                <p className="small mb-3">{t("bills.noBillsHint")}</p>
                <ActionButton intent="add" onClick={openNew}>
                  + {t("bills.newBill")}
                </ActionButton>
              </div>
            ) : view === "all" && compact && mobileView === "year" ? (
              <YearlyProjection bills={bills} categoryFor={categoryFor} formatCurrency={formatCurrency} onOpenCategory={(id, label) => setOpenCategory({ id, label })} />
            ) : (
              <>
                {showFigures && (
                  <CashRunway
                    checkpoints={runway}
                    formatCurrency={formatCurrency}
                    onOpen={(index) =>
                      setRunwayOpen({ upTo: index, title: runway[index].overdue ? t("bills.runwayNow") : t("bills.runwayBy", { date: runwayDateFmt.format(runway[index].date) }) })
                    }
                  />
                )}

                {view === "manage" && (
                  <BillManage
                    flash={billFlash}
                    bills={bills}
                    categoryFor={categoryFor}
                    now={now}
                    onEdit={openEdit}
                    onDelete={setDeleteTarget}
                    deleteLocked={deleteGuard.locked}
                    deleteReason={deleteGuard.reason}
                    onToggle={toggleBill}
                  />
                )}

                {view === "overview" && (
                  <BillSummary
                    thisMonth={thisMonth}
                    nextMonth={forecast}
                    ahead={monthsAhead}
                    late={late}
                    formatCurrency={formatCurrency}
                    onOpenMonth={setBreakdownMonth}
                    onOpenLate={() => setShowOverdue(true)}
                    onOpenBill={setDetailBill}
                  />
                )}

                {/* Views on the left, density on the right (stacked on a phone). Off «Λίστα» the density keeps its room, hidden, so
                   nothing moves when the view changes. */}
                {showList && viewBar}

                {showList && billView === "month" && (
                  <BillMonthTimeline timeline={timeline} now={now} formatCurrency={formatCurrency} locale={i18n.resolvedLanguage ?? "en"} onOpenBill={setDetailBill} />
                )}

                {/* «Η χρονιά»: the twelve months ahead, then what each bill costs a year. */}
                {showList && billView === "year" && (
                  <div className="d-flex flex-column gap-3">
                    <BillYearAhead months={monthsAhead} formatCurrency={formatCurrency} locale={i18n.resolvedLanguage ?? "en"} onOpenMonth={setBreakdownMonth} />
                    <BillYearCost bills={bills} categoryFor={categoryFor} formatCurrency={formatCurrency} onOpenBill={setDetailBill} />
                  </div>
                )}

                {listShown && (
                  <BillSections
                    sections={sections}
                    density={density}
                    formatCurrency={formatCurrency}
                    categoryFor={categoryFor}
                    onOpenDetails={setDetailBill}
                    now={now}
                    flash={billFlash}
                  />
                )}
              </>
            )}
          </Col>

          {/* Beside the list on desktop. On a phone it is one of the two tabs
              above instead, so it is never mounted twice. */}
          {!compact && showFigures && (
            <Col xs={12} lg={5} xl={4}>
              <YearlyProjection bills={bills} categoryFor={categoryFor} formatCurrency={formatCurrency} onOpenCategory={(id, label) => setOpenCategory({ id, label })} />
            </Col>
          )}
        </Row>
      )}

      <AddBillModal
        isOpen={showModal}
        onClose={() => {
          setShowModal(false);
          way.back();
        }}
        categories={categories}
        bill={editBill}
        onSubmit={handleSubmit}
      />

      {/* Every active bill in one place, reached from the count that names them. */}
      <ActiveBillsModal
        isOpen={showActive}
        bills={activeBills}
        formatCurrency={formatCurrency}
        onClose={() => setShowActive(false)}
        // Opened over the list, which stays open under it: closing the bill
        // leaves you where you were in the list, scroll and all.
        onOpenBill={setDetailBill}
      />

      {/* What a "now / by …" figure is made of, or the next payment's day. */}
      <RunwaySheet
        checkpoints={runwayOpen ? runway.slice(0, runwayOpen.upTo + 1) : []}
        title={runwayOpen?.title ?? ""}
        formatCurrency={formatCurrency}
        onClose={() => setRunwayOpen(null)}
        onOpenBill={setDetailBill}
      />

      {showOverdue && <OverdueBillsSheet late={late} formatCurrency={formatCurrency} onClose={() => setShowOverdue(false)} onOpenBill={setDetailBill} />}

      {/* One category of the yearly projection, opened out. Handing a bill
          straight to the detail modal means the two never stack up. */}
      <CategoryBillsModal
        label={openCategory?.label ?? null}
        icon={openCategory ? categoryFor(openCategory.id)?.icon : undefined}
        bills={categoryBills}
        yearlyAmount={categoryBills.reduce((sum, b) => sum + b.monthlyEquivalent * 12, 0)}
        formatCurrency={formatCurrency}
        onClose={() => setOpenCategory(null)}
        onOpenBill={setDetailBill}
      />

      {liveDetailBill && (
        <BillDetailModal
          bill={liveDetailBill}
          categoryLabel={`${categoryFor(liveDetailBill.categoryId)?.icon ?? ""} ${categoryLabel(categoryFor(liveDetailBill.categoryId)?.name, t) || "—"}`.trim()}
          formatCurrency={formatCurrency}
          isBusy={pending.busy("bills", liveDetailBill.id)}
          opensOn={detailBill?.opensOn}
          onClose={() => setDetailBill(null)}
          onMarkPaid={(b) => {
            leaveDetail();
            setPayingPeriod(undefined);
            setPayingInstallment(undefined);
            setPayingBill(b);
          }}
          onUndoPayment={handleUndoPayment}
          onEditPayment={handleEditPayment}
          onDeletePayment={handleDeletePayment}
          onPayPeriod={handlePayPeriod}
          onToggle={(b, active) => {
            setDetailBill(null);
            toggleBill(b, active);
          }}
          onSettleOverdue={(b) => {
            leaveDetail("actions");
            setSettlingBill(b);
          }}
          onClear={(b) => {
            leaveDetail("actions");
            setClearingBill(b);
          }}
          onEdit={(b) => {
            leaveDetail("actions");
            openEdit(b);
          }}
          onDelete={(b) => {
            leaveDetail("actions");
            setDeleteTarget(b);
          }}
        />
      )}

      {/* Closes at once, like every payment here: the cache already shows the
          months paid, and a write that fails rolls itself back and says so. */}
      {settlingBill && (
        <SettleOverdueModal
          bill={settlingBill}
          formatCurrency={formatCurrency}
          onClose={() => {
            setSettlingBill(null);
            way.back();
          }}
          onConfirm={(items) => {
            void saveWithoutWaiting(settleOverdue, { bill: settlingBill, items }, () => toast.error(t("bills.settleOverdueFailed")), [["bills", settlingBill.id]]);
            celebrateSave({ kind: "new", collection: "bills", id: settlingBill.id });
            toast.success(t("toasts.periodsSettled", { count: items.length, name: settlingBill.name }));
            setSettlingBill(null);
          }}
        />
      )}

      {payingBill && (
        <MarkPaidModal
          bill={payingBill}
          isSaving={false}
          presetPeriodKey={payingPeriod}
          presetInstallmentIndex={payingInstallment}
          onClose={() => {
            setPayingBill(null);
            way.back();
          }}
          onConfirm={handleConfirmPaid}
          onClearing={() => {
            const b = payingBill;
            way.from(() => setPayingBill(b));
            setPayingBill(null);
            setClearingBill(b);
          }}
        />
      )}

      {clearingBill && <ClearBillModal bill={clearingBill} onClose={() => { setClearingBill(null); way.back(); }} onConfirm={handleConfirmClear} />}

      {/* `!== null`, not truthiness: this period is month 0. */}
      {breakdownMonth !== null && (
        <MonthBreakdownModal
          title={breakdownMonth === 0 ? t("bills.thisMonthTitle") : breakdownMonth === 1 ? t("bills.nextMonthTitle") : monthTitleFmt.format(new Date(now.getFullYear(), now.getMonth() + breakdownMonth, 1))}
          forecast={breakdownMonth === 0 ? thisMonth : breakdownMonth === 1 ? forecast : monthForecast(bills, now, breakdownMonth)}
          // Next month only: debt from months gone by is not "this month", and the page carries its own overdue figure, but a plan
          // for next month is not honest while it is outstanding. The same items as the late tile: one walk, `arrears`.
          arrears={breakdownMonth === 1 ? owed : []}
          categoryFor={categoryFor}
          formatCurrency={formatCurrency}
          emptyText={breakdownMonth === 0 ? t("bills.nothingThisMonth") : t("bills.nothingNextMonth")}
          onClose={() => setBreakdownMonth(null)}
        />
      )}

      <UndoPaymentDialog
        target={undoTarget}
        guard={deleteGuard}
        formatCurrency={formatCurrency}
        onClose={closeUndo}
        onConfirm={(payment) => {
          handleDeletePayment(payment);
          way.done();
          setUndoTarget(null);
        }}
      />

      <DeleteBillDialog bill={deleteTarget} guard={deleteGuard} deleting={deleting} onClose={closeDelete} onConfirm={() => void confirmDelete()} />
    </PageShell>
  );
}
