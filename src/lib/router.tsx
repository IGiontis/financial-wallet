import { Suspense } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";
import { MainLayout } from "../features/layout/MainLayout";
import { NotFoundPage } from "../features/errors/NotFoundPage";
import { ErrorBoundary } from "../features/errors/ErrorBoundary";
// Route components and lazy page chunks live in their own modules so this file
// only exports `router` — otherwise React Fast Refresh can't hot-reload it.
import { NamesRedirect, PageLoader, ProtectedRoute, PublicOnlyRoute, SessionGate } from "./routeGuards";
import { AuthSkeleton } from "../features/auth/AuthSkeleton";
import { LegalSkeleton } from "../features/legal/LegalSkeleton";
import { OverviewPage, TransactionsPage, TransactionsCalendarPage, LedgerPage, NamesPage, LegalPage, AnalyticsPage, GoalsPage, SettingsPage, InvestmentsPage, BillsPage, IncomesPage, CalendarPage, PlannerPage, BudgetsPage, StatementPage, DebtsPage, DebtPersonPage, AccountsPage, BusinessPage, NewClosingPage, LoginPage, RegisterPage } from "./lazyRoutes";

export const router = createBrowserRouter([
  // Readable signed in or not: linked from the sign-in pages and the footer.
  {
    path: "/terms",
    errorElement: <ErrorBoundary />,
    element: (
      <Suspense fallback={<LegalSkeleton />}>
        <LegalPage doc="terms" />
      </Suspense>
    ),
  },
  {
    path: "/privacy",
    errorElement: <ErrorBoundary />,
    element: (
      <Suspense fallback={<LegalSkeleton />}>
        <LegalPage doc="privacy" />
      </Suspense>
    ),
  },
  // Every shared piece in every look. Development only: a production build has neither the address nor the page's code.
  ...(import.meta.env.DEV ? [{ path: "/kit", errorElement: <ErrorBoundary />, HydrateFallback: PageLoader, lazy: () => import("../features/kit/KitPage").then((m) => ({ Component: m.KitPage })) }] : []),
  {
    element: <PublicOnlyRoute />,
    errorElement: <ErrorBoundary />,
    children: [
      {
        path: "/login",
        element: (
          <Suspense fallback={<AuthSkeleton />}>
            <LoginPage />
          </Suspense>
        ),
      },
      {
        path: "/register",
        element: (
          <Suspense fallback={<AuthSkeleton register />}>
            <RegisterPage />
          </Suspense>
        ),
      },
    ],
  },
  // Signed out, the session gate goes to /login before any of the app's frame is drawn.
  {
    element: <SessionGate />,
    errorElement: <ErrorBoundary />,
    children: [
      {
        path: "/",
        element: <MainLayout />,
        errorElement: <ErrorBoundary />,
        children: [
          {
            element: <ProtectedRoute />,
            children: [
              {
                index: true,
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <OverviewPage />
                  </Suspense>
                ),
              },
              {
                path: "transactions",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <TransactionsPage />
                  </Suspense>
                ),
              },
              // An old bookmark: lands on the list with the add dialog open (`ADD_PARAM`, AddFab).
              { path: "transactions/new", element: <Navigate to="/transactions?quick=expense" replace /> },
              // An old address: the transactions calendar is under «Ημερολόγιο».
              { path: "transactions/calendar", element: <Navigate to="/calendar/transactions" replace /> },
              {
                path: "transactions/ledger",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <LedgerPage />
                  </Suspense>
                ),
              },
              // «Δικαιούχοι & κατηγορίες» is its own menu entry now; the old
              // address — and its `?tab=` — lands on the right child page.
              { path: "transactions/names", element: <NamesRedirect /> },
              { path: "names", element: <Navigate to="/names/payees" replace /> },
              {
                path: "names/payees",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <NamesPage view="payees" />
                  </Suspense>
                ),
              },
              {
                path: "names/categories",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <NamesPage view="categories" />
                  </Suspense>
                ),
              },
              {
                path: "analytics",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <AnalyticsPage />
                  </Suspense>
                ),
              },
              {
                path: "investments",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <InvestmentsPage />
                  </Suspense>
                ),
              },
              {
                path: "goals",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <GoalsPage />
                  </Suspense>
                ),
              },
              {
                path: "bills",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <BillsPage view="overview" />
                  </Suspense>
                ),
              },
              {
                path: "bills/pay",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <BillsPage view="pay" />
                  </Suspense>
                ),
              },
              {
                path: "bills/manage",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <BillsPage view="manage" />
                  </Suspense>
                ),
              },
              {
                path: "bills/all",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <BillsPage view="all" />
                  </Suspense>
                ),
              },
              {
                path: "incomes",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <IncomesPage view="overview" />
                  </Suspense>
                ),
              },
              {
                path: "incomes/record",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <IncomesPage view="record" />
                  </Suspense>
                ),
              },
              {
                path: "incomes/manage",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <IncomesPage view="manage" />
                  </Suspense>
                ),
              },
              {
                path: "incomes/all",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <IncomesPage view="all" />
                  </Suspense>
                ),
              },
              {
                path: "planner",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <PlannerPage view="amounts" />
                  </Suspense>
                ),
              },
              {
                path: "planner/months",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <PlannerPage view="months" />
                  </Suspense>
                ),
              },
              {
                // The Planner's limits, a month at a time.
                path: "budgets",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <BudgetsPage />
                  </Suspense>
                ),
              },
              {
                // «‹ Πίσω» goes to Settings › Data.
                path: "statement",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <StatementPage />
                  </Suspense>
                ),
              },
              {
                // The statement's tab «Δουλειά», for an account that has the business page on.
                path: "statement/business",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <StatementPage kind="business" />
                  </Suspense>
                ),
              },
              {
                path: "calendar",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <CalendarPage />
                  </Suspense>
                ),
              },
              {
                // The Transactions page in its calendar view, so the same chunk.
                path: "calendar/transactions",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <TransactionsCalendarPage />
                  </Suspense>
                ),
              },
              // The Allocation page became the Planner's limits; an old bookmark lands there.
              { path: "allocation", element: <Navigate to="/planner" replace /> },
              {
                path: "debts",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <DebtsPage />
                  </Suspense>
                ),
              },
              {
                // One person's debts: `:key` is the name's compare key. Not in the menu; the same chunk as «Χρέη».
                path: "debts/person/:key",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <DebtPersonPage />
                  </Suspense>
                ),
              },
              {
                // One bank loan, by its id.
                path: "debts/loan/:id",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <DebtPersonPage />
                  </Suspense>
                ),
              },
              {
                path: "accounts",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <AccountsPage />
                  </Suspense>
                ),
              },
              {
                // Only when switched on in Settings (`useHasAccess("business")`):
                // otherwise the page answers as an address that is not there.
                path: "business",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <BusinessPage />
                  </Suspense>
                ),
              },
              {
                // The businesses themselves, the same chunk as «Δουλειά». Old `/business?tab=businesses` links are sent here by the main page.
                path: "business/manage",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <BusinessPage view="manage" />
                  </Suspense>
                ),
              },
              {
                // «Νέο κλείσιμο»: the closing wizard as a page (the same chunk as «Δουλειά»).
                path: "business/new",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <NewClosingPage />
                  </Suspense>
                ),
              },
              {
                // One address per tab, so a link can open Settings where it is needed; the page turns an unknown tab into Profile. One route
                // with a parameter keeps the page mounted across tabs, so an unsaved profile edit survives the switch.
                path: "settings",
                children: [
                  { index: true, element: <Navigate to="profile" replace /> },
                  {
                    path: ":tab",
                    element: (
                      <Suspense fallback={<PageLoader />}>
                        <SettingsPage />
                      </Suspense>
                    ),
                  },
                ],
              },
            ],
          },
          {
            path: "*",
            element: <NotFoundPage />,
          },
        ],
      },
    ],
  },
]);
