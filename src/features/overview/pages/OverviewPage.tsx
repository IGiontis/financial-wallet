import { startOfMonth } from "date-fns";
import { monthlyFlows } from "../../analytics/analyticsUtils";
import { lazy, Suspense, useMemo, useState, useTransition } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardBody, Progress } from "reactstrap";
import { useTranslation } from "react-i18next";
import { FiActivity, FiBell, FiCalendar, FiPieChart, FiTrendingUp } from "react-icons/fi";
import type { IconType } from "react-icons";
import { Skeleton, SkeletonRows } from "../../../shared/components/Skeletons";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../../shared/hooks/usePageLoad";
import { useTransactions } from "../../transactions/hooks/useTransactions";
import { useInvestmentGoals } from "../../budget/useInvestments";
import { collected } from "../../budget/goalHolding";
import { isSavingsGoal } from "../../budget/goalKinds";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { wholePercent, round2 } from "../../../shared/utils/rounding";
import { firestoreToDate, dateFormat, endOfDay, formatMonthOf } from "../../../shared/utils/dates";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import {
  calculateMetrics,
  calculateMoneyLeft,
  filterTransactions,
  getDateRange,
  groupByMonth,
  groupByWeek,
  sumGoalSavings,
  sumInvestments,
  type CustomRange,
  type TimePeriod,
} from "../overviewUtils";
import OverviewHero from "../components/OverviewHero";
import { LiveClock } from "../components/LiveClock";
import BankStrip from "../components/BankStrip";
import { usePaydayOutlook } from "../usePaydayOutlook";
import { CashFlowLegend } from "../components/CashFlowLegend";
import { CustomRangeModal } from "../components/CustomRangeModal";
import segmented from "../../../shared/css/Segmented.module.css";
import styles from "./css/OverviewPage.module.css";
import { useBills } from "../../bills/useBills";
import { useDebts } from "../../debts/useDebts";
import { useIncomes } from "../../incomes/useIncomes";
import { incomeInMonth, salaryIncome } from "../../incomes/incomesUtils";
import { useOpeningBalance } from "../../../shared/hooks/useOpeningBalance";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { expectedByAccount, daysSince, goalHeldTotal, projectedTotal, unloggedBetween } from "../../accounts/accountsUtils";
import { usePageTab } from "../../../shared/hooks/usePageTab";
import { PageTabs } from "../../../shared/components/PageTabs";
import { pageTabIds } from "../../../shared/utils/pageTabIds";
import { currentBalance } from "../../../shared/utils/balance";
import { useNarrowScreen } from "../../../shared/hooks/useNarrowScreen";
import { useToday } from "../../../shared/hooks/useToday";
import { netWorthSeries } from "../../analytics/netWorthUtils";
import { monthTimeline } from "../../bills/monthTimeline";
import { monthForecast, overdueBills } from "../../bills/billsUtils";
import BillMonthTimeline from "../../bills/BillMonthTimeline";
import { ROW_PENDING, usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import { attentionItems, goalsProgress, netChange, positionParts, spendingByCategory } from "../overviewTabs";
import { useCategories } from "../../transactions/hooks/useTransactions";
import { categoryLabel } from "../../../shared/utils/categories";
import { AttentionList, MonthInOut, OverviewTabSkeleton, Panel, PanelSkeleton, PositionPanel, SpendingPanel, TileGrid, TodayPanel, type OverviewTile } from "../components/OverviewTabs";
import { PageShell } from "../../../shared/components/PageShell";
import { PageHeader } from "../../../shared/components/PageHeader";
import { findCategory } from "../../../shared/utils/categories";
import { debtTotals, debtsByPerson } from "../../debts/debtsUtils";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

// recharts is by far the heaviest thing on this page. Loading it separately lets
// the metric cards and goal list paint first instead of waiting on the chart.
const CashFlowChart = lazy(() => import("../components/CashFlowChart"));

/** Same height as the chart, so nothing jumps when it finishes loading. */
function ChartSkeleton() {
  return <Skeleton height={280} style={{ borderRadius: "var(--radius-tile)" }} />;
}

const PERIODS: { value: TimePeriod; labelKey: string }[] = [
  { value: "current_month", labelKey: "overview.periods.currentMonth" },
  { value: "last_3_months", labelKey: "overview.periods.last3Months" },
  { value: "last_6_months", labelKey: "overview.periods.last6Months" },
  { value: "year_to_date", labelKey: "overview.periods.yearToDate" },
  { value: "this_year", labelKey: "overview.periods.thisYear" },
  { value: "custom", labelKey: "overview.periods.custom" },
];

/**
 * One tab per first question about the same money, so a newcomer does not face them all at once. The open one is in the
 * address (`?tab=`), and the last one chosen is remembered per device.
 */
type OverviewTab = "all" | "today" | "month" | "flow" | "position";
const TABS: { id: OverviewTab; labelKey: string; icon: IconType }[] = [
  { id: "all", labelKey: "overview.tabAll", icon: FiPieChart },
  { id: "today", labelKey: "overview.tabToday", icon: FiBell },
  { id: "month", labelKey: "overview.tabMonth", icon: FiCalendar },
  // Any range, its figures and the cash-flow chart.
  { id: "flow", labelKey: "overview.tabFlow", icon: FiActivity },
  { id: "position", labelKey: "overview.tabPosition", icon: FiTrendingUp },
];
const TAB_IDS = TABS.map((tab) => tab.id);
const TABS_BASE = "overview";
/** A tab's panel, labelled by its tab (`PageTabs`). */
const panelProps = (tab: OverviewTab) => {
  const ids = pageTabIds(TABS_BASE, tab);
  return { role: "tabpanel", id: ids.panel, "aria-labelledby": ids.tab } as const;
};

export const OverviewPage = () => {
  const across = useGrow("across");
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const locale = i18n.resolvedLanguage ?? "en";
  // The app's shared day (`useToday`): nothing memoised on it recomputes each render, and what is due is counted on the same
  // day as the menu's badge.
  const now = useToday();
  // In the address (`?tab=`) like every page's tabs; a first visit opens on
  // everything at a glance, after that on the last tab chosen on this device.
  const [tab, setTab] = usePageTab<OverviewTab>(TAB_IDS, "all", "overview-tab");

  // «Σύνοψη» as a grid: from here up its three figures fit beside the money card with the menu open.
  const wide = !useNarrowScreen("(max-width: 1199.98px)");

  const [selectedPeriod, setSelectedPeriod] = useState<TimePeriod>("current_month");
  const [isPending, startTransition] = useTransition();
  const [modalOpen, setModalOpen] = useState(false);
  // Records with a write still on its way: their clickable items here wait for it (`pendingRecords`).
  const { writing } = usePendingRecords();
  const [appliedRange, setAppliedRange] = useState<CustomRange>({
    fromMonth: now.getMonth(),
    fromYear: now.getFullYear(),
    toMonth: now.getMonth(),
    toYear: now.getFullYear(),
  });

  const transactionsQuery = useTransactions();
  const goalsQuery = useInvestmentGoals();
  const { data: transactions = [] } = transactionsQuery;
  const { data: goals = [] } = goalsQuery;
  // The goals' card on «Θέση» waits for the goals on its own, as briefly (`usePageLoad`).
  const goalsLoad = usePageLoad(noAnswerYet(goalsQuery));
  const { format: formatCurrency } = useCurrencyConverter();
  const billsQuery = useBills();
  const debtsQuery = useDebts();
  const { data: bills = [] } = billsQuery;
  const { data: debts = [] } = debtsQuery;
  // A tile counted from a list that has not come yet shows a bar, not a «0,00 €» or an «all clear».
  const billsPending = noAnswerYet(billsQuery);
  const debtsPending = noAnswerYet(debtsQuery);
  const goalsPending = noAnswerYet(goalsQuery);
  // What is still open each way — the same figures the Debts page heads with.
  const openDebts = useMemo(() => debtTotals(debtsByPerson(debts)), [debts]);
  const { opening, anchors, source: openingSource, missing: openingMissing } = useOpeningBalance();
  // The page waits for the records and for what the balance is counted from, the skeleton for a few seconds at most
  // (`usePageLoad`). Without the banks' reading the balance would be a different, wrong figure.
  const load = usePageLoad(noAnswerYet(transactionsQuery) || openingMissing);
  const { accounts, readings, latest: lastReading } = useMoneyAccounts();
  // The incomes on «Έσοδα»: the ones late or waiting for the bank question go
  // on the list below, and the salary marks pay day on the month's timeline.
  const { incomes, attention: incomeAttention } = useIncomes(now);

  const balance = useMemo(() => currentBalance(transactions, opening), [transactions, opening]);
  const inGoals = useMemo(() => goalHeldTotal(transactions), [transactions]);
  const banksNow = useMemo(() => (lastReading ? projectedTotal(lastReading, transactions) : undefined), [lastReading, transactions]);
  // Under the money card: each bank as the Banks page has it now, and the
  // month so far as the Statistics count it.
  const accountFigures = useMemo(() => {
    const byAccount = expectedByAccount(accounts, lastReading, transactions);
    return accounts.map((account) => ({ id: account.id, name: account.name, amount: byAccount[account.id] ?? 0 }));
  }, [accounts, lastReading, transactions]);
  const monthSoFar = useMemo(() => {
    const flow = monthlyFlows(transactions, startOfMonth(now), now).at(-1);
    return flow ? { label: t("overview.heroThisMonth"), income: flow.income, expenses: flow.expenses, fromGoals: flow.fromGoals } : undefined;
  }, [transactions, now, t]);

  // The Planner's own walk, from the money above. With the reading's time too: pay that came early and only shows in the
  // reading must not be counted again, and is asked about instead.
  const { outlook, late: lateOccurrences, unconfirmed } = usePaydayOutlook(now, balance, lastReading?.at);


  // ── Today ──
  const attention = useMemo(() => attentionItems(bills, debts, now), [bills, debts, now]);
  const incomeItems = useMemo(() => {
    const names = new Map(incomes.map((income) => [income.id, income.name]));
    return incomeAttention.map((status) => ({ status, name: names.get(status.incomeId) ?? "" }));
  }, [incomes, incomeAttention]);
  const monthTransactions = useMemo(() => filterTransactions(transactions, getDateRange("current_month", appliedRange, endOfDay(now))), [transactions, appliedRange, now]);
  const thisMonth = useMemo(() => calculateMetrics(monthTransactions), [monthTransactions]);
  const investedThisMonth = useMemo(() => sumInvestments(monthTransactions), [monthTransactions]);

  // ── Where it went ── named the way every other screen names a category.
  const { data: categories = [] } = useCategories();
  const spending = useMemo(() => {
    const { total, parts } = spendingByCategory(monthTransactions);
    // Records whose categories no longer exist all read «Χωρίς κατηγορία»: one line for them, their amounts added.
    const merged = new Map<string, number>();
    for (const part of parts) {
      const category = findCategory(categories, part.categoryId);
      const label = part.categoryId ? `${category?.icon ?? ""} ${categoryLabel(category?.name, t) || t("analytics.unknownCategory")}`.trim() : t("overview.everythingElse");
      merged.set(label, round2((merged.get(label) ?? 0) + part.amount));
    }
    return { total, parts: [...merged].map(([label, amount]) => ({ label, amount })) };
  }, [monthTransactions, categories, t]);

  // ── The month ──
  const timeline = useMemo(() => {
    const salary = salaryIncome(incomes);
    const pay = salary ? incomeInMonth(salary, transactions, now) : undefined;
    return monthTimeline(bills, now, pay ? { ...pay, label: t("bills.timelineIncome") } : undefined);
  }, [bills, now, incomes, transactions, t]);

  // ── Position ── the same series Analytics draws, over the last six months.
  const position = useMemo(() => netWorthSeries(transactions, debts, anchors, new Date(now.getFullYear(), now.getMonth() - 5, 1), now), [transactions, debts, anchors, now]);

  // ── Banks & cash ── money the readings found gone without a record, this month.
  const monthUnlogged = useMemo(() => unloggedBetween(readings, new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)), [readings, now]);
  const readingAge = daysSince(lastReading, now);

  // ── Everything ──
  const late = useMemo(() => overdueBills(bills, now), [bills, now]);
  const lastPosition = position[position.length - 1];
  // What it is made of: the money card's own bank figures, line by line.
  const positionNow = useMemo(() => (lastPosition ? positionParts(lastPosition, banksNow, inGoals) : undefined), [lastPosition, banksNow, inGoals]);

  const minYear = useMemo(() => {
    const fallback = now.getFullYear() - 3;
    if (!transactions.length) return fallback;
    return Math.min(fallback, ...transactions.map((tx) => firestoreToDate(tx.date).getFullYear()));
  }, [transactions, now]);

  // To the end of today: `now` is the day's first reading, and a record from later today still counts.
  const dateRange = useMemo(() => getDateRange(selectedPeriod, appliedRange, endOfDay(now)), [selectedPeriod, appliedRange, now]);
  const filtered = useMemo(() => filterTransactions(transactions, dateRange), [transactions, dateRange]);

  const isSingleMonth =
    selectedPeriod === "current_month" || (selectedPeriod === "custom" && appliedRange.fromMonth === appliedRange.toMonth && appliedRange.fromYear === appliedRange.toYear);

  const chartData = useMemo(
    () =>
      isSingleMonth
        ? groupByWeek(filtered, dateRange, (n) => `${t("common.week", { defaultValue: "Week" })} ${n}`)
        : groupByMonth(filtered, (d) => dateFormat("monthYearCompact", i18n.resolvedLanguage ?? "en").format(d)),
    [filtered, isSingleMonth, dateRange, t, i18n.resolvedLanguage],
  );


  const metrics = useMemo(() => calculateMetrics(filtered), [filtered]);
  // Net flows — negative when more was withdrawn than deposited, so totals
  // across months show how much is actually tied up.
  const totalInvestments = useMemo(() => sumInvestments(filtered), [filtered]);
  const goalSavings = useMemo(() => sumGoalSavings(filtered), [filtered]);
  const moneyLeft = useMemo(() => calculateMoneyLeft(filtered), [filtered]);

  const activeGoals = useMemo(
    () =>
      goals
        .filter((g) => !g.isCompleted && g.isActive)
        .sort((a, b) => {
          if (!a.deadline && !b.deadline) return 0;
          if (!a.deadline) return 1;
          if (!b.deadline) return -1;
          return firestoreToDate(a.deadline).getTime() - firestoreToDate(b.deadline).getTime();
        })
        .slice(0, 6),
    [goals],
  );

  // The page only shows: a goal opens on its own page, on its moves.
  const openGoal = (goal: InvestmentGoalWithStats) => navigate(isSavingsGoal(goal) ? "/goals" : "/investments", { state: { goal: goal.id } });

  const customLabel = useMemo(() => {
    if (selectedPeriod !== "custom") return t("overview.periods.custom");
    const fmt = dateFormat("monthYearShort", i18n.resolvedLanguage ?? "en");
    const from = fmt.format(new Date(appliedRange.fromYear, appliedRange.fromMonth, 1));
    const to = fmt.format(new Date(appliedRange.toYear, appliedRange.toMonth, 1));
    return from === to ? from : `${from} – ${to}`;
  }, [selectedPeriod, appliedRange, i18n.resolvedLanguage, t]);

  const handlePeriodChange = (period: TimePeriod) => {
    if (period === "custom") {
      setModalOpen(true);
      return;
    }
    startTransition(() => setSelectedPeriod(period));
  };

  const goalsGlance = (
        <Panel title={t("overview.activeGoals")}>
              <p className="small text-body-secondary mb-3">{t("overview.goalsAtAGlance")}</p>

              {goalsLoad === "loading" ? (
                <SkeletonRows count={3} icon={false} />
              ) : goalsLoad === "waiting" ? (
                <PageWaiting className="py-4" />
              ) : activeGoals.length === 0 ? (
                <div className="d-flex flex-column align-items-center justify-content-center text-center text-body-secondary" style={{ height: 200, fontSize: "var(--fs-text)" }}>
                  <span>{t("overview.noGoalsYet")}</span>
                  <span>{t("overview.createOneIn")}</span>
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 10 }}>
                  {activeGoals.map((goal) => {
                    const isTargeted = goal.goalType === "targeted";
                    const pct = Math.min(goal.percentageReached ?? 0, 100);
                    const progressColor = goal.status === "behind" ? "danger" : goal.status === "ahead" ? "info" : "primary";
                    return (
                      <div
                        key={goal.id}
                        // A goal with any write on its way (a deposit not yet acknowledged, a delete) opens nothing until it lands.
                        className={`p-3 ${styles.goalCard} ${writing("investmentGoals", goal.id) ? ROW_PENDING : ""}`}
                        role="button"
                        tabIndex={writing("investmentGoals", goal.id) ? -1 : 0}
                        aria-disabled={writing("investmentGoals", goal.id) || undefined}
                        onClick={() => !writing("investmentGoals", goal.id) && openGoal(goal)}
                        onKeyDown={(e) => {
                          if ((e.key === "Enter" || e.key === " ") && !writing("investmentGoals", goal.id)) {
                            e.preventDefault();
                            openGoal(goal);
                          }
                        }}
                        style={{
                          background: "var(--color-background-secondary)",
                          borderRadius: "var(--radius-tile)",
                          borderLeft: `3px solid ${goal.color ?? "var(--bs-primary)"}`,
                          minWidth: 0,
                        }}
                      >
                        <div className="d-flex align-items-center gap-2 mb-2" style={{ minWidth: 0 }}>
                          <span className="flex-shrink-0" style={{ fontSize: 16 }}>
                            {goal.icon ?? "💰"}
                          </span>
                          <p className="fw-medium text-body-emphasis mb-0" style={{ fontSize: "var(--fs-text)", minWidth: 0, overflowWrap: "anywhere" }}>
                            {goal.name}
                          </p>
                        </div>

                        {isTargeted && goal.targetAmount ? (
                          <>
                            <div ref={across}>
                              <Progress value={pct} color={progressColor} style={{ height: 4, borderRadius: "var(--radius-pill)", marginBottom: 5 }} />
                            </div>
                            <div className="d-flex justify-content-between text-body-secondary" style={{ fontSize: "var(--fs-caption)" }}>
                              <span><RollingFigure>{formatCurrency(collected(goal))}</RollingFigure></span>
                              <span className="fw-medium">
                                <RollingFigure>{`${wholePercent(pct)}%`}</RollingFigure>
                              </span>
                            </div>
                          </>
                        ) : (
                          <p className="fw-medium text-body-emphasis mb-0" style={{ fontSize: "var(--fs-lead)" }}>
                            <RollingFigure>{formatCurrency(goal.totalSaved)}</RollingFigure>
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
        </Panel>
  );

  const goalProgress = goalsProgress(goals);
  // What this month's bills have already had paid — the same figure as «πληρωμένα» on the Bills page.
  const billsPaid = monthForecast(bills, now, 0).prepaid;
  const billsRows = billsPaid > 0.005 ? [{ label: t("overview.tileBillsPaid"), value: formatCurrency(billsPaid), tone: "var(--color-income-text)" }] : undefined;

  const tiles: OverviewTile[] = [
    late.bills.length > 0
      ? { to: "/bills/pay", label: t("nav.bills"), value: t("overview.tileLate", { count: late.bills.length }), sub: formatCurrency(late.total), tone: "var(--color-expense-text)", rows: billsRows, pending: billsPending }
      : { to: "/bills", label: t("nav.bills"), value: t("overview.allClearShort"), sub: t("overview.tileNothingLate"), tone: "var(--color-income-text)", rows: billsRows, pending: billsPending },
    { to: "/transactions", label: t("nav.transactions"), value: formatCurrency(thisMonth.totalExpenses), sub: t("overview.soFarThisMonth") },
    // Only with a debt still open. The net is what you would be left with if everything were settled today.
    ...(openDebts.owedByMe > 0 || openDebts.owedToMe > 0
      ? [
          {
            to: "/debts",
            label: t("nav.debts"),
            value: `${openDebts.net > 0 ? "+" : openDebts.net < 0 ? "−" : ""}${formatCurrency(Math.abs(openDebts.net))}`,
            sub: t(openDebts.net >= 0 ? "overview.tileDebtNetIn" : "overview.tileDebtNetOut"),
            tone: openDebts.net > 0 ? "var(--color-income-text)" : openDebts.net < 0 ? "var(--color-expense-text)" : undefined,
            rows: [
              { label: t("overview.tileDebtOwe"), value: formatCurrency(openDebts.owedByMe), tone: openDebts.owedByMe > 0 ? "var(--color-expense-text)" : undefined },
              { label: t("overview.tileDebtLent"), value: formatCurrency(openDebts.owedToMe), tone: openDebts.owedToMe > 0 ? "var(--color-income-text)" : undefined },
            ],
          },
        ]
      : []),
    goalProgress.target > 0
      ? { to: "/goals", label: t("nav.goals"), value: `${goalProgress.percent}%`, sub: t("overview.tileGoalsOf", { saved: formatCurrency(goalProgress.saved), target: formatCurrency(goalProgress.target) }), tone: "var(--color-goal)", pending: goalsPending }
      : { to: "/goals", label: t("nav.goals"), value: formatCurrency(lastPosition?.saved ?? 0), sub: t("overview.tileSaved"), tone: "var(--color-invest)", pending: goalsPending },
    // The net position takes the debts off: without them it would be a different, wrong figure.
    { to: "/analytics", label: t("nav.analytics"), value: formatCurrency(lastPosition?.net ?? balance), sub: t("overview.netPosition"), pending: debtsPending },
    { to: "/incomes", label: t("nav.incomes"), value: formatCurrency(thisMonth.totalIncome), sub: t("overview.tileCameIn") },
    { to: "/investments", label: t("nav.investments"), value: `${investedThisMonth >= 0 ? "+" : "−"}${formatCurrency(Math.abs(investedThisMonth))}`, sub: t("overview.tileInvestedMonth"), tone: "var(--color-invest)" },
  ];

  // Loading, the page keeps its own frame (the header, the tabs, the open tab's panels), with bars where the figures will be.
  const loading = load === "loading";

  const change = netChange(position);
  // The wide screen's three, over the pay-day card. What the money card says there (what there is) is not said twice.
  const figures: OverviewTile[] = [
    { to: "/incomes", label: t("overview.cameIn"), value: formatCurrency(thisMonth.totalIncome), sub: t("overview.soFarThisMonth"), tone: "var(--color-income-text)" },
    {
      to: "/transactions",
      label: t("overview.wentOut"),
      value: formatCurrency(thisMonth.totalExpenses),
      sub: thisMonth.fromGoals > 0 ? t("transactions.goalsPaidOf", { amount: formatCurrency(thisMonth.fromGoals) }) : t("overview.soFarThisMonth"),
      tone: "var(--color-expense-text)",
    },
    {
      to: "/analytics",
      label: t("overview.netPosition"),
      value: formatCurrency(lastPosition?.net ?? balance),
      sub: change ? `${change.amount >= 0 ? "▲" : "▼"} ${formatCurrency(Math.abs(change.amount))} ${t("overview.sinceMonth", { month: formatMonthOf(change.since, locale) })}` : "",
      pending: debtsPending,
    },
  ];
  const whileLoading = (list: OverviewTile[]) => (loading ? list.map((tile) => ({ ...tile, pending: true })) : list);

  const attentionList = (
    <AttentionList
      items={attention}
      pending={billsPending || debtsPending}
      incomes={incomeItems}
      late={lateOccurrences}
      unconfirmed={unconfirmed}
      now={now}
      formatCurrency={formatCurrency}
    />
  );

  // A failed read is tried again on its own (`installQueryAutoRetry`): no message, nothing for the user to do.
  if (load === "waiting") {
    return (
      <PageShell>
        <PageHeader title={t("overview.title")} subtitle={dateFormat("dayMonthWeekday", locale).format(now)} />
        <PageWaiting />
      </PageShell>
    );
  }


  return (
    <PageShell>
      <CustomRangeModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onApply={(range) => {
          setAppliedRange(range);
          startTransition(() => setSelectedPeriod("custom"));
        }}
        initialRange={appliedRange}
        minYear={minYear}
      />

      {/* The page's name and the day, and in the same card which view is chosen: labelled and full width, so on a phone each tab
         is a real target. */}
      <PageHeader
        title={t("overview.title")}
        subtitle={
          <>
            {dateFormat("dayMonthWeekday", locale).format(now)}
            {" · "}
            {/* Ticks on its own: the page is not re-rendered each second. */}
            <LiveClock locale={locale} />
          </>
        }
      >
        <PageTabs
          base={TABS_BASE}
          label={t("overview.title")}
          tabs={TABS.map(({ id, labelKey, icon }) => ({ id, label: t(labelKey), icon }))}
          value={tab}
          onChange={setTab}
          data-tour="overview-tabs"
        />
      </PageHeader>

      {/* Nothing is shown on two tabs, but for a wide screen's «Σύνοψη», which gathers what the others lead with. "All" is the answer and the way to every page; "Today" what needs doing and what moved;
         "The month" its in and out and its bills in order; "Position" what you are worth and your goals. */}
      {tab === "all" && (
        <div className={styles.allStack} {...panelProps("all")}>
          <div>
            <OverviewHero
              bankStrip={<BankStrip inCard hasAccounts={accounts.length > 0} latest={lastReading} age={readingAge} formatCurrency={formatCurrency} />}
              balance={balance}
              source={openingSource}
              isLoading={openingMissing || loading}
              banks={banksNow}
              inGoals={inGoals}
              accounts={accountFigures}
              month={wide ? undefined : monthSoFar}
              around={
                wide
                  ? {
                      underMoney: loading ? (
                        <PanelSkeleton>
                          <SkeletonRows count={3} />
                        </PanelSkeleton>
                      ) : (
                        <>
                          {attentionList}
                          {(goalsLoad !== "ready" || activeGoals.length > 0) && goalsGlance}
                        </>
                      ),
                      overAnswer: <TileGrid className={styles.figures} tiles={whileLoading(figures)} />,
                      underAnswer: loading ? (
                        <PanelSkeleton>
                          <SkeletonRows count={4} icon={false} />
                        </PanelSkeleton>
                      ) : (
                        <SpendingPanel parts={spending.parts} total={spending.total} formatCurrency={formatCurrency} />
                      ),
                    }
                  : undefined
              }
              outlook={outlook}
              now={now}
              formatCurrency={formatCurrency}
              locale={locale}
            />
          </div>
          {!wide && <TileGrid tiles={whileLoading(tiles)} />}
        </div>
      )}

      {loading && tab !== "all" && <OverviewTabSkeleton tab={tab} />}

      {tab === "today" && !loading && (
        <div className={styles.stack} {...panelProps("today")}>
          {attentionList}
          <TodayPanel transactions={transactions} categories={categories} now={now} formatCurrency={formatCurrency} />
        </div>
      )}

      {tab === "month" && !loading && (
        <div className={styles.stack} {...panelProps("month")}>
          <MonthInOut
            income={thisMonth.totalIncome}
            expenses={thisMonth.totalExpenses}
            fromGoals={thisMonth.fromGoals}
            unlogged={monthUnlogged}
            formatCurrency={formatCurrency}
            sub={outlook.known ? t("overview.paydayOn", { date: dateFormat("dayShort", locale).format(outlook.date) }) : undefined}
          />
          <SpendingPanel parts={spending.parts} total={spending.total} formatCurrency={formatCurrency} />

          {/* The month in order, last: the figures above answer "how is it
              going", this is the detail for whoever wants the dates. */}
          {bills.length > 0 && (
            <Panel>
              <BillMonthTimeline timeline={timeline} now={now} formatCurrency={formatCurrency} locale={locale} onOpenBill={() => navigate("/bills/pay")} />
            </Panel>
          )}
        </div>
      )}

      {tab === "position" && !loading && (
        <div className={styles.stack} {...panelProps("position")}>
          <PositionPanel series={position} parts={positionNow} formatCurrency={formatCurrency} locale={locale} />
          {goalsGlance}
        </div>
      )}

      {tab === "flow" && !loading && (
      <div {...panelProps("flow")}>
      <div className="d-flex justify-content-end mb-3">
        <div className={`${segmented.group} ${styles.periodPicker}`}>
          {PERIODS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => handlePeriodChange(p.value)}
              disabled={isPending}
              className={`${segmented.item} ${selectedPeriod === p.value ? segmented.active : ""}`}
            >
              {p.value === "custom" ? customLabel : t(p.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* Unequal tiles: the figure that answers "am I all right" takes four times the area of the ones that qualify it. */}
      <div className={styles.bento} style={{ opacity: isPending ? 0.5 : 1, transition: "opacity 0.2s" }}>

        <Card className="mb-0">
          <CardBody className={styles.stat}>
            <span className={styles.statLabel}>{t("overview.totalIncome")}</span>
            <span className={styles.statValue} style={{ color: "var(--color-income-text)" }}>
              <RollingFigure>{formatCurrency(metrics.totalIncome)}</RollingFigure>
            </span>
          </CardBody>
        </Card>

        <Card className="mb-0">
          <CardBody className={styles.stat}>
            <span className={styles.statLabel}>{t("overview.totalExpenses")}</span>
            <span className={styles.statValue} style={{ color: "var(--color-expense-text)" }}>
              <RollingFigure>{formatCurrency(metrics.totalExpenses)}</RollingFigure>
            </span>
            {metrics.fromGoals > 0 && <span className="small text-body-secondary">{t("transactions.goalsPaidOf", { amount: formatCurrency(metrics.fromGoals) })}</span>}
          </CardBody>
        </Card>

        <Card className={`${styles.wide} mb-0`}>
          <CardBody className={styles.stat}>
            <span className={styles.statLabel}>{t("overview.netIncome")}</span>
            <span className={styles.statValue} style={{ color: metrics.netIncome >= 0 ? "var(--color-income-text)" : "var(--color-expense-text)" }}>
              <RollingFigure>{formatCurrency(metrics.netIncome)}</RollingFigure>
            </span>
            {/* The same two figures again as one rule: "net" is a subtraction,
                and a subtraction is easier to believe when you can see it. */}
            {metrics.totalIncome + metrics.totalExpenses > 0 && (
              <span ref={across} className={styles.split} aria-hidden>
                <span style={{ width: `${(metrics.totalExpenses / (metrics.totalIncome + metrics.totalExpenses)) * 100}%`, background: "var(--color-expense)" }} />
                <span style={{ width: `${(metrics.totalIncome / (metrics.totalIncome + metrics.totalExpenses)) * 100}%`, background: "var(--color-income)" }} />
              </span>
            )}
          </CardBody>
        </Card>

        <Card className="mb-0">
          <CardBody className={styles.stat}>
            <span className={styles.statLabel}>{t("overview.invested")}</span>
            <span className={styles.statValue} style={{ color: "var(--color-invest)" }}>
              <RollingFigure>{formatCurrency(totalInvestments)}</RollingFigure>
            </span>
          </CardBody>
        </Card>

        <Card className="mb-0">
          <CardBody className={styles.stat}>
            <span className={styles.statLabel}>{t("overview.goalSavings")}</span>
            <span className={styles.statValue} style={{ color: "var(--color-goal)" }}>
              <RollingFigure>{formatCurrency(goalSavings)}</RollingFigure>
            </span>
          </CardBody>
        </Card>

        <Card className={`${styles.wide} mb-0`}>
          <CardBody className={styles.stat}>
            <span className={styles.statLabel}>{t("overview.moneyLeft")}</span>
            <span className={styles.statValue} style={{ color: moneyLeft >= 0 ? "var(--color-income-text)" : "var(--color-expense-text)" }}>
              <RollingFigure>{formatCurrency(moneyLeft)}</RollingFigure>
            </span>
          </CardBody>
        </Card>

        <Card className={`${styles.full} mb-0`}>
            <CardBody className="p-3 p-sm-4">
              <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                <div>
                  <p className="fw-medium mb-0" style={{ fontSize: "var(--fs-lead)" }}>
                    {t("overview.cashFlow")}
                  </p>
                  <p className="small text-body-secondary mb-0">{isSingleMonth ? t("overview.weeklyBreakdown") : t("overview.monthlyBreakdown")}</p>
                </div>
                <CashFlowLegend />
              </div>

              {chartData.length === 0 ? (
                <div className="d-flex align-items-center justify-content-center text-body-secondary" style={{ height: 280, fontSize: "var(--fs-lead)" }}>
                  {t("overview.noTransactionsPeriod")}
                </div>
              ) : (
                <Suspense fallback={<ChartSkeleton />}>
                  {/* Compact axis on phones, full currency labels from sm up */}
                  <div className="d-sm-none">
                    <CashFlowChart data={chartData} formatCurrency={formatCurrency} compact />
                  </div>
                  <div className="d-none d-sm-block">
                    <CashFlowChart data={chartData} formatCurrency={formatCurrency} />
                  </div>
                </Suspense>
              )}
            </CardBody>
          </Card>

      </div>
      </div>
      )}

    </PageShell>
  );
};
