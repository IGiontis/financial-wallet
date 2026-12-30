import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { Row, Col, Card, CardBody, Table } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { FiGitCommit, FiList, FiUsers } from "react-icons/fi";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";
import { MoneyTree, MoneyTreeSkeleton, type TreeDay, type TreeLeaf } from "../../../shared/components/MoneyTree";
import { useLocalStorage } from "../../../shared/hooks/useLocalStorage";
import { toast } from "react-toastify";
import type { Transaction, CreateTransactionDTO } from "../../../shared/types/IndexTypes";
import { useTransactions, useCategories, useCreateTransaction, useDeleteTransaction } from "../hooks/useTransactions";
import { useTranslation } from "react-i18next";
import { useDebounce } from "../../../shared/hooks/useDebounce";
import { SearchInput } from "../../../shared/components/SearchInput";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { categoryLabel } from "../../../shared/utils/categories";
import { seededName } from "../../../shared/utils/categoryPresets";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../../shared/hooks/usePageLoad";
import { firestoreToDate, startOfDay } from "../../../shared/utils/dates";
import { TransactionCalendar, MobileCalendar } from "../components/TransactionCalendar";
import { tapDay } from "../dateRanges";
import AddTransactionModal from "../components/AddTransactionModal";
import TransferWizard, { type TransferDraft } from "../components/TransferWizard";
import TransferSheet from "../components/TransferSheet";
import GoalMoneyPick from "../../budget/GoalMoneyPick";
import type { GoalMoneyKind } from "../../budget/goalMoneyChoices";
import { useDeleteTransfer } from "../hooks/useTransfers";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { oneRowPerMove, transferOf } from "../transfers";
import EditTransactionModal from "../components/EditTransactionModal";
import { DeleteTransactionModal } from "../components/DeleteTransactionModal";
import { useTransactionChanges } from "../hooks/useTransactionChanges";
import TransactionViewModal from "../components/TransactionsViewModal";
import styles from "./css/TransactionPage.module.css";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { answerOrLetGo } from "../../../shared/utils/pendingRecords";
import { PageShell } from "../../../shared/components/PageShell";
import { useToday } from "../../../shared/hooks/useToday";
import { goalPaid, isDebtTransfer } from "../../../shared/utils/moneyModel";
import { byDayThenWritten, categoryChoices, matchesSearch } from "../transactionFilter";
import { searchQuery as foldSearch } from "../../../shared/utils/search";
import { useSearchNames } from "../hooks/useSearchNames";
import { TransactionsCalendarSkeleton } from "../components/TransactionsCalendarSkeleton";
import { TransactionsCalendarTab } from "../components/TransactionsCalendarTab";
import { DayGroupsSkeleton, FilterSummarySkeleton, MobileSummarySkeleton, TransactionsTableHead, TransactionsTableSkeleton } from "../components/TransactionSkeletons";
import { useRecordLocks } from "../hooks/useRecordLocks";
import { useSavedFlash } from "../../../shared/feedback/saveFeedback";
import { PageHeader } from "../../../shared/components/PageHeader";
import { SectionTabs } from "../../layout/SectionTabs";
import { usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import { toastDeleted } from "../../../shared/feedback/toastDeleted";
import { useWayBack } from "../../../shared/hooks/useWayBack";
import { RowsShift } from "../../../shared/motion/RowsShift";
import { StepSlide } from "../../../shared/motion/StepSlide";
import { resolveCategory, isMoneyIn, onlyMoved } from "../rowLook";
import { TransactionTableRow } from "../components/TransactionTableRow";
import { TransactionCard } from "../components/TransactionCard";
import { CategorySelect } from "../components/CategorySelect";
import { FilterSummary } from "../components/FilterSummary";
import { Pagination } from "../components/Pagination";
import { MobileSummary } from "../components/MobileSummary";
import { DayGroups } from "../components/DayGroups";

const PAGE_SIZE = 15;

type TransactionsTab = "list" | "calendar";

/**
 * The Transactions pages: the list (`/transactions`) or the same records as a month's calendar (`/calendar/transactions`) — sharing
 * the records, the read-only view and the editor.
 */
export function TransactionsPage({ view = "list" }: { view?: TransactionsTab } = {}) {
  const { t, i18n } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  // Seeded from the URL so a category clicked on the Analytics screen arrives
  // here already applied, rather than dumping the reader into an unfiltered list.
  const [searchParams] = useSearchParams();
  const tab = view;
  const [selectedCategory, setSelectedCategory] = useState<string>(() => searchParams.get("category") ?? "all");
  // Untouched (`undefined`), the range is this year to today, and moves with the app's day.
  const today = useToday();
  const [pickedFrom, setFromDate] = useState<Date | null | undefined>(undefined);
  const [pickedTo, setToDate] = useState<Date | null | undefined>(undefined);
  const fromDate = useMemo(() => (pickedFrom === undefined ? new Date(today.getFullYear(), 0, 1) : pickedFrom), [pickedFrom, today]);
  const toDate = pickedTo === undefined ? today : pickedTo;
  const [showAddModal, setShowAddModal] = useState(false);
  const [editTransaction, setEditTransaction] = useState<Transaction | null>(null);
  const [deleteTransaction, setDeleteTransaction] = useState<Transaction | null>(null);
  // A transfer being written or corrected: "new" from the wizard's third kind, or the pair's figures.
  const [transferEdit, setTransferEdit] = useState<TransferDraft | "new" | null>(null);
  const [goalMoney, setGoalMoney] = useState<GoalMoneyKind | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  // A new page of records starts at the top, not where the last one was left. The page scrolls in the layout's `.page-content`.
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    const scroller = document.querySelector(".page-content");
    if (scroller) scroller.scrollTop = 0;
  }, [currentPage]);

  const [viewTransaction, setViewTransaction] = useState<Transaction | null>(null);
  const way = useWayBack("transactions");
  /** The record's own window gives way to its editor or the «are you sure» — cancelled there, it comes back. */
  const leaveView = () => {
    way.from(viewTransaction ? () => setViewTransaction(viewTransaction) : undefined);
    setViewTransaction(null);
  };
  // Which records are half of a linked set. The debts are read only once a
  // record is opened and only if nothing has loaded them — see `useRecordLocks`.
  const lockOf = useRecordLocks(!!(viewTransaction || editTransaction || deleteTransaction));

  const debouncedSearch = useDebounce(searchQuery, 300);

  const transactionsQuery = useTransactions();
  const categoriesQuery = useCategories();
  const { data: transactions = [] } = transactionsQuery;
  const { data: categories = [] } = categoriesQuery;
  // The skeleton for a few seconds at most, then the page — see `usePageLoad`.
  const load = usePageLoad(noAnswerYet(transactionsQuery, categoriesQuery));
  const { format: formatCurrency } = useCurrencyConverter();

  const createMutation = useCreateTransaction();
  const { update, remove } = useTransactionChanges();
  const deleteMutation = useDeleteTransaction();
  const deleteTransferMutation = useDeleteTransfer();
  const deleteGuard = useOfflineGuard("delete");
  // Records with an online-only action on its way (`answerOrLetGo`).
  const pending = usePendingRecords();

  // The dialog closes on the optimistic row, not on the server's answer — see
  // `saveWithoutWaiting`. A rejection arrives as a toast instead.
  const handleCreate = (data: CreateTransactionDTO): Promise<void> =>
    saveWithoutWaiting(createMutation, data, () => toast.error(t("transactions.saveFailed")));

  // A transfer is corrected as the pair it is, never one half at a time.
  const transferDraft = (tx: Transaction): TransferDraft => {
    const pair = transferOf(transactions, tx.transferId!);
    return {
      id: tx.transferId!,
      from: tx.accountId ?? "",
      to: pair.in?.accountId ?? "",
      amount: tx.amount,
      date: firestoreToDate(tx.date),
      label: tx.description,
      note: tx.notes,
      createdAt: firestoreToDate(tx.createdAt),
      inReading: tx.inReading,
    };
  };
  // A pair with a half missing is an orphan: it can't be corrected as a pair, and is deleted as the one record it is. Naming the
  // missing half would have the rules refuse the whole batch, for good.
  const isOrphanTransfer = (tx: Transaction) => {
    const pair = transferOf(transactions, tx.transferId!);
    return !(pair.out && pair.in);
  };
  // Deletes are online only: the dialog waits for the answer 7 s at most (`answerOrLetGo`), then lets go, the row stays disabled and the
  // toast comes with the answer. A second press of the same delete is never a second batch (`useOnceMutation`).
  const deleteTransfer = (tx: Transaction, close: () => void) => {
    const pair = transferOf(transactions, tx.transferId!);
    const halves = [pair.out, pair.in, tx].filter((row): row is Transaction => !!row);
    return answerOrLetGo((): Promise<unknown> => (pair.out && pair.in ? deleteTransferMutation.mutateAsync(tx.transferId!) : deleteMutation.mutateAsync(pair.out ?? pair.in ?? tx)), {
      records: halves.map((row) => ["transactions", row.id] as const),
      close,
      succeeded: () => toastDeleted(t("transactions.deleteSuccess")),
      failed: () => toast.error(t("transactions.deleteFailed")),
    });
  };

  const handleDelete = () => {
    if (!deleteTransaction) return;
    const target = deleteTransaction;
    return remove(target, () => {
      way.done();
      setDeleteTransaction((open) => (open?.id === target.id ? null : open));
    });
  };

  // These only move the filter; the page is reset centrally below. The first tap on a day starts a range, the second ends it
  // (`tapDay`). Held here so a range set any other way forgets a half-picked one.
  const [dayAnchor, setDayAnchor] = useState<Date | null>(null);
  const handleDaySelect = useCallback(
    (date: Date) => {
      const next = tapDay(dayAnchor, date);
      setFromDate(next.range.from);
      setToDate(next.range.to);
      setDayAnchor(next.anchor);
    },
    [dayAnchor],
  );

  const handleFromChange = useCallback(
    (d: Date | null) => {
      setDayAnchor(null);
      setFromDate(d);
      if (d && toDate && startOfDay(d).getTime() > startOfDay(toDate).getTime()) setToDate(null);
    },
    [toDate],
  );

  const handleToChange = useCallback(
    (d: Date | null) => {
      if (d && fromDate && startOfDay(d).getTime() < startOfDay(fromDate).getTime()) return;
      setDayAnchor(null);
      setToDate(d);
    },
    [fromDate],
  );

  // The user's categories one per name, and «Δουλειά», «Μεταφορά», «Δάνεια» when some record carries them.
  const categoryChoiceList = useMemo(() => categoryChoices(categories, transactions, { label: (name) => categoryLabel(name, t) }), [categories, transactions, t]);
  const searchNames = useSearchNames();

  // A transfer is listed once, by the half that left: its pair is one move, not money both spent and earned.
  const datedTransactions = useMemo(() => byDayThenWritten(oneRowPerMove(transactions)), [transactions]);

  const filteredTransactions = useMemo(() => {
    const fromMid = fromDate ? startOfDay(fromDate).getTime() : null;
    const toMid = toDate ? startOfDay(toDate).getTime() : null;
    const chosen = categoryChoiceList.find((c) => c.value === selectedCategory);
    // Investment records are shown under «Investments» (`resolveCategory`); the choice holding it keeps them.
    const keepsInvestments = !!chosen && categories.some((c) => seededName(c) === "Investments" && chosen.ids.includes(c.id));
    const search = foldSearch(debouncedSearch);
    return datedTransactions
      .filter(({ tx, day }) => {
        // What the row shows is what it is found by: its category's name, a business's name, «Κέρδος».
        const matchSearch = matchesSearch(tx, search, resolveCategory(tx, categories), searchNames);
        const matchCat =
          selectedCategory === "all" ||
          (selectedCategory === "income" && tx.type === "income" && !tx.transferId) ||
          (selectedCategory === "expense" && tx.type === "expense" && !tx.transferId) ||
          (tx.isInvestmentTransaction ? keepsInvestments : !!chosen?.ids.includes(tx.categoryId));
        let matchDate = true;
        if (fromMid !== null && toMid !== null) matchDate = day >= fromMid && day <= toMid;
        else if (fromMid !== null) matchDate = day >= fromMid;
        else if (toMid !== null) matchDate = day <= toMid;
        return matchSearch && matchCat && matchDate;
      })
      .map(({ tx }) => tx);
  }, [datedTransactions, debouncedSearch, selectedCategory, fromDate, toDate, categories, categoryChoiceList, searchNames]);

  // Whenever the filter changes, back to page 1 — the only place that resets it. State adjusted during render, not in an effect, to
  // avoid an extra render pass (react.dev, "You Might Not Need an Effect").
  const filterSignature = `${debouncedSearch}|${selectedCategory}|${fromDate?.getTime() ?? ""}|${toDate?.getTime() ?? ""}`;
  const [lastFilterSignature, setLastFilterSignature] = useState(filterSignature);
  if (filterSignature !== lastFilterSignature) {
    setLastFilterSignature(filterSignature);
    setCurrentPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / PAGE_SIZE));
  const pagedTransactions = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredTransactions.slice(start, start + PAGE_SIZE);
  }, [filteredTransactions, currentPage]);
  // The row just saved lights up, on the table and on the phone's cards alike.
  const pagedIds = useMemo(() => pagedTransactions.map((tx) => tx.id), [pagedTransactions]);
  const flashClass = useSavedFlash("transactions", pagedIds);

  const isLoading = load === "loading";
  // Still nothing after the skeleton's time: the lists show a quiet line, the add stays.
  const waiting = load === "waiting";
  // The account holds no record at all (not «none match the filter»): an invitation to the first.
  const noneYet = load === "ready" && transactions.length === 0;
  const invite = (
    <div className="text-center text-body-secondary py-5 px-3">
      <p className="fs-1 mb-2" aria-hidden>
        🧾
      </p>
      <p className="fw-medium text-body-emphasis mb-1">{t("transactions.emptyTitle")}</p>
      <p className="small mb-3">{t("transactions.emptyHint")}</p>
      <ActionButton intent="add" onClick={() => setShowAddModal(true)}>
        + {t("transactions.addTransaction")}
      </ActionButton>
    </div>
  );

  // Table or tree, per device — how one likes to read a list is not a fact about the money.
  const [txView, setTxView] = useLocalStorage<"table" | "tree">("transactions-view", "table");
  // The page's records by day, each day's in the table's own order.
  const treeDays = useMemo<TreeDay[]>(() => {
    const byDay = new Map<number, TreeLeaf[]>();
    for (const tx of pagedTransactions) {
      const day = startOfDay(firestoreToDate(tx.date)).getTime();
      const cat = resolveCategory(tx, categories);
      // Borrowed money is neither earned nor spent here either: no sign, and «δανεικά» where the category would be — as the page's own
      // totals count it.
      const loanMove = isDebtTransfer(tx);
      const leaf: TreeLeaf = {
        id: tx.id,
        direction: isMoneyIn(tx) ? "in" : "out",
        neutral: onlyMoved(tx),
        label: tx.description || categoryLabel(cat?.name, t) || "—",
        amount: Math.abs(tx.amount),
        icon: cat?.icon,
        note: tx.transferId ? t("transactions.transfer.badge") : loanMove ? t("transactions.loanMark") : goalPaid(tx) > 0 ? `${categoryLabel(cat?.name, t)} · ${t("transactions.fromGoal")}` : categoryLabel(cat?.name, t) || undefined,
      };
      byDay.set(day, [...(byDay.get(day) ?? []), leaf]);
    }
    return [...byDay].map(([time, leaves]) => ({ date: new Date(time), leaves }));
  }, [pagedTransactions, categories, t]);

  // How tall the held dates are, so each day's heading holds just under them
  // — the card changes height with the screen and the language.
  const datesRef = useRef<HTMLDivElement>(null);
  const [datesHeight, setDatesHeight] = useState(0);
  useEffect(() => {
    const el = datesRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setDatesHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const calendarProps = {
    allTransactions: transactions,
    fromDate,
    toDate,
    onFromChange: handleFromChange,
    onToChange: handleToChange,
    onDaySelect: handleDaySelect,
  };
  // Both ends at once: set one after the other, the second was checked against
  // the first's old value, and stepping back a month refused its own end.
  const handleRangeChange = useCallback((range: { from: Date | null; to: Date | null }) => {
    setDayAnchor(null);
    setFromDate(range.from);
    setToDate(range.to);
  }, []);

  // An old link or bookmark to the calendar as a tab (`?tab=calendar`) lands on the calendar's own page.
  if (view === "list" && searchParams.get("tab") === "calendar") return <Navigate to="/calendar/transactions" replace />;

  return (
    <PageShell>
      <PageHeader
        title={t(tab === "calendar" ? "nav.transactionsCalendar" : "transactions.title")}
        subtitle={t(tab === "calendar" ? "transactions.calendarSubtitle" : "transactions.subtitle")}
        addLabel={t("transactions.addTransaction")}
        onAdd={() => setShowAddModal(true)}
      >
        {/* The section's pages are the header's tabs. */}
        <SectionTabs section={tab === "calendar" ? "calendar" : "transactions"} />
      </PageHeader>
      {tab === "calendar" ? (
        <div>
          {isLoading ? (
            <TransactionsCalendarSkeleton />
          ) : waiting ? (
            <PageWaiting />
          ) : (
            <TransactionsCalendarTab
              transactions={transactions}
              renderRecords={(records, inDialog) => (
                <div className={styles.dayCards} role={inDialog ? "list" : undefined}>
                  {records.map((tx) => (
                    <TransactionCard
                      key={tx.id}
                      tx={tx}
                      categories={categories}
                      formatCurrency={formatCurrency}
                      // Under the month a card opens its view; in the day's dialog it only shows.
                      onView={inDialog ? undefined : () => setViewTransaction(tx)}
                    />
                  ))}
                </div>
              )}
            />
          )}
        </div>
      ) : (
      <div>
      {/* ── Desktop ── */}
      <div className="d-none d-lg-block">
        <Row className="g-4">
          <Col lg={4}>
            <TransactionCalendar {...calendarProps} />
          </Col>
          <Col lg={8}>
            <Card className="border-0 shadow-sm mb-3">
              <CardBody className="py-2">
                {/* Flex, not a 12-column grid, whose fixed widths crush the two buttons: they never shrink, and the fields wrap to a second line. */}
                <div className="d-flex flex-wrap align-items-center gap-2">
                  <div style={{ flex: "0 1 20rem", minWidth: 0 }}>
                    <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder={t("transactions.searchPlaceholder")} size="sm" />
                  </div>
                  <div style={{ flex: "0 1 16rem", minWidth: 0 }}>
                    <CategorySelect
                      value={selectedCategory}
                      onChange={setSelectedCategory}
                      categories={categoryChoiceList}
                    />
                  </div>
                  <div className="d-flex gap-2 ms-auto flex-shrink-0">
                    {/* To «Δικαιούχοι & κατηγορίες», where a rename reaches every record. */}
                    <Link
                      to="/names/payees"
                      className="btn btn-outline-secondary flex-shrink-0 d-inline-flex align-items-center"
                      style={{ whiteSpace: "nowrap", height: "var(--control-h)" }}
                      title={t("transactions.managePayees")}
                      aria-label={t("transactions.managePayees")}
                    >
                      <FiUsers size={14} />
                      {/* Label only where there's room for it */}
                      <span className="d-none d-xl-inline ms-1">{t("transactions.payees")}</span>
                    </Link>
                  </div>
                </div>

                {/* Totals for the active filter — e.g. how much on Food this month */}
                {!waiting && (
                  <div className="mt-2">
                    {isLoading ? <FilterSummarySkeleton /> : <FilterSummary transactions={filteredTransactions} formatCurrency={formatCurrency} />}
                  </div>
                )}
              </CardBody>
            </Card>


            <div className="mb-2">
              <ViewSwitch
                block
                label={t("transactions.viewLabel")}
                value={txView}
                onChange={setTxView}
                options={[
                  { id: "table", label: t("transactions.viewTable"), icon: FiList },
                  { id: "tree", label: t("transactions.viewTree"), icon: FiGitCommit },
                ]}
              />
            </div>

            <Card className="border-0 shadow-sm" data-tour="transactions-list">
              <CardBody className={txView === "tree" ? "p-3" : "p-0"}>
                {isLoading ? (
                  txView === "tree" ? <MoneyTreeSkeleton /> : <TransactionsTableSkeleton />
                ) : waiting ? (
                  <PageWaiting />
                ) : noneYet ? (
                  invite
                ) : txView === "tree" ? (
                  pagedTransactions.length === 0 ? (
                    <p className="text-center text-muted py-4 mb-0">{t("transactions.noneFound")}</p>
                  ) : (
                    <MoneyTree
                      days={treeDays}
                      today={startOfDay(new Date())}
                      formatCurrency={formatCurrency}
                      locale={i18n.resolvedLanguage ?? "en"}
                      label={t("transactions.viewTree")}
                      onOpen={(id) => {
                        const tx = pagedTransactions.find((x) => x.id === id);
                        if (tx) setViewTransaction(tx);
                      }}
                    />
                  )
                ) : (
                  <StepSlide at={fromDate?.getTime() ?? 0}>
                    <RowsShift by={`${debouncedSearch}|${selectedCategory}`} className={styles.tableScroll}>
                      <Table hover className="mb-0">
                        <TransactionsTableHead />
                        <tbody>
                          {pagedTransactions.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="text-center text-muted py-5">
                                {t("transactions.noneFound")}
                              </td>
                            </tr>
                          ) : (
                            pagedTransactions.map((tx) => (
                              <TransactionTableRow
                                key={tx.id}
                                tx={tx}
                                categories={categories}
                                formatCurrency={formatCurrency}
                                flash={flashClass(tx.id)}
                                lock={lockOf(tx).lock}
                                orphan={!!tx.transferId && isOrphanTransfer(tx)}
                                guard={deleteGuard}
                                onView={() => setViewTransaction(tx)}
                                onEdit={() => (tx.transferId ? setTransferEdit(transferDraft(tx)) : setEditTransaction(tx))}
                                onDelete={() => (tx.transferId ? deleteTransfer(tx, () => undefined) : setDeleteTransaction(tx))}
                              />
                            ))
                          )}
                        </tbody>
                      </Table>
                    </RowsShift>
                  </StepSlide>
                )}
              </CardBody>
              <Pagination currentPage={currentPage} totalPages={totalPages} totalItems={filteredTransactions.length} pageSize={PAGE_SIZE} onPageChange={setCurrentPage} />
            </Card>
          </Col>
        </Row>
      </div>

      {/* ── Mobile ── */}
      {/* ── Mobile ── One scroll, the page's own. What the filter holds
          first, then the dates, the search, and the records by day. */}
      <div className="d-lg-none" style={{ ["--dates-height" as string]: `${datesHeight}px` }}>
        {isLoading ? <MobileSummarySkeleton /> : !waiting && <MobileSummary transactions={filteredTransactions} formatCurrency={formatCurrency} />}
        {/* Held at the top while the days scroll under it: which dates are on screen is the one thing worth seeing from anywhere
            in the list. */}
        <div ref={datesRef} className={styles.stickyDates}>
          <MobileCalendar {...calendarProps} onRangeChange={handleRangeChange} />
        </div>
        <div className="mb-2">
          <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder={t("transactions.searchShort")} />
        </div>
        <div className="d-flex gap-2 align-items-center mb-3">
          <div style={{ flex: 1, minWidth: 0 }}>
            <CategorySelect value={selectedCategory} onChange={setSelectedCategory} categories={categoryChoiceList} />
          </div>
          <Link to="/names/payees" className="btn btn-outline-secondary flex-shrink-0 d-inline-flex align-items-center" style={{ height: "var(--control-h)" }} aria-label={t("transactions.managePayees")} title={t("transactions.managePayees")}>
            <FiUsers size={15} />
          </Link>
        </div>

        {isLoading ? (
          <DayGroupsSkeleton />
        ) : waiting ? (
          <PageWaiting />
        ) : noneYet ? (
          invite
        ) : pagedTransactions.length === 0 ? (
          <p className="text-center text-muted py-5 mb-0">{t("transactions.noneFound")}</p>
        ) : (
          <StepSlide at={fromDate?.getTime() ?? 0}>
            <RowsShift by={`${debouncedSearch}|${selectedCategory}`}>
              <DayGroups transactions={pagedTransactions} categories={categories} formatCurrency={formatCurrency} onView={setViewTransaction} flashClass={flashClass} />
            </RowsShift>
          </StepSlide>
        )}
        <Card className="border-0 shadow-sm mt-3">
          <Pagination currentPage={currentPage} totalPages={totalPages} totalItems={filteredTransactions.length} pageSize={PAGE_SIZE} onPageChange={setCurrentPage} />
        </Card>
      </div>
      </div>
      )}

      <AddTransactionModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        categories={categories}
        onSubmit={handleCreate}
        onPickTransfer={() => {
          setShowAddModal(false);
          setTransferEdit("new");
        }}
        onPickGoalMoney={(of) => {
          setShowAddModal(false);
          setGoalMoney(of);
        }}
      />
      {goalMoney && (
        <GoalMoneyPick
          of={goalMoney}
          onClose={() => setGoalMoney(null)}
          onBack={() => {
            setGoalMoney(null);
            setShowAddModal(true);
          }}
        />
      )}
      {transferEdit && (
        <TransferWizard
          initial={transferEdit === "new" ? undefined : transferEdit}
          onClose={() => {
            setTransferEdit(null);
            way.back();
          }}
          onBack={
            transferEdit === "new"
              ? () => {
                  setTransferEdit(null);
                  setShowAddModal(true);
                }
              : undefined
          }
        />
      )}
      {editTransaction && <EditTransactionModal transaction={editTransaction} isOpen onClose={() => { setEditTransaction(null); way.back(); }} categories={categories} onSubmit={update} lock={lockOf(editTransaction)} />}
      {deleteTransaction && (
        <DeleteTransactionModal transaction={deleteTransaction} isDeleting={pending.busy("transactions", deleteTransaction.id)} onConfirm={handleDelete} onClose={() => { setDeleteTransaction(null); way.back(); }} lock={lockOf(deleteTransaction)} />
      )}
      {viewTransaction?.transferId && (
        <TransferSheet
          out={viewTransaction}
          inn={transferOf(transactions, viewTransaction.transferId).in}
          formatCurrency={formatCurrency}
          editBlocked={isOrphanTransfer(viewTransaction) ? t("transactions.transfer.orphan") : undefined}
          onClose={() => setViewTransaction(null)}
          onEdit={() => {
            if (isOrphanTransfer(viewTransaction)) return;
            setTransferEdit(transferDraft(viewTransaction));
            leaveView();
          }}
          onDelete={() => {
            // The sheet stays, locked, until the answer (7 s at most) — then closes.
            const shown = viewTransaction;
            return deleteTransfer(shown, () => setViewTransaction((open) => (open?.id === shown.id ? null : open)));
          }}
        />
      )}
      {viewTransaction && !viewTransaction.transferId && (
        <TransactionViewModal
          transaction={viewTransaction}
          records={transactions}
          categories={categories}
          formatCurrency={formatCurrency}
          lock={lockOf(viewTransaction)}
          onClose={() => setViewTransaction(null)}
          onEdit={() => {
            setEditTransaction(viewTransaction);
            leaveView();
          }}
          onDelete={() => {
            setDeleteTransaction(viewTransaction);
            leaveView();
          }}
        />
      )}
    </PageShell>
  );
}
