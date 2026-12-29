import { lazy, type ComponentType, type ReactElement } from "react";
import { billViewFrom } from "../features/bills/billViews";
import type { GoalScreen } from "../features/budget/components/GoalsSkeleton";
import { goalTabKept } from "../features/budget/components/useGoalTab";
import { DEFAULT_SETTINGS_TAB, isSettingsTab } from "../features/settings/settingsTabs";
import { SkeletonControl } from "../shared/components/Skeletons";
import { useDensity } from "../shared/hooks/useDensity";
import { openPageTab, readStored } from "../shared/hooks/usePageTab";
import { PAGE_TABS, PAGE_VIEWS } from "../shared/utils/pageTabLists";

// What stands in for each page while its code and the session come: the page's own header words and its own skeleton, the
// same one the page draws while its records come, so the frame stays one from the first moment.

/**
 * A page's skeleton, fetched for the page being opened: a few KB of that page's own code, so the first download carries
 * none. One that does not come leaves the body empty; the page's own failure is the one that is reported.
 */
const fetched = <P extends object>(load: () => Promise<ComponentType<P>>) =>
  lazy<ComponentType<P>>(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: () => null };
    }
  });

const OverviewSkeleton = fetched(() => import("../features/overview/components/OverviewSkeleton").then((m) => m.OverviewSkeleton));
const AnalyticsSkeleton = fetched(() => import("../features/analytics/components/AnalyticsSkeleton").then((m) => m.AnalyticsSkeleton));
const TransactionsSkeleton = fetched(() => import("../features/transactions/components/TransactionSkeletons").then((m) => m.TransactionsSkeleton));
const TransactionsCalendarSkeleton = fetched(() => import("../features/transactions/components/TransactionsCalendarSkeleton").then((m) => m.TransactionsCalendarSkeleton));
const LedgerSkeleton = fetched(() => import("../features/transactions/components/LedgerSkeleton").then((m) => m.LedgerSkeleton));
const PayeesSkeleton = fetched(() => import("../features/names/NamesSkeleton").then((m) => m.PayeesSkeleton));
const CategoriesSkeleton = fetched(() => import("../features/names/NamesSkeleton").then((m) => m.CategoriesSkeleton));
const IncomesSkeleton = fetched(() => import("../features/incomes/components/IncomesSkeleton").then((m) => m.IncomesSkeleton));
const BillsSkeleton = fetched(() => import("../features/bills/BillsSkeleton").then((m) => m.BillsSkeleton));
const BusinessSkeleton = fetched(() => import("../features/business/BusinessSkeleton").then((m) => m.BusinessSkeleton));
const BusinessesSkeleton = fetched(() => import("../features/business/BusinessSkeleton").then((m) => m.BusinessesSkeleton));
const ClosingSkeleton = fetched(() => import("../features/business/BusinessSkeleton").then((m) => m.ClosingSkeleton));
const PlannerSkeleton = fetched(() => import("../features/plannerPage/PlannerSkeleton").then((m) => m.PlannerSkeleton));
const BudgetsSkeleton = fetched(() => import("../features/budgets/BudgetsSkeleton").then((m) => m.BudgetsSkeleton));
const MonthCalendarSkeleton = fetched(() => import("../features/calendar/components/MonthCalendarSkeleton").then((m) => m.MonthCalendarSkeleton));
const TimelineSkeleton = fetched(() => import("../features/calendar/components/TimelineSkeleton").then((m) => m.TimelineSkeleton));
const GoalsSkeleton = fetched(() => import("../features/budget/components/GoalsSkeleton").then((m) => m.GoalsSkeleton));
const AccountsSkeleton = fetched(() => import("../features/accounts/AccountsSkeleton").then((m) => m.AccountsSkeleton));
const DebtsSkeleton = fetched(() => import("../features/debts/DebtsSkeleton").then((m) => m.DebtsSkeleton));
const DebtSkeleton = fetched(() => import("../features/debts/DebtsSkeleton").then((m) => m.DebtSkeleton));
const SettingsSkeleton = fetched(() => import("../features/settings/components/SettingsSkeleton").then((m) => m.SettingsSkeleton));
const StatementPageSkeleton = fetched(() => import("../features/statement/StatementSkeleton").then((m) => m.StatementPageSkeleton));

/** `asked`: the address's `?tab=`. */
type Body = (where: { asked: string | null; pathname: string }) => ReactElement;

interface RouteSkeleton {
  path: string;
  title: string;
  subtitle?: string;
  add?: boolean;
  tabs?: boolean;
  body: Body;
}

const tabOf = <P extends keyof typeof PAGE_TABS>(page: P, asked: string | null) => {
  const { ids, first, key } = PAGE_TABS[page];
  return openPageTab<(typeof PAGE_TABS)[P]["ids"][number]>(asked, ids, first, key);
};

function BillsBody({ page }: { page: "overview" | "pay" | "manage" | "all" }) {
  const [density] = useDensity("bills");
  return <BillsSkeleton page={page} view={billViewFrom(readStored(PAGE_VIEWS.bills))} density={density} />;
}

const INCOME_VIEWS = ["list", "calendar", "timeline"] as const;
function IncomesBody({ page }: { page: "overview" | "record" | "manage" | "all" }) {
  const kept = readStored(PAGE_VIEWS.incomes);
  return <IncomesSkeleton page={page} view={INCOME_VIEWS.find((view) => view === kept)} />;
}

const CalendarBody = () => (
  <>
    <SkeletonControl height={40} className="mb-3" />
    {readStored(PAGE_VIEWS.calendar) === "timeline" ? <TimelineSkeleton side="all" /> : <MonthCalendarSkeleton />}
  </>
);

const goalsBody =
  (screen: GoalScreen): Body =>
  ({ asked }) => <GoalsSkeleton toolbar screen={screen} tab={goalTabKept(screen, asked)} />;

const BILLS = { title: "bills.title", subtitle: "bills.subtitle", add: true, tabs: true };
const INCOMES = { title: "incomes.title", subtitle: "incomes.subtitle", add: true, tabs: true };
const PLANNER = { title: "planner.title", add: true, tabs: true };
const DEBTS = { title: "debts.title", subtitle: "debts.subtitle" };
const STATEMENT = { title: "statement.pageTitle", subtitle: "statement.sectionSubtitle" };

/** Every page behind the sign-in. A new route adds its line here (`routeSkeletons.test`). */
export const ROUTE_SKELETONS: readonly RouteSkeleton[] = [
  { path: "/", title: "overview.title", tabs: true, body: ({ asked }) => <OverviewSkeleton tab={tabOf("overview", asked)} /> },
  { path: "/analytics", title: "analytics.title", subtitle: "analytics.subtitle", tabs: true, body: ({ asked }) => <AnalyticsSkeleton tab={tabOf("analytics", asked)} /> },
  { path: "/transactions", title: "transactions.title", subtitle: "transactions.subtitle", add: true, tabs: true, body: () => <TransactionsSkeleton /> },
  { path: "/transactions/ledger", title: "ledger.title", subtitle: "ledger.subtitle", tabs: true, body: () => <LedgerSkeleton /> },
  { path: "/names/payees", title: "names.pagePayees", subtitle: "names.subtitlePayees", add: true, body: () => <PayeesSkeleton /> },
  { path: "/names/categories", title: "names.pageCategories", subtitle: "names.subtitleCategories", add: true, body: () => <CategoriesSkeleton /> },
  { path: "/incomes", ...INCOMES, body: () => <IncomesBody page="overview" /> },
  { path: "/incomes/record", ...INCOMES, body: () => <IncomesBody page="record" /> },
  { path: "/incomes/manage", ...INCOMES, body: () => <IncomesBody page="manage" /> },
  { path: "/incomes/all", ...INCOMES, body: () => <IncomesBody page="all" /> },
  { path: "/bills", ...BILLS, body: () => <BillsBody page="overview" /> },
  { path: "/bills/pay", ...BILLS, body: () => <BillsBody page="pay" /> },
  { path: "/bills/manage", ...BILLS, body: () => <BillsBody page="manage" /> },
  { path: "/bills/all", ...BILLS, body: () => <BillsBody page="all" /> },
  { path: "/business", title: "business.title", subtitle: "business.subtitle", add: true, tabs: true, body: ({ asked }) => <BusinessSkeleton tab={tabOf("business", asked)} /> },
  { path: "/business/manage", title: "business.tabBusinesses", subtitle: "business.manageSubtitle", add: true, body: () => <BusinessesSkeleton /> },
  { path: "/business/new", title: "nav.newClosing", subtitle: "business.newClosingSubtitle", body: () => <ClosingSkeleton /> },
  { path: "/planner", ...PLANNER, body: () => <PlannerSkeleton page="amounts" /> },
  { path: "/planner/months", ...PLANNER, body: () => <PlannerSkeleton page="months" /> },
  { path: "/budgets", title: "budgets.title", subtitle: "budgets.subtitle", add: true, body: () => <BudgetsSkeleton monthNav /> },
  { path: "/calendar", title: "nav.calendarPlanned", subtitle: "calendar.scope", tabs: true, body: () => <CalendarBody /> },
  { path: "/calendar/transactions", title: "nav.transactionsCalendar", subtitle: "transactions.calendarSubtitle", tabs: true, body: () => <TransactionsCalendarSkeleton /> },
  { path: "/goals", title: "goals.title", subtitle: "goals.subtitle", add: true, tabs: true, body: goalsBody("goals") },
  { path: "/investments", title: "investments.title", subtitle: "investments.subtitle", add: true, tabs: true, body: goalsBody("investments") },
  { path: "/accounts", title: "accounts.title", subtitle: "accounts.subtitle", add: true, body: () => <AccountsSkeleton /> },
  { path: "/debts", ...DEBTS, add: true, tabs: true, body: ({ asked }) => <DebtsSkeleton tab={tabOf("debts", asked)} /> },
  { path: "/debts/person", ...DEBTS, add: true, tabs: true, body: () => <DebtSkeleton /> },
  { path: "/debts/loan", ...DEBTS, add: true, body: () => <DebtSkeleton loan /> },
  {
    path: "/settings",
    title: "settings.title",
    subtitle: "settings.subtitle",
    tabs: true,
    body: ({ pathname }) => {
      const tab = pathname.split("/")[2];
      return <SettingsSkeleton tab={isSettingsTab(tab) ? tab : DEFAULT_SETTINGS_TAB} />;
    },
  },
  { path: "/statement", ...STATEMENT, body: () => <StatementPageSkeleton kind="personal" /> },
  { path: "/statement/business", ...STATEMENT, tabs: true, body: () => <StatementPageSkeleton kind="business" /> },
];

/** The page an address belongs to: the longest path that fits wins. */
export const routeSkeleton = (pathname: string) =>
  ROUTE_SKELETONS.filter(({ path }) => (path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`))).sort((a, b) => b.path.length - a.path.length)[0];
