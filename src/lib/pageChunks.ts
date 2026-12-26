// The ONE list of the pages' code chunks: the router (lazyRoutes.ts) and the idle prefetch (prefetchPages.ts) both load
// through it, so a prefetched page is the router's own chunk. A page added to the router is added here.

export const pageChunks = {
  overview: () => import("../features/overview/pages/OverviewPage"),
  transactions: () => import("../features/transactions/pages/TransactionPage"),
  ledger: () => import("../features/transactions/pages/LedgerPage"),
  names: () => import("../features/names/NamesPage"),
  analytics: () => import("../features/analytics/pages/AnalyticsPage"),
  goals: () => import("../features/goals/GoalsPage"),
  settings: () => import("../features/settings/pages/SettingsPage"),
  investments: () => import("../features/budget/InvestmentsPage"),
  bills: () => import("../features/bills/BillsPage"),
  incomes: () => import("../features/incomes/IncomesPage"),
  calendar: () => import("../features/calendar/CalendarPage"),
  planner: () => import("../features/plannerPage/PlannerPage"),
  budgets: () => import("../features/budgets/BudgetsPage"),
  debts: () => import("../features/debts/DebtsPage"),
  accounts: () => import("../features/accounts/AccountsPage"),
  business: () => import("../features/business/BusinessPage"),
  statement: () => import("../features/statement/StatementPage"),
  legal: () => import("../features/legal/LegalPage"),
  login: () => import("../features/auth/LoginPage"),
  register: () => import("../features/auth/RegisterPage"),
} as const;

export type PageChunk = keyof typeof pageChunks;

/** The signed-in app's pages, in the order the prefetch fetches them: roughly how often they are opened. No sign-in or legal pages. */
export const APP_PAGES: readonly PageChunk[] = [
  "overview",
  "transactions",
  "bills",
  "incomes",
  "planner",
  "budgets",
  "goals",
  "investments",
  "debts",
  "accounts",
  "business",
  "analytics",
  "calendar",
  "ledger",
  "names",
  "settings",
  "statement",
];
