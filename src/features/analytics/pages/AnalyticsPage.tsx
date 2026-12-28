import { useCallback, useMemo, useState, useTransition } from "react";
import { FiArrowDownLeft, FiArrowUpRight, FiGrid, FiRepeat } from "react-icons/fi";
import { Alert } from "reactstrap";
import { useTranslation } from "react-i18next";
import { Skeleton, SkeletonChartCard } from "../../../shared/components/Skeletons";
import dash from "../components/css/Dashboard.module.css";
import styles from "../components/css/Analytics.module.css";
import { PageHeader } from "../../../shared/components/PageHeader";
import { PageShell } from "../../../shared/components/PageShell";
import { PageTabs } from "../../../shared/components/PageTabs";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { useLocalStorage } from "../../../shared/hooks/useLocalStorage";
import { noAnswerYet, usePageLoad } from "../../../shared/hooks/usePageLoad";
import { usePageTab } from "../../../shared/hooks/usePageTab";
import { useToday } from "../../../shared/hooks/useToday";
import { categoryLabel, findCategory } from "../../../shared/utils/categories";
import { dateFormat } from "../../../shared/utils/dates";
import { pageTabIds } from "../../../shared/utils/pageTabIds";
import { useCategories, useTransactions } from "../../transactions/hooks/useTransactions";
import SliceTransactionsModal from "../../transactions/components/SliceTransactionsModal";
import { OTHER_CATEGORY_ID, sliceTransactions, topPayees, type Payee } from "../../transactions/transactionInsights";
import {
  ANALYTICS_RANGES,
  monthPace,
  monthlyFlows,
  rangeStart,
  savingsRate,
  spendingDays,
  spendingWaterfall,
  WATERFALL_FROM_GOALS_ID,
  WATERFALL_GOALS_ID,
  WATERFALL_INCOME_ID,
  WATERFALL_LEFTOVER_ID,
  WATERFALL_SAVINGS_ID,
  withinRange,
  type AnalyticsRange,
} from "../analyticsUtils";
import { firstRecordMonth, hasLastYear, lastYearWindow, monthLedger, periodTotals } from "../dashboardUtils";
import { useFixedMonth } from "../useFixedMonth";
import { IncomeMonthsDetails, IncomeSourcesDetails, PaceDetails, WaterfallDetails, WeekdayDetails } from "../components/CardDetails";
import { CashFlowCard } from "../components/CashFlowCard";
import { CategoryTrendCard } from "../components/CategoryTrendCard";
import { ChartCard } from "../components/ChartCard";
import { signedWith, weekdayNames } from "../../../shared/charts/chartTheme";
import { DashboardKpis } from "../components/DashboardKpis";
import IncomeMonthsChart from "../components/IncomeMonthsChart";
import { IncomesBillsCard } from "../components/IncomesBillsCard";
import { Legend } from "../components/Legend";
import MonthPaceChart from "../components/MonthPaceChart";
import MonthShares from "../components/MonthShares";
import PayeeBars from "../components/PayeeBars";
import { SpendingAtAGlance, SpendingPayments } from "../components/SpendingFigures";
import { TwoWayCard } from "../components/TwoWayCard";
import WeekdayChart from "../components/WeekdayChart";

/** One tab per question. The open one is in the address (`?tab=`), and the last one chosen is remembered per device. */
const TABS = [
  { id: "summary", icon: FiGrid },
  { id: "expenses", icon: FiArrowUpRight },
  { id: "income", icon: FiArrowDownLeft },
  { id: "flow", icon: FiRepeat },
] as const;
type AnalyticsTab = (typeof TABS)[number]["id"];
const TAB_IDS = TABS.map((tab) => tab.id);
const TABS_BASE = "analytics";

export function AnalyticsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";

  const [range, setRange] = useLocalStorage<AnalyticsRange>("analytics-range", "6m");
  const [tab, setTab] = usePageTab<AnalyticsTab>(TAB_IDS, "summary", "analytics-tab");
  const [isPending, startTransition] = useTransition();

  // The app's one day: the same object between renders, moving at midnight. Its time of day is that of the first
  // reading, so nothing here may compare a record's time against it: the helpers count whole days, months, or up to
  // the end of today.
  const now = useToday();

  const transactionsQuery = useTransactions();
  const { data: transactions = [] } = transactionsQuery;
  // The skeleton for a few seconds at most, then the page — see `usePageLoad`.
  const load = usePageLoad(noAnswerYet(transactionsQuery));
  const { data: categories = [] } = useCategories();
  const { format: formatCurrency } = useCurrencyConverter();

  const monthFmt = dateFormat("monthYearCompact", lang);

  // ── Base data ──────────────────────────────────────────────────────────────

  const from = useMemo(() => rangeStart(range, now), [range, now]);
  const scoped = useMemo(() => withinRange(transactions, from, now), [transactions, from, now]);
  // This month's fixed part — the Incomes page's income, the Bills page's bills — for the charts' markers.
  const fixedMonth = useFixedMonth(transactions, now);
  const flows = useMemo(() => monthlyFlows(scoped, from, now), [scoped, from, now]);

  const nameFor = useCallback(
    (categoryId: string) => {
      const category = findCategory(categories, categoryId);
      return category ? categoryLabel(category.name, t) : t("analytics.unknownCategory");
    },
    [categories, t],
  );

  // ── Months, spending and income ────────────────────────────────────────────

  const ledger = useMemo(() => monthLedger(flows, now), [flows, now]);

  // At a glance: from the same `flows` as the charts below, so a total here is the number the line sums to.

  const totals = useMemo(() => periodTotals(flows), [flows]);

  // Last year's same stretch — only when the records reach back to its first
  // month, or every figure would read as a rise from nothing.
  const firstMonth = useMemo(() => firstRecordMonth(transactions), [transactions]);
  const yearBefore = useMemo(() => lastYearWindow(from, now), [from, now]);
  const comparable = hasLastYear(yearBefore, firstMonth);
  const lastYearFlows = useMemo(
    () => (yearBefore ? monthlyFlows(withinRange(transactions, yearBefore.from, yearBefore.to), yearBefore.from, yearBefore.to) : []),
    [transactions, yearBefore],
  );
  const lastYearTotals = useMemo(() => (comparable ? periodTotals(lastYearFlows) : undefined), [comparable, lastYearFlows]);

  const kpiMonths = useMemo(() => flows.map((f) => ({ income: f.income, expenses: f.expenses, net: f.net, rate: savingsRate(f.income, f.kept) ?? null })), [flows]);

  // ── Where the money goes ───────────────────────────────────────────────────

  const waterfall = useMemo(() => spendingWaterfall(scoped), [scoped]);

  // The steps that are not categories get their own words: the category lookup would call them "Uncategorised".
  const waterfallLabel = useCallback(
    (id: string) => {
      if (id === WATERFALL_INCOME_ID) return t("analytics.flow.income");
      // "Left over" is the wrong word for a negative remainder: nothing was
      // left, the month ran past what came in.
      if (id === WATERFALL_LEFTOVER_ID) return t(waterfall[waterfall.length - 1]?.balance < 0 ? "analytics.waterfall.shortBy" : "analytics.waterfall.leftover");
      if (id === OTHER_CATEGORY_ID) return t("analytics.waterfall.otherCategories");
      if (id === WATERFALL_SAVINGS_ID) return t("analytics.moneyFlow.savings");
      if (id === WATERFALL_FROM_GOALS_ID) return t("overview.fromGoals");
      if (id === WATERFALL_GOALS_ID) return t("analytics.moneyFlow.goals");
      return nameFor(id);
    },
    [nameFor, t, waterfall],
  );

  const iconFor = useCallback((id: string) => findCategory(categories, id)?.icon ?? "🧾", [categories]);
  // What there was to share out: the income and, when goals gave some, that too.
  const givenByGoals = waterfall.find((step) => step.id === WATERFALL_FROM_GOALS_ID);
  const toShare = (givenByGoals ?? waterfall[0]).balance;

  // The records behind a category's bar, opened from it.
  const [picked, setPicked] = useState<string | null>(null);
  const pickedRows = useMemo(
    () => (picked ? sliceTransactions(scoped, "expense", waterfall.filter((step) => step.kind === "expense").map((step) => ({ categoryId: step.id })), picked) : []),
    [picked, scoped, waterfall],
  );
  const pickedTotal = useMemo(() => pickedRows.reduce((sum, tx) => sum + Math.abs(tx.amount), 0), [pickedRows]);

  // ── Habits & pace ──────────────────────────────────────────────────────────

  const days = useMemo(() => spendingDays(scoped), [scoped]);
  const payees = useMemo(() => topPayees(scoped, "expense"), [scoped]);

  // Deliberately unscoped: this card is always "this month against last month",
  // whatever window the rest of the page is showing.
  const pace = useMemo(() => monthPace(transactions, now), [transactions, now]);

  // The income half: where it comes from, and whether it can be relied on.
  const incomeSources = useMemo(() => topPayees(scoped, "income", Infinity), [scoped]);
  const incomeMonths = useMemo(() => ledger.rows.map((row) => ({ label: monthFmt.format(row.start), income: row.income, running: row.running })), [ledger, monthFmt]);
  const incomeTotal = useMemo(() => flows.reduce((sum, flow) => sum + flow.income, 0), [flows]);
  // Per finished month, as in the month-by-month sheet: the month under way would drag it down with income still to
  // come. Undefined while the only month on screen is the running one.
  const incomeAverage = ledger.average?.income;

  // How lumpy it is: the average gap from the average, as a share of it. A
  // salary sits near zero; work invoiced in bursts runs high.
  const incomeSpread = useMemo(() => {
    const finished = ledger.rows.filter((row) => !row.running);
    if (finished.length < 2 || incomeAverage === undefined || incomeAverage <= 0) return undefined;
    const spread = finished.reduce((sum, row) => sum + Math.abs(row.income - incomeAverage), 0) / finished.length;
    return Math.round((spread / incomeAverage) * 100);
  }, [ledger, incomeAverage]);
  const incomeShare = useCallback((row: Payee) => t("analytics.income.shareOfAll", { percent: incomeTotal > 0 ? Math.round((row.amount / incomeTotal) * 100) : 0 }), [t, incomeTotal]);
  const paceGap = pace.currentTotal - pace.previousToDate;

  // ── Render ─────────────────────────────────────────────────────────────────

  // A failed read is tried again on its own (`installQueryAutoRetry`): no message, nothing for the user to do.
  const noData = t("analytics.noData");
  const panelIds = pageTabIds(TABS_BASE, tab);

  return (
    <PageShell>
      <PageHeader title={t("analytics.title")} subtitle={t("analytics.subtitle")}>
        <PageTabs base={TABS_BASE} label={t("analytics.title")} tabs={TABS.map(({ id, icon }) => ({ id, icon, label: t(`analytics.tabs.${id}`) }))} value={tab} onChange={setTab} />
      </PageHeader>

      {load === "waiting" ? (
        <PageWaiting />
      ) : load !== "loading" && transactions.length === 0 ? (
        <Alert color="secondary" className="small mb-0">
          {t("analytics.nothingYet")}
        </Alert>
      ) : (
        <>
          <ViewSwitch
            className="mb-3"
            label={t("analytics.period")}
            options={ANALYTICS_RANGES.map((id) => ({ id, label: t(`analytics.range.${id}`) }))}
            value={range}
            onChange={(next) => startTransition(() => setRange(next))}
          />

          <div role="tabpanel" id={panelIds.panel} aria-labelledby={panelIds.tab} style={{ opacity: isPending ? 0.5 : 1, transition: "opacity 0.2s" }}>
            {load === "loading" ? (
              <div aria-busy>
                {tab === "summary" && (
                  <div className={dash.kpis}>
                    {[0, 1, 2, 3].map((i) => (
                      <section key={i} className={dash.kpi}>
                        <Skeleton height={11} width="55%" />
                        <Skeleton height={24} width="70%" style={{ marginTop: 6 }} />
                        <Skeleton height={28} style={{ marginTop: 8 }} />
                      </section>
                    ))}
                  </div>
                )}
                <div className={styles.grid}>
                  <SkeletonChartCard height={220} />
                  <SkeletonChartCard height={220} />
                </div>
              </div>
            ) : tab === "summary" ? (
              <>
                <DashboardKpis
                  current={totals}
                  lastYear={lastYearTotals}
                  months={kpiMonths}
                  rangeLabel={t(`analytics.range.${range}`)}
                  formatCurrency={formatCurrency}
                  locale={lang}
                />
                <div className="d-grid gap-3">
                  <SpendingAtAGlance transactions={scoped} from={from} now={now} days={days} nameFor={nameFor} formatCurrency={formatCurrency} />
                  {/* The Overview's «Ταμειακή ροή», over this page's range. */}
                  <CashFlowCard transactions={scoped} from={from} now={now} single={range === "1m"} formatCurrency={formatCurrency} noData={noData} fixed={fixedMonth} />
                </div>
              </>
            ) : tab === "expenses" ? (
              <div className={styles.grid}>
                {/* `auto`, not `tall`: a row per category, so in a fixed box it would scroll inside itself. */}
                <ChartCard
                  auto
                  title={t("analytics.waterfall.title")}
                  hint={`${t(givenByGoals ? "analytics.waterfall.sharedGoals" : "analytics.waterfall.shared")}. ${t("transactions.tapSliceToOpen")}`}
                  value={formatCurrency(toShare)}
                  valueTone="income"
                  empty={waterfall.length <= 2 ? noData : undefined}
                  details={{ content: <WaterfallDetails steps={waterfall} nameFor={waterfallLabel} iconFor={iconFor} formatCurrency={formatCurrency} /> }}
                >
                  <MonthShares steps={waterfall} nameFor={waterfallLabel} iconFor={iconFor} formatCurrency={formatCurrency} onPick={setPicked} />
                </ChartCard>
                {/* Together they are about as tall as the card beside them. */}
                <div className={styles.stack}>
                  <ChartCard auto zoomable={false} title={t("transactions.whoYouPayMost")} empty={payees.length === 0 ? noData : undefined}>
                    <PayeeBars rows={payees} tone="expense" noteFor={(row) => t("transactions.timesCount", { count: row.count })} formatCurrency={formatCurrency} />
                  </ChartCard>
                  <SpendingPayments transactions={scoped} allTransactions={transactions} from={from} now={now} formatCurrency={formatCurrency} />
                </div>
                <CategoryTrendCard transactions={transactions} categories={categories} now={now} nameFor={nameFor} formatCurrency={formatCurrency} noData={noData} />
                <ChartCard
                  title={t("analytics.weekday.title")}
                  hint={t("analytics.weekday.hint")}
                  value={days.busiest ? weekdayNames(lang)[days.busiest.weekday] : "—"}
                  empty={days.busiest ? undefined : noData}
                  details={{ content: <WeekdayDetails totals={days.weekdayTotals} locale={lang} formatCurrency={formatCurrency} /> }}
                >
                  <WeekdayChart totals={days.weekdayTotals} formatCurrency={formatCurrency} locale={lang} />
                </ChartCard>
                <ChartCard
                  title={t("analytics.pace.title")}
                  hint={t("analytics.pace.short")}
                  // Spending more than last month is the bad direction, so the sign
                  // and the colour have to agree with that, not with the arithmetic.
                  value={signedWith(formatCurrency)(paceGap)}
                  valueTone={paceGap > 0 ? "expense" : "income"}
                  details={{
                    content: (
                      <PaceDetails
                        pace={pace}
                        legend={
                          <Legend
                            items={[
                              { color: "var(--color-expense)", label: t("analytics.pace.thisMonth") },
                              { color: "var(--color-text-secondary)", label: t("analytics.pace.lastMonth") },
                            ]}
                          />
                        }
                        formatCurrency={formatCurrency}
                      />
                    ),
                  }}
                >
                  <MonthPaceChart data={pace.points} formatCurrency={formatCurrency} />
                </ChartCard>
              </div>
            ) : tab === "income" ? (
              incomeTotal > 0 ? (
                <div className={styles.grid}>
                  <ChartCard
                        title={t("analytics.income.stabilityTitle")}
                        hint={t("analytics.income.stabilityHint")}
                        value={incomeAverage === undefined ? "—" : formatCurrency(incomeAverage)}
                        valueTone="income"
                        empty={incomeMonths.length === 0 ? noData : undefined}
                        details={{
                          content: (
                            <IncomeMonthsDetails
                              data={incomeMonths}
                              average={incomeAverage}
                              note={incomeSpread === undefined ? t("analytics.income.stabilityHint") : t("analytics.income.spread", { percent: incomeSpread })}
                              legend={<Legend items={[{ color: "var(--color-text-primary)", label: t("analytics.income.average") }, ...(fixedMonth.income > 0 ? [{ color: "var(--color-income)", label: t("analytics.fixed.income") }] : [])]} />}
                              formatCurrency={formatCurrency}
                            />
                          ),
                        }}
                      >
                        <IncomeMonthsChart data={incomeMonths} average={incomeAverage} fixed={fixedMonth.income} formatCurrency={formatCurrency} />
                      </ChartCard>
                  <ChartCard
                        auto
                        title={t("analytics.income.sourcesTitle")}
                        hint={t("analytics.income.sourcesShort")}
                        value={formatCurrency(incomeTotal)}
                        valueTone="income"
                        empty={incomeSources.length === 0 ? t("analytics.income.noNames") : undefined}
                        details={{ content: <IncomeSourcesDetails rows={incomeSources} total={incomeTotal} noteFor={incomeShare} formatCurrency={formatCurrency} /> }}
                      >
                        <PayeeBars rows={incomeSources.slice(0, 5)} tone="income" noteFor={incomeShare} formatCurrency={formatCurrency} />
                      </ChartCard>
                </div>
              ) : (
                <Alert color="secondary" className="small mb-0">
                  {t("analytics.income.none")}
                </Alert>
              )
            ) : (
              <div className={styles.grid}>
                <IncomesBillsCard transactions={transactions} now={now} formatCurrency={formatCurrency} />
                <TwoWayCard transactions={transactions} categories={categories} from={from} now={now} range={range} nameFor={nameFor} formatCurrency={formatCurrency} />
              </div>
            )}
          </div>
        </>
      )}

      <SliceTransactionsModal
        title={picked ? waterfallLabel(picked) : null}
        transactions={pickedRows}
        total={pickedTotal}
        categoryFor={(tx) => ({ icon: findCategory(categories, tx.categoryId)?.icon ?? "\u{1F9FE}", name: nameFor(tx.categoryId) })}
        formatCurrency={formatCurrency}
        locale={lang}
        onClose={() => setPicked(null)}
      />
    </PageShell>
  );
}
