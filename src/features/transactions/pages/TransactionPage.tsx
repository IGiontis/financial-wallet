import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { Row, Col, Card, CardBody, Table, Badge, Modal, ModalHeader, ModalBody, ModalFooter } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { FiEdit2, FiGitCommit, FiList, FiTrendingDown, FiTrendingUp, FiUsers } from "react-icons/fi";
import { MoneyTile } from "../../../shared/components/MoneyTile";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";
import { MoneyTree, type TreeDay, type TreeLeaf } from "../../../shared/components/MoneyTree";
import { useLocalStorage } from "../../../shared/hooks/useLocalStorage";
import { toast } from "react-toastify";
import type { Transaction, Category } from "../../../shared/types/IndexTypes";
import { useTransactions, useCategories, useCreateTransaction, useUpdateTransaction, useDeleteTransaction } from "../hooks/useTransactions";
import { useTranslation } from "react-i18next";
import { toneChip } from "../../../shared/utils/tone";
import { useDebounce } from "../../../shared/hooks/useDebounce";
import { SearchInput } from "../../../shared/components/SearchInput";
import { SelectField } from "../../../shared/components/SelectField";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { CreateTransactionDTO, UpdateTransactionDTO } from "../../../shared/types/IndexTypes";
import { categoryLabel } from "../../../shared/utils/categories";
import { Skeleton, SkeletonCard, SkeletonHeading, SkeletonRows, SkeletonTable } from "../../../shared/components/Skeletons";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../../shared/hooks/usePageLoad";
import { firestoreToDate, dateFormat, startOfDay, formatDay, formatWeekdayDayYear } from "../../../shared/utils/dates";
import { localeUpperCase } from "../../../shared/utils/upperCase";
import { TransactionCalendar, MobileCalendar } from "../components/TransactionCalendar";
import { tapDay } from "../dateRanges";
import AddTransactionModal from "../components/AddTransactionModal";
import TransferWizard, { type TransferDraft } from "../components/TransferWizard";
import TransferSheet from "../components/TransferSheet";
import { useDeleteTransfer } from "../hooks/useTransfers";
import { oneRowPerMove, transferOf } from "../transfers";
import EditTransactionModal from "../components/EditTransactionModal";
import TransactionViewModal from "../components/TransactionsViewModal";
import styles from "./css/TransactionPage.module.css";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { answerOrLetGo } from "../../../shared/utils/pendingRecords";
import { PageShell } from "../../../shared/components/PageShell";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";
import { useToday } from "../../../shared/hooks/useToday";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { goalPaid, isDebtTransfer, isGoalWithdrawal, isMoneyMove } from "../../../shared/utils/moneyModel";
import { computeFilterTotals } from "../filterTotals";
import { categoryChoices, matchesSearch, type CategoryChoice } from "../transactionFilter";
import { searchQuery as foldSearch } from "../../../shared/utils/search";
import { useSearchNames } from "../hooks/useSearchNames";
import { TransactionsCalendarTab } from "../components/TransactionsCalendarTab";
import { findCategory } from "../../../shared/utils/categories";
import { useRecordLocks, type LockState } from "../hooks/useRecordLocks";
import { isFullyLocked } from "../linkedRecords";
import { LockNote } from "../components/LockNote";
import { useSavedFlash } from "../../../shared/feedback/saveFeedback";
import { PageHeader } from "../../../shared/components/PageHeader";
import { SectionTabs } from "../../layout/SectionTabs";
import { usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import { toastDeleted } from "../../../shared/feedback/toastDeleted";
import { useWayBack } from "../../../shared/hooks/useWayBack";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { RowsShift } from "../../../shared/motion/RowsShift";
import { StepSlide } from "../../../shared/motion/StepSlide";

const PAGE_SIZE = 15;

// ─── Tinted chips ─────────────────────────────────────────────────────────────
// Built from the semantic tokens rather than fixed pastels, so the fill and text
// both track the active theme (light pastel on white, muted glow on dark).

const tinted = (token: string, strength = 16): React.CSSProperties => ({
  background: `color-mix(in srgb, var(${token}) ${strength}%, transparent)`,
  color: `var(${token})`,
});

function getInvestmentBadgeStyle(contributionType: string | undefined): React.CSSProperties {
  return { fontSize: "var(--fs-caption)", border: "none", ...(contributionType === "withdrawal" ? toneChip("invest") : tinted("--bs-primary")) };
}

/** Money back out of a goal is the one to notice, so it is the stronger of the two. */
function getGoalBadgeStyle(contributionType: string | undefined): React.CSSProperties {
  return { fontSize: "var(--fs-caption)", border: "none", ...toneChip("goal", contributionType === "withdrawal") };
}

/**
 * A row's amount, as a chip: the wash and the lettering are the theme's — on
 * the dark theme a faint tint of the colour, on the light one no wash, the
 * money in deep green and the money out plain ink (`--figure-chip-*`).
 */
function getAmountChipStyle(tx: Transaction): React.CSSProperties {
  // The tone's own 1px edge drawn inside (an inset shadow, as `toneChip`
  // does), so the chip keeps its size; the lettering stays the figure's exact
  // shade (`--figure-chip-*`), the owner's red and green.
  const chip = (accent: string, text: string, edge: string): React.CSSProperties => ({
    background: `color-mix(in srgb, var(${accent}) var(--figure-chip-wash), transparent)`,
    color: `var(${text})`,
    boxShadow: `inset 0 0 0 1px var(${edge})`,
  });
  // Neither side's colour: the money only changed account.
  if (tx.transferId) return { ...tinted("--color-text-secondary"), boxShadow: "inset 0 0 0 1px var(--border)" };
  if (tx.isGoalTransaction) return chip("--color-goal", "--figure-chip-goal", "--goal-edge");
  if (tx.isInvestmentTransaction) return chip("--color-invest", "--figure-chip-invest", "--invest-edge");
  return tx.type === "income" ? chip("--color-income", "--figure-chip-income", "--income-edge") : chip("--color-expense", "--figure-chip-expense", "--expense-edge");
}

// ─── Filter summary ───────────────────────────────────────────────────────────
// Answers "how much have I spent on Food this period?" for whatever filter is
// currently applied, by `filterTotals.ts` — the rule the calendar tab shares.

function FilterSummary({ transactions, formatCurrency }: { transactions: Transaction[]; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const { earned, spent, fromGoals, net, count } = useMemo(() => computeFilterTotals(transactions), [transactions]);

  if (count === 0) return null;

  return (
    <div className={styles.summaryBar}>
      {spent > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.totalSpent")}</span>
          <span className={styles.summaryValue} style={{ color: "var(--color-expense)" }}>
            <RollingFigure>{formatCurrency(spent)}</RollingFigure>
          </span>
        </span>
      )}

      {fromGoals > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.goalsPaid")}</span>
          <span className={styles.summaryValue} style={{ color: "var(--color-goal)" }}>
            {formatCurrency(fromGoals)}
          </span>
        </span>
      )}

      {earned > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.totalEarned")}</span>
          <span className={styles.summaryValue} style={{ color: "var(--color-income)" }}>
            <RollingFigure>{formatCurrency(earned)}</RollingFigure>
          </span>
        </span>
      )}

      {/* Net only adds information when both sides are present */}
      {spent > 0 && earned > 0 && (
        <span className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t("transactions.net")}</span>
          <span className={styles.summaryValue} style={{ color: net >= 0 ? "var(--color-income)" : "var(--color-expense)" }}>
            {net >= 0 ? "+" : ""}
            {formatCurrency(net)}
          </span>
        </span>
      )}

      <span className={styles.summaryCount}>{t("transactions.transactionCount", { count })}</span>
    </div>
  );
}

function resolveCategory(tx: Transaction, categories: Category[]): Category | undefined {
  if (tx.isGoalTransaction) {
    return { id: "__goal__", name: "Goal", icon: "🎯", type: "expense", isDefault: true, userId: null, createdAt: new Date(), updatedAt: new Date() } as Category;
  }
  if (tx.isInvestmentTransaction) return categories.find((c) => c.name === "Investments");
  return findCategory(categories, tx.categoryId) as Category | undefined;
}

/** The list's filter by kind or category. */
function CategorySelect({ value, onChange, categories }: { value: string; onChange: (v: string) => void; categories: CategoryChoice[] }) {
  const { t } = useTranslation();
  return (
    <SelectField
      size="sm"
      label={t("common.category")}
      options={[
        { value: "all", label: t("transactions.allCategories") },
        { value: "income", label: t("transactions.income"), icon: "💰" },
        { value: "expense", label: t("transactions.expense"), icon: "💸" },
        ...categories.map((c) => ({ value: c.value, label: categoryLabel(c.name, t), icon: c.icon, keywords: [c.name], group: t("transactions.categories") })),
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

function DeleteConfirmModal({ transaction, isDeleting, onConfirm, onClose, lock }: { transaction: Transaction; isDeleting: boolean; onConfirm: () => void | Promise<unknown>; onClose: () => void; lock?: LockState }) {
  const { t } = useTranslation();
  const deleteGuard = useOfflineGuard("delete");
  // Half of a linked set goes only with the rest of it, from where it was written.
  const held = !!lock?.pending || (!!lock?.lock && lock.lock.kind !== "goalPaid");
  // Runs once; nothing here closes or presses again until the delete answers.
  const [run, running] = useRunOnce();
  const working = running || isDeleting;
  const close = () => {
    if (!working) onClose();
  };

  return (
    <Modal isOpen toggle={close} centered size="sm" backdrop={working ? "static" : true} keyboard={!working}>
      <ModalHeader toggle={working ? undefined : close}>{t("transactions.deleteTransaction")}</ModalHeader>
      <ModalBody>
        <p style={{ fontSize: "var(--fs-lead)", margin: 0 }}>
          {t("transactions.deleteConfirm", { defaultValue: "Are you sure you want to delete {{name}}?", name: transaction.description })}
        </p>
        <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{t("transactions.deleteUndoneWarning", { defaultValue: "This cannot be undone." })}</p>
        {deleteGuard.locked && <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{deleteGuard.reason}</p>}
        <LockNote state={lock} onLeave={close} deleting />
      </ModalBody>
      <ModalFooter>
        <ActionButton intent="cancel" onClick={close} disabled={working}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton intent="destroy" onClick={() => void run(onConfirm)} disabled={working || deleteGuard.locked || held} aria-busy={working || undefined}>
          {working ? t("common.deleting") : t("common.delete")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}

/** Money in: an income, or money taken back out of an investment. */
const isMoneyIn = (tx: Transaction) => (tx.isGoalTransaction || tx.isInvestmentTransaction ? tx.contributionType === "withdrawal" : tx.type === "income");

/** Money that only changed place: a transfer between the reader's own accounts, a debt's, or a goal's set free. */
const onlyMoved = (tx: Transaction) => isMoneyMove(tx) || isGoalWithdrawal(tx);

/**
 * One record on the phone, and one record inside a day of «Ημερολόγιο
 * συναλλαγών»: its icon, name and category, and its amount — a card to tap,
 * which opens it with its Edit and Delete. Two buttons on every row took a
 * third of its width from the name and made a list of fifteen a column of
 * thirty buttons.
 *
 * **Borrowed money reads as neither earned nor spent** (owner, 2026-11-24): a
 * loan that came into a card, and the repayment that leaves it, show no sign
 * and the body's own ink — never the green that made a 100 borrowed look
 * earned — with «δανεικά» beside the name. The day's foot then says what of
 * the day was the reader's own and what the loan's
 * (`TransactionsCalendarTab`). A repayment's interest is not one of these: it
 * is a real cost and stays red.
 */
function TransactionCard({ tx, categories, formatCurrency, onView, flash = "" }: { tx: Transaction; categories: Category[]; formatCurrency: (n: number) => string; /** Absent: the card only shows. */ onView?: () => void; flash?: string }) {
  const { t } = useTranslation();
  const cat = resolveCategory(tx, categories);
  const isInvestment = !!tx.isInvestmentTransaction;
  const isPositive = isMoneyIn(tx);
  const moved = onlyMoved(tx);
  // A tag only where it says more than the amount's sign and colour already
  // do: money into or out of a goal or an investment, or borrowed money.
  const kind = isDebtTransfer(tx)
    ? { label: t("transactions.loanMark"), style: tinted("--color-text-secondary") }
    : goalPaid(tx) > 0
      ? { label: t("transactions.fromGoal"), style: getGoalBadgeStyle("deposit") }
    : tx.isGoalTransaction || isInvestment
      ? { label: tx.contributionType === "withdrawal" ? t("transactions.withdrawal") : t("transactions.deposit"), style: tx.isGoalTransaction ? getGoalBadgeStyle(tx.contributionType) : getInvestmentBadgeStyle(tx.contributionType) }
      : undefined;

  const body = (
    <>
      <span className={styles.txIcon} style={{ background: moved ? "var(--color-background-secondary)" : isPositive ? "var(--income-wash)" : "var(--expense-wash)" }} aria-hidden>
        {cat?.icon ?? "💳"}
      </span>
      <span className={styles.txBody}>
        <span className={styles.txName}>{tx.description}</span>
        <span className={styles.txMeta}>
          {kind && (
            <span className={styles.txKind} style={kind.style}>
              {kind.label}
            </span>
          )}
          <span className={styles.txCat}>{categoryLabel(cat?.name, t) || "—"}</span>
        </span>
      </span>
      <span
        className={styles.txAmount}
        style={{ color: isDebtTransfer(tx) || isGoalWithdrawal(tx) ? "var(--color-text-primary)" : tx.transferId ? "var(--color-text-secondary)" : isPositive ? "var(--color-income-text)" : "var(--color-expense-text)" }}
      >
        {moved ? "" : isPositive ? "+" : "−"}
        {formatCurrency(tx.amount)}
      </span>
    </>
  );
  const className = `${styles.txCard} ${flash}`.trim();
  return onView ? (
    <button type="button" className={className} onClick={onView}>
      {body}
    </button>
  ) : (
    <div className={className} role="listitem">
      {body}
    </div>
  );
}

/** What the filter holds, at the top of the phone's page: out and in, then the net and how many. */
function MobileSummary({ transactions, formatCurrency }: { transactions: Transaction[]; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const { earned, spent, fromGoals, net, count } = useMemo(() => computeFilterTotals(transactions), [transactions]);
  return (
    <div className="mb-3" data-tour="transactions-list">
      <div className={styles.sumBoxes}>
        <MoneyTile label={t("transactions.totalSpent")} value={formatCurrency(spent)} sub={fromGoals > 0 ? t("transactions.goalsPaidOf", { amount: formatCurrency(fromGoals) }) : undefined} tone="expense" icon={FiTrendingDown} />
        <MoneyTile label={t("transactions.totalEarned")} value={formatCurrency(earned)} tone="income" icon={FiTrendingUp} />
      </div>
      <div className={styles.sumLine}>
        <span>
          {t("transactions.net")}{" "}
          <b style={{ color: net > 0 ? "var(--color-income-text)" : net < 0 ? "var(--color-expense-text)" : undefined }}>
            {net > 0 ? "+" : net < 0 ? "−" : ""}
            {formatCurrency(Math.abs(net))}
          </b>
        </span>
        <span>{t("transactions.transactionCount", { count })}</span>
      </div>
    </div>
  );
}

/**
 * The page's records under the day they happened, newest first, each day with
 * what it came to — so "what did Saturday cost" is a heading, not a sum.
 */
function DayGroups({ transactions, categories, formatCurrency, onView, flashClass }: { transactions: Transaction[]; categories: Category[]; formatCurrency: (n: number) => string; onView: (tx: Transaction) => void; flashClass: (id: string) => string }) {
  const { i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const weekdayFmt = dateFormat("weekdayShort", lang);
  const days = useMemo(() => {
    const groups: { key: string; date: Date; rows: Transaction[] }[] = [];
    for (const tx of transactions) {
      const date = firestoreToDate(tx.date);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.rows.push(tx);
      else groups.push({ key, date, rows: [tx] });
    }
    return groups;
  }, [transactions]);

  return (
    <>
      {days.map((day) => {
        const { net } = computeFilterTotals(day.rows);
        return (
          <section key={day.key} className={styles.dayGroup} aria-label={formatWeekdayDayYear(day.date, lang)}>
            <div className={styles.dayHead}>
              <span className={styles.dayName}>
                <span className={styles.dayWeekday}>{weekdayFmt.format(day.date)}</span> {formatDay(day.date, lang)}
              </span>
              <span style={{ color: net > 0 ? "var(--color-income-text)" : net < 0 ? "var(--color-expense-text)" : undefined }}>
                {net > 0 ? "+" : net < 0 ? "−" : ""}
                {formatCurrency(Math.abs(net))}
              </span>
            </div>
            <div className={styles.dayCards}>
              {day.rows.map((tx) => (
                <TransactionCard key={tx.id} tx={tx} categories={categories} formatCurrency={formatCurrency} onView={() => onView(tx)} flash={flashClass(tx.id)} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  const { t } = useTranslation();
  if (totalPages <= 1) return null;
  const from = (currentPage - 1) * pageSize + 1;
  const to = Math.min(currentPage * pageSize, totalItems);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 16px",
        borderTop: "1px solid var(--color-border-tertiary)",
        fontSize: "var(--fs-text)",
        color: "var(--color-text-secondary)",
        flex: "0 0 auto",
      }}
    >
      <span>{t("transactions.paginationRange", { from, to, total: totalItems })}</span>
      <div style={{ display: "flex", gap: 4 }}>
        <ActionButton size="sm" intent="plain" disabled={currentPage === 1} onClick={() => onPageChange(currentPage - 1)} style={{ padding: "2px 10px", fontSize: "var(--fs-text)" }}>
          {t("common.prev")}
        </ActionButton>
        <span style={{ display: "flex", alignItems: "center", padding: "0 8px", fontSize: "var(--fs-text)", fontWeight: 500, color: "var(--color-text-primary)" }}>
          {currentPage} / {totalPages}
        </span>
        <ActionButton size="sm" intent="plain" disabled={currentPage === totalPages} onClick={() => onPageChange(currentPage + 1)} style={{ padding: "2px 10px", fontSize: "var(--fs-text)" }}>
          {t("common.next")}
        </ActionButton>
      </div>
    </div>
  );
}

type TransactionsTab = "list" | "calendar";

/**
 * The Transactions pages: the list (`/transactions`, under «Συναλλαγές» in the
 * menu) or the same records as a month's calendar (`/calendar/transactions`,
 * under «Ημερολόγιο» since 2026-11-19) — each its own page, sharing the
 * records, the read-only view and the editor.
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
  const [currentPage, setCurrentPage] = useState(1);
  // A new page of records starts at the top of the page, not where the last
  // one was left: "Next" at the foot of fifteen cards used to open the next
  // fifteen at their foot. The page scrolls in the layout's `.page-content`.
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
  const updateMutation = useUpdateTransaction();
  const deleteMutation = useDeleteTransaction();
  const deleteTransferMutation = useDeleteTransfer();
  // Records with an online-only action on its way (`answerOrLetGo`).
  const pending = usePendingRecords();

  // The dialog closes on the optimistic row, not on the server's answer — see
  // `saveWithoutWaiting`. A rejection arrives as a toast instead.
  const handleCreate = (data: CreateTransactionDTO): Promise<void> =>
    saveWithoutWaiting(createMutation, data, () => toast.error(t("transactions.saveFailed")));

  const handleUpdate = (transactionId: string, data: UpdateTransactionDTO): Promise<void> =>
    saveWithoutWaiting(updateMutation, { transactionId, data }, () => toast.error(t("transactions.updateFailed")));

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
  // A pair with a half missing — one deleted alone before transfer rows were
  // locked, or lost — is an orphan: it can't be corrected as a pair, and it
  // is deleted as the one record it is. Naming the missing half in the
  // pair's batch would have the rules refuse the whole batch, for good.
  const isOrphanTransfer = (tx: Transaction) => {
    const pair = transferOf(transactions, tx.transferId!);
    return !(pair.out && pair.in);
  };
  // Deletes are online only: they wait for the server's answer and say it
  // honestly — 7 s at most (`answerOrLetGo`), then the dialog lets go, the row
  // stays disabled and the toast comes with the answer. A second press of the
  // same delete is never a second batch (`useOnceMutation`).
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
    // The whole row, not just its id: a bill's expense takes its payment with it.
    return answerOrLetGo(() => deleteMutation.mutateAsync(target), {
      records: [["transactions", target.id]],
      close: () => {
        way.done();
        setDeleteTransaction((open) => (open?.id === target.id ? null : open));
      },
      succeeded: () => toastDeleted(t("transactions.deleteSuccess")),
      failed: () => toast.error(t("transactions.deleteFailed")),
    });
  };

  // These only move the filter — resetting to page 1 is handled centrally below.
  // The first tap on a day starts a range, the second ends it — see `tapDay`.
  // Held here so a range set any other way forgets a half-picked one.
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
  const transactionsWithDates = useMemo(() => oneRowPerMove(transactions).map((tx) => ({ tx, date: firestoreToDate(tx.date), createdAt: firestoreToDate(tx.createdAt) })), [transactions]);

  const filteredTransactions = useMemo(() => {
    const fromMid = fromDate ? startOfDay(fromDate).getTime() : null;
    const toMid = toDate ? startOfDay(toDate).getTime() : null;
    const chosen = categoryChoiceList.find((c) => c.value === selectedCategory);
    // Investment records are shown under «Investments» (`resolveCategory`); the choice holding it keeps them.
    const keepsInvestments = !!chosen && categories.some((c) => c.name === "Investments" && chosen.ids.includes(c.id));
    const search = foldSearch(debouncedSearch);
    return transactionsWithDates
      .filter(({ tx, date }) => {
        // What the row shows is what it is found by: its category's name, a business's name, «Κέρδος».
        const matchSearch = matchesSearch(tx, search, resolveCategory(tx, categories), searchNames);
        const matchCat =
          selectedCategory === "all" ||
          (selectedCategory === "income" && tx.type === "income" && !tx.transferId) ||
          (selectedCategory === "expense" && tx.type === "expense" && !tx.transferId) ||
          (tx.isInvestmentTransaction ? keepsInvestments : !!chosen?.ids.includes(tx.categoryId));
        const txMid = startOfDay(date).getTime();
        let matchDate = true;
        if (fromMid !== null && toMid !== null) matchDate = txMid >= fromMid && txMid <= toMid;
        else if (fromMid !== null) matchDate = txMid >= fromMid;
        else if (toMid !== null) matchDate = txMid <= toMid;
        return matchSearch && matchCat && matchDate;
      })
      // Newest day first, and within a day newest first by when it was written
      // down. The day, not the date's full time: a record's date is a day, and
      // the hours some carry are noise — a form that stored UTC midnight (03:00
      // here), an import's evening — which used to decide the order within the
      // day and left it looking random.
      .sort((a, b) => {
        const d = startOfDay(b.date).getTime() - startOfDay(a.date).getTime();
        if (d !== 0) return d;
        return (b.createdAt.getTime() || 0) - (a.createdAt.getTime() || 0);
      })
      .map(({ tx }) => tx);
  }, [transactionsWithDates, debouncedSearch, selectedCategory, fromDate, toDate, categories, categoryChoiceList, searchNames]);

  // Whenever the active filter changes, jump back to page 1. Adjusting state
  // during render (rather than in an effect) avoids the extra render pass React
  // would otherwise have to throw away — see react.dev "You Might Not Need an
  // Effect". This is the single place that resets the page, so the individual
  // filter handlers don't have to remember to.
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
  // The page's records by day, newest first as the table has them; in to the left of the trunk, out to the right.
  const treeDays = useMemo<TreeDay[]>(() => {
    const byDay = new Map<number, TreeLeaf[]>();
    for (const tx of pagedTransactions) {
      const day = startOfDay(firestoreToDate(tx.date)).getTime();
      const cat = resolveCategory(tx, categories);
      // Borrowed money is neither earned nor spent here either: no sign, and
      // «δανεικά» where the category would be — the same as in a day of the
      // calendar, and as the page's own totals already count it.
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
    return [...byDay.entries()].sort(([a], [b]) => b - a).map(([time, leaves]) => ({ date: new Date(time), leaves }));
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
    // The card exists once the records have loaded; that is when to watch it.
  }, [isLoading]);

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

  // The calendar used to be a tab of this page, kept in the address as
  // `?tab=calendar`; an old link or bookmark lands on its own page under
  // «Ημερολόγιο» now (owner, 2026-11-19).
  if (view === "list" && searchParams.get("tab") === "calendar") return <Navigate to="/calendar/transactions" replace />;

  return (
    <PageShell>
      {/* The shared header card, the same on the list and on the calendar — this
          page had no header of its own at all (COMPONENTS «Known drift» 2): the
          «+» sat beside the search field, with nothing saying what the page was. */}
      <PageHeader
        title={t(tab === "calendar" ? "nav.transactionsCalendar" : "transactions.title")}
        subtitle={t(tab === "calendar" ? "transactions.calendarSubtitle" : "transactions.subtitle")}
        addLabel={t("transactions.addTransaction")}
        onAdd={() => setShowAddModal(true)}
      >
        {/* The section's pages are the header's tabs (owner, 2026-12-04). */}
        <SectionTabs section={tab === "calendar" ? "calendar" : "transactions"} />
      </PageHeader>
      {tab === "calendar" ? (
        <div>
          {isLoading ? (
            <Skeleton height={460} />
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
            {isLoading ? (
              <SkeletonCard>
                <SkeletonHeading />
                <Skeleton height={230} style={{ borderRadius: "var(--radius-card)" }} />
              </SkeletonCard>
            ) : (
              <TransactionCalendar {...calendarProps} />
            )}
          </Col>
          <Col lg={8}>
            <Card className="border-0 shadow-sm mb-3">
              <CardBody className="py-2">
                {/* Flex rather than a 12-column grid: fixed column widths crushed
                    the two buttons into each other. The actions size to their own
                    content and never shrink; the fields wrap to a second line when
                    the row runs out of room. */}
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
                      className="btn btn-outline-secondary btn-sm flex-shrink-0 d-inline-flex align-items-center"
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
                {load === "ready" && (
                  <div className="mt-2">
                    <FilterSummary transactions={filteredTransactions} formatCurrency={formatCurrency} />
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
                  <SkeletonTable columns={5} rows={8} alignEnd={[3, 4]} />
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
                      twoSided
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
                        <thead>
                          <tr>
                            <th className="ps-3" style={{ fontSize: "var(--fs-caption)", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                              {localeUpperCase(t("common.date"), i18n.resolvedLanguage)}
                            </th>
                            <th style={{ fontSize: "var(--fs-caption)", fontWeight: 600, color: "var(--color-text-secondary)" }}>{localeUpperCase(t("transactions.payee"), i18n.resolvedLanguage)}</th>
                            <th className="d-none d-xl-table-cell" style={{ fontSize: "var(--fs-caption)", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                              {localeUpperCase(t("common.category"), i18n.resolvedLanguage)}
                            </th>
                            <th className="text-end" style={{ fontSize: "var(--fs-caption)", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                              {localeUpperCase(t("common.amount"), i18n.resolvedLanguage)}
                            </th>
                            <th className="text-end pe-3 d-none d-xl-table-cell" style={{ fontSize: "var(--fs-caption)", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                              {localeUpperCase(t("common.actions"), i18n.resolvedLanguage)}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagedTransactions.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="text-center text-muted py-5">
                                {t("transactions.noneFound")}
                              </td>
                            </tr>
                          ) : (
                            pagedTransactions.map((tx) => {
                              const cat = resolveCategory(tx, categories);
                              const isPositive = isMoneyIn(tx);
                              const chipStyle = getAmountChipStyle(tx);
                              return (
                                <tr key={tx.id} className={flashClass(tx.id)} style={{ cursor: "pointer" }} onClick={() => setViewTransaction(tx)}>
                                  <td className="ps-3" style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)" }}>
                                    {formatDay(firestoreToDate(tx.date), i18n.resolvedLanguage ?? "en")}
                                  </td>
                                  {/* On a laptop the category sits under the payee: five columns did not fit beside the dates, and the amounts were cut off. */}
                                  <td style={{ fontWeight: 500 }}>
                                    {tx.description}
                                    <span className="d-block d-xl-none small fw-normal text-body-secondary">
                                      {cat?.icon} {categoryLabel(cat?.name, t) || "—"}
                                    </span>
                                    {goalPaid(tx) > 0 && (
                                      <span className="d-inline-block mt-1" style={{ ...getGoalBadgeStyle("deposit"), padding: "2px 8px", borderRadius: "var(--radius-pill)", fontWeight: 600 }}>
                                        {t("transactions.fromGoalNamed", { name: tx.fromGoalName })}
                                      </span>
                                    )}
                                  </td>
                                  <td className="d-none d-xl-table-cell">
                                    <Badge color="light" className="text-dark">
                                      {cat?.icon} {categoryLabel(cat?.name, t) || "—"}
                                    </Badge>
                                  </td>
                                  <td className="text-end">
                                    <span
                                      style={{
                                        display: "inline-block",
                                        padding: "3px 10px",
                                        borderRadius: "var(--radius-pill)",
                                        fontSize: "var(--fs-text)",
                                        fontWeight: 500,
                                        background: chipStyle.background,
                                        color: chipStyle.color,
                                        boxShadow: chipStyle.boxShadow,
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      {tx.transferId || isGoalWithdrawal(tx) ? "" : isPositive ? "+" : "−"}
                                      {formatCurrency(tx.amount)}
                                    </span>
                                  </td>
                                  <td className="text-end pe-3 d-none d-xl-table-cell">
                                    <div className="d-flex justify-content-end gap-2 align-items-center" onClick={(e) => e.stopPropagation()}>
                                      {tx.transferId && (
                                        <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: "var(--radius-pill)", fontWeight: 600, fontSize: "var(--fs-caption)", ...tinted("--color-text-secondary") }}>{t("transactions.transfer.badge")}</span>
                                      )}
                                      {!tx.transferId && !tx.isInvestmentTransaction && !tx.isGoalTransaction && (
                                        <span
                                          style={{
                                            display: "inline-block",
                                            padding: "2px 8px",
                                            borderRadius: "var(--radius-pill)",
                                            fontWeight: 600,
                                            fontSize: "var(--fs-caption)",
                                            background: `color-mix(in srgb, var(${tx.type === "income" ? "--color-income" : "--color-expense"}) 16%, transparent)`,
                                            color: tx.type === "income" ? "var(--color-income)" : "var(--color-expense)",
                                          }}
                                        >
                                          {isDebtTransfer(tx) ? t("transactions.loanMove") : tx.type === "income" ? t("transactions.income") : t("transactions.expense")}
                                        </span>
                                      )}
                                      {tx.isGoalTransaction && (
                                        <span
                                          style={{
                                            ...getGoalBadgeStyle(tx.contributionType),
                                            display: "inline-block",
                                            padding: "2px 8px",
                                            borderRadius: "var(--radius-pill)",
                                            fontWeight: 600,
                                            fontSize: "var(--fs-caption)",
                                          }}
                                        >
                                          {tx.contributionType === "withdrawal" ? t("transactions.withdrawal") : t("transactions.deposit")}
                                        </span>
                                      )}
                                      {tx.isInvestmentTransaction && !tx.isGoalTransaction && (
                                        <span
                                          style={{
                                            ...getInvestmentBadgeStyle(tx.contributionType),
                                            display: "inline-block",
                                            padding: "2px 8px",
                                            borderRadius: "var(--radius-pill)",
                                            fontWeight: 600,
                                            fontSize: "var(--fs-caption)",
                                          }}
                                        >
                                          {tx.contributionType === "withdrawal" ? t("transactions.withdrawal") : t("transactions.deposit")}
                                        </span>
                                      )}
                                      {(() => {
                                        // Half of a linked set: a goal's or a loan's record can't be
                                        // touched here; a transfer goes as its pair; a covered
                                        // expense keeps its payee and notes editable and is deleted
                                        // only with its debt.
                                        const { lock } = lockOf(tx);
                                        const orphan = !!tx.transferId && isOrphanTransfer(tx);
                                        const noEdit = isFullyLocked(lock) || orphan;
                                        const noDelete = noEdit || lock?.kind === "covered";
                                        const why = lock?.kind === "covered" ? t("transactions.lockFromDebts") : lock?.kind === "debt" ? t("transactions.debtLocked") : lock?.kind === "business" ? t("transactions.businessLocked") : undefined;
                                        return (
                                          <>
                                            <ActionButton
                                              size="sm"
                                              intent="plain"
                                              disabled={noEdit}
                                              style={{ padding: "2px 8px", opacity: noEdit ? 0.35 : 1, cursor: noEdit ? "not-allowed" : "pointer" }}
                                              onClick={() => {
                                                if (noEdit) return;
                                                if (tx.transferId) setTransferEdit(transferDraft(tx));
                                                else setEditTransaction(tx);
                                              }}
                                              title={orphan ? t("transactions.transfer.orphan") : lock?.kind === "transfer" ? t("transactions.lockTransferRow") : (why ?? t("common.edit"))}
                                            >
                                              <FiEdit2 size={13} />
                                            </ActionButton>
                                            {tx.transferId ? (
                                              // Asks first, as the transfer's own sheet does, and takes both halves.
                                              <DeleteButton iconOnly size="sm" what={tx.description} title={t("transactions.lockTransferRow")} onClick={() => deleteTransfer(tx, () => undefined)} />
                                            ) : (
                                              <DeleteButton opensConfirm iconOnly size="sm" disabled={noDelete} title={why} onClick={() => setDeleteTransaction(tx)} />
                                            )}
                                          </>
                                        );
                                      })()}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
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
        {load === "ready" && <MobileSummary transactions={filteredTransactions} formatCurrency={formatCurrency} />}
        {isLoading ? (
          <SkeletonCard>
            <SkeletonHeading />
            <Skeleton height={120} style={{ borderRadius: "var(--radius-card)" }} />
          </SkeletonCard>
        ) : (
          // Held at the top while the days scroll under it: which dates are on
          // screen is the one thing worth seeing from anywhere in the list.
          <div ref={datesRef} className={styles.stickyDates}>
            <MobileCalendar {...calendarProps} onRangeChange={handleRangeChange} />
          </div>
        )}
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
          <SkeletonRows count={8} />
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
      />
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
      {editTransaction && <EditTransactionModal transaction={editTransaction} isOpen onClose={() => { setEditTransaction(null); way.back(); }} categories={categories} onSubmit={handleUpdate} lock={lockOf(editTransaction)} />}
      {deleteTransaction && (
        <DeleteConfirmModal transaction={deleteTransaction} isDeleting={pending.busy("transactions", deleteTransaction.id)} onConfirm={handleDelete} onClose={() => { setDeleteTransaction(null); way.back(); }} lock={lockOf(deleteTransaction)} />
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
