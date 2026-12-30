# Project map — where things are

MyFiWallet: a personal-finance PWA (React 19 + TypeScript + Vite, Firebase Auth + Firestore,
Greek/English, public demo). This file tells you which file to open; it does not explain
how things work — see `docs/ARCHITECTURE.md`.

- **Keep it updated in the same change** that adds, moves or removes a page, route or
  feature folder. `src/test/docsMap.test.ts` fails when a router path is missing here.
- **The code is the truth.** If this file and the code disagree, the code wins — fix this file.
- Rules: `CLAUDE.md`, `.claude/rules/ui.md`, `.claude/rules/firestore.md`,
  `.claude/rules/money-tests.md`. Why things are the way they are: `docs/DECISIONS.md`.
  What is still to do, in order: `docs/ROADMAP.md`. Finished work and replaced decisions:
  `docs/archive/` (one file per year — searched, never read whole).
- Tool settings: `.claude/settings.json` (shared; refuses `git commit`/`git push` and reading
  or editing `.env`). Personal ones go in `.claude/settings.local.json` (git-ignored).
- Shared UI pieces: `docs/COMPONENTS.md`. Collections and fields: `docs/DATABASE.md`.
  Read/save/delete paths and linked money: `docs/DATA_FLOW.md`.

## `src/` at a glance

- `index.html` + `vite.start.ts` — the first screen, before the app's code (ARCHITECTURE, «Boot»).
- `src/main.tsx`, `src/App.tsx` — boot and the app shell's providers (see ARCHITECTURE).
- `src/index.css` — Bootstrap cascade layer, global rules; imports `src/styles/*` and `src/shared/motion/motion.css`.
- `src/context/` — `AuthContext.tsx`, `ThemeContext.tsx` (+ their `*ContextValue.ts`).
- `src/demo/` — the public demo: in-memory Firestore, fixtures, demo chrome, guided tour.
- `src/features/` — one folder per page/area (below).
- `src/firebase/` — the ONLY place that talks to Firebase (config, auth, Firestore calls). `firestore.ts` is the door the app imports from; the code sits by subject in
  `data/`: `writes` (what every write uses), `users`, `transactions` (transfers too), `categories`, `goals`, `contributions`, `bills`, `debtCash`, `debts`, `reset`, `accountWipe`.
- `src/i18n/` — i18next setup and `locales/el.json`, `locales/en.json`.
- `src/lib/` — router, lazy chunks, guards, query client, sync/cache helpers, PWA update.
- `src/shared/` — reusable `components/`, `hooks/`, `utils/`, `feedback/`, `motion/`, `types/`, `css/`.
  Every routed page's top is `shared/components/PageHeader.tsx` inside
  `PageShell`; `pageHeader.convention.test.ts` fails when a page of `APP_PAGES` draws its own.
- `src/styles/` — `tokens.css` (colours), `shape.css` (sizes, `--fs-*`), `theme.css`, style tests.
- `src/test/` — Vitest setup (`setup.ts`) and test helpers; `docsMap.test.ts`, `decisionKeys.test.ts` (one entry per decision key), `unused.test.ts` (nothing stays that nothing uses), `testedParts.test.ts` (a new part without a test fails; `untested.json` lists the old ones), `fileSize.test.ts` (700 lines a file; the longer ones listed, may only shrink).
- `src/assets/` — Vite template leftovers, not imported anywhere.

## Routes

Defined in `src/lib/router.tsx`. Lazy components: `src/lib/lazyRoutes.ts`; chunk functions
(shared with the idle prefetch): `src/lib/pageChunks.ts`. Sidebar: `navGroups` in
`src/features/layout/Sidebar.tsx` — groups Standing («Where you stand»), Daily, Plan,
Holdings («What you own & owe»). An entry with `children` is a parent: it opens its child
routes instead of being a link itself (Names, Business). Transactions, Incomes, Bills, Planner and
Calendar are ONE entry each; their pages are the header's tabs (`features/layout/SectionTabs.tsx`). Guards and route redirects: `src/lib/routeGuards.tsx` (`NamesRedirect`). What each path shows until its page comes: `src/lib/routeSkeletons.tsx`,
from the `…Skeleton.tsx` beside each page.

| Path | Page component (file) | Chunk | Sidebar (group › parent) | Query / params |
|---|---|---|---|---|
| `/terms` | `LegalPage doc="terms"` (`features/legal/LegalPage.tsx`) | `legal` | — (footer, sign-in pages) | — |
| `/privacy` | `LegalPage doc="privacy"` | `legal` | — (footer, sign-in pages) | — |
| `/kit` | `KitPage` (`features/kit/KitPage.tsx`) | own, development only | — (typed by hand) | `?tab`, `?colour=blue\|gold`, `?theme=light\|dark`, `?width=phone\|desktop\|all`, `?frame=1` (the pieces alone, inside a frame) |
| `/login` | `LoginPage` (`features/auth/LoginPage.tsx`) | `login` | — (`PublicOnlyRoute`) | — |
| `/register` | `RegisterPage` (`features/auth/RegisterPage.tsx`) | `register` | — (`PublicOnlyRoute`) | — |
| `/` | `OverviewPage` (`features/overview/pages/OverviewPage.tsx`) | `overview` | Standing › Overview | `?quick=expense` (app-icon shortcut, read by `AddFab`), `?tour=1` (`TourGate`); `?tab=all` (default) \| `today` \| `month` \| `flow` \| `position` (`usePageTab`; the last one also remembered on the device, localStorage `overview-tab`) |
| `/transactions` | `TransactionsPage` (`features/transactions/pages/TransactionPage.tsx`) | `transactions` | Daily › Transactions (header tab «All») | `?category=<id>`; old `?tab=calendar` redirects to `/calendar/transactions` |
| `/transactions/new` | — redirect to `/transactions?quick=expense` (the list with the new-transaction dialog open, `ADD_PARAM` in `AddFab`) | `transactions` | — (old bookmarks) | — |
| `/transactions/calendar` | `<Navigate to="/calendar/transactions">` (old address) | — | — | — |
| `/transactions/ledger` | `LedgerPage` (`features/transactions/pages/LedgerPage.tsx`) | `ledger` | Daily › Transactions (header tab «Ledger») | — |
| `/transactions/names` | `NamesRedirect` (`lib/routeGuards.tsx`) — old address; `?tab=categories` → `/names/categories`, anything else → `/names/payees`, other query kept | — | — | — |
| `/names` | `<Navigate to="/names/payees">` | — | — | — |
| `/names/payees` | `NamesPage view="payees"` (`features/names/NamesPage.tsx`) | `names` | Day to day › Payees (an entry of its own) | — |
| `/names/categories` | `NamesPage view="categories"` (same file) | `names` | Day to day › Categories (an entry of its own) | — |
| `/analytics` | `AnalyticsPage` (`features/analytics/pages/AnalyticsPage.tsx`) | `analytics` | Standing › Analytics | `?tab=summary` \| `expenses` \| `income` \| `flow` |
| `/investments` | default export of `features/budget/InvestmentsPage.tsx` | `investments` | Holdings › Investments | `?tab=overview` \| `cards` \| `list` (`usePageTab`) |
| `/goals` | default export of `features/goals/GoalsPage.tsx` | `goals` | Plan › Goals | `?tab=overview` \| `cards` \| `list` (`usePageTab`) |
| `/bills` | `BillsPage view="overview"` (`features/bills/BillsPage.tsx`) | `bills` | Daily › Bills (header tab «Overview») | — |
| `/bills/pay` | `BillsPage view="pay"` | `bills` | Daily › Bills (header tab «Pay (badge)») | — |
| `/bills/manage` | `BillsPage view="manage"` | `bills` | Daily › Bills (header tab «Manage») | — |
| `/bills/all` | `BillsPage view="all"` | `bills` | Daily › Bills (header tab «All») | — |
| `/incomes` | `IncomesPage view="overview"` (`features/incomes/IncomesPage.tsx`) | `incomes` | Daily › Incomes (header tab «Overview») | — |
| `/incomes/record` | `IncomesPage view="record"` | `incomes` | Daily › Incomes (header tab «Record (badge)») | — |
| `/incomes/manage` | `IncomesPage view="manage"` | `incomes` | Daily › Incomes (header tab «Manage») | — |
| `/incomes/all` | `IncomesPage view="all"` | `incomes` | Daily › Incomes (header tab «All») | — |
| `/planner` | `PlannerPage view="amounts"` (`features/plannerPage/PlannerPage.tsx`) | `planner` | Plan › Planner (header tab «In / Out») | in-page `ViewSwitch` (state only) |
| `/planner/months` | `PlannerPage view="months"` | `planner` | Plan › Planner (header tab «Months») | same |
| `/budgets` | `BudgetsPage` (`features/budgets/BudgetsPage.tsx`) | `budgets` | Plan › Budgets | — (one month, `MonthNav`) |
| `/calendar` | default export of `features/calendar/CalendarPage.tsx` | `calendar` | Plan › Calendar (header tab «Calendar») | — |
| `/calendar/transactions` | `TransactionsPage view="calendar"` (`features/transactions/pages/TransactionPage.tsx`) — «Ημερολόγιο συναλλαγών» | `transactions` | Plan › Calendar (header tab «Transactions calendar») | — |
| `/allocation` | `<Navigate to="/planner">` (old page, merged into Planner) | — | — | — |
| `/debts` | default export of `features/debts/DebtsPage.tsx` | `debts` | Holdings › Debts | `?tab=overview` \| `plan` \| `archive` (`usePageTab`); route state `{ person }` (old links) → `/debts/person/:key` |
| `/debts/person/:key` | `DebtPersonPage` (`features/debts/DebtPersonPage.tsx`, re-exported by `DebtsPage.tsx`) — one person's debts | `debts` | — (from the list's rows) | `:key` = `personKey(name)` — an opaque 10-character hash, never the name (no personal data in addresses); unknown key → «not found» + way back; `?tab=open` \| `settled` (`usePageTab`) |
| `/debts/loan/:id` | `DebtPersonPage` (same file) — one debt, a bank loan or one of several with a person | `debts` | — (from the list's rows) | `:id` = the debt's id; no tabs |
| `/accounts` | default export of `features/accounts/AccountsPage.tsx` | `accounts` | Holdings › Accounts | — |
| `/business` | default export of `features/business/BusinessPage.tsx` (`view="main"`) | `business` | Daily › Business › Summary (only if `useHasAccess("business")`) | `?tab=overview` \| `days` \| `calendar` (`usePageTab`); `?business=<id>` (absent = all); old `?tab=businesses` redirects to `/business/manage` |
| `/business/manage` | `BusinessPage view="manage"` (same file) — «Οι δουλειές μου» | `business` | Daily › Business › My businesses | — |
| `/business/new` | `NewClosingPage` (`features/business/NewClosingPage.tsx`, re-exported by `BusinessPage.tsx`) — «Νέο κλείσιμο» | `business` | Daily › Business › New closing | — |
| `/statement` | `StatementPage` (`features/statement/StatementPage.tsx`) — «Κατάσταση λογαριασμού» | `statement` | — (Settings › Data › «Άνοιγμα κατάστασης»; «‹ Πίσω» back there) | `?from=YYYY-MM&to=YYYY-MM` (one year, months only; absent = this year whole) |
| `/statement/business` | `StatementPage kind="business"` — its «Δουλειά» tab, the closings' statement; only with «Δουλειά» on, else to `/statement` | `statement` | — (the tab «Δουλειά» of `/statement`) | `?from&to` as above, `?business=<id>` (one business; absent = all) |
| `/settings` | `<Navigate to="profile">` | — | `settingsItem` (own item below the groups) + Topbar menu | — |
| `/settings/:tab` | `SettingsPage` (`features/settings/pages/SettingsPage.tsx`) | `settings` | same | `:tab` = `profile` \| `preferences` \| `data` \| `account` (`features/settings/settingsTabs.ts`); unknown → profile |
| `*` | `NotFoundPage` (`features/errors/NotFoundPage.tsx`) | eager | — | `ErrorBoundary` is the `errorElement` of `/` and of every top-level route (sign-in, legal, the session gate) |

Guard nesting: `/terms`, `/privacy` (and `/kit`, which only a development server has) open to all → `PublicOnlyRoute` (`/login`, `/register`)
→ `SessionGate` → `MainLayout` → `ProtectedRoute` (every app page). `/business`,
`/business/manage` and `/business/new` render `NotFoundPage` themselves when the feature is off.

## Feature folders (`src/features/*`)

Firebase files are in `src/firebase/`. "User doc" = fields on `users/{uid}` read through
`useWorkspaceSetting` (`src/shared/hooks/useWorkspaceSetting.ts`). Collections in detail:
`docs/DATABASE.md`.

### `accounts` — «Τράπεζες & μετρητά», bank/cash check-ins
- Page `AccountsPage.tsx`; pieces `BankCard`, `CushionCard`, `ReviewCard`, `CheckInModal`, `AccountModal`, `DeleteAccountModal` (asks where the goals' money is), `GapRecordSheet`, `AccountPicker` (used by forms elsewhere); `useFreshBalances` (asks for the newest figures as a form opens).
- Hooks `useMoneyAccounts.ts` (accounts + check-ins on the user doc), `countedReadings.ts` (readings corrected with a record they had counted), `useGapRecords.ts` (writes the "unlogged gap" as transactions, and one payment over many debts, via `saveGapRecords`).
- Firebase `firestore.ts`; data: user doc, `transactions`.
- Logic `accountsUtils.ts`, `cushion.ts`, `gapRecords.ts`; tests `accountsUtils.test.ts`, `gapRecords.test.ts`, `adjustCheckIns.test.ts`, `deletedCard.test.ts` / `deletedCard.forms.test.tsx`.

### `analytics` — «Αναλύσεις», where the money goes
- Page `pages/AnalyticsPage.tsx`; its four tabs are laid out there, the cards are in `components/` (Recharts).
- Hook `useFixedMonth.ts`; read-only — reuses transactions, bills, incomes, goals queries.
- Logic `analyticsUtils.ts`, `dashboardUtils.ts`, `netWorthUtils.ts`, `categoryTrend.ts`, `twoWay.ts`, `incomesVsBills.ts`; tests next to each.

### `auth` — sign-in and sign-up
- Pages `LoginPage.tsx` / `RegisterPage.tsx` with `LoginForm`, `RegisterForm`, `PasswordResetStep`, `AuthLanguagePicker`, `AuthSkeleton`, `WelcomeSplash`.
- Logic `authActions.ts`, `googleProfile.ts` + `pendingSignUp.ts` (create `users/{uid}` via `createUser`), `passwordReset.ts`, `inAppBrowser.ts`.
- Firebase `auth.ts`, `firestore.ts`; tests `RegisterPage.test.tsx`, `pendingSignUp.test.ts`, `passwordReset.test.ts`.

### `bills` — «Λογαριασμοί», recurring payments ticked off when paid
- Page `BillsPage.tsx` (four routes = four views, the header's tabs via `SectionTabs`); «Σύνοψη» = `BillSummary`, every other figure card only on «Όλα»; its parts in `components/` (`PeriodCards`, `QuickStats`, `CashRunway`, `YearlyProjection`, `BillSections` → `BillStrip` → `BillFacts`, the dialogs `UndoPaymentDialog`, `DeleteBillDialog`, `OverdueBillsSheet`); the lists
  («Πληρωμές», «Όλα») switch between three views (`billViews.ts`, kept per device as `bills-view-2`, the old
  `bills-view` read once): «Λίστα» = a card per bill with its dates (`BillStrip`, `billStrip.ts`, density `useDensity("bills")`;
  «Κανονικό» adds a foot of two date blocks, `BillFootDay` — «Προηγούμενος» · «Επόμενος») ·
  «Ο μήνας» (`BillMonthTimeline`) · «Η χρονιά» (`BillYearAhead` + `BillYearCost`); `BillDetailModal` = the bill
  to read, «Ενέργειες» (a second view: undo, «τα έχω πληρώσει», edit, pause, delete; `BillPayments`, a third: pay a month, correct a payment) and «Πληρωμή» in the foot; `AddBillModal` (wizard: its values `billForm.ts`, what it accepts `billSchema.ts`, its long steps `BillWhenStep`, `BillExtrasStep`, its check `BillCheck`), `MarkPaidModal` (one period or many at once, boxes `PeriodPicks`), `SettleOverdueModal`, `BillManage`, `BillMonthTimeline`, `BillYearAhead`, `BillYearGrid`, `BillAlertPopup` (mounted in `MainLayout`).
- Hooks `useBills.ts` (+ `billCache.ts` keys/patches), `useBillAlerts.ts`; `useBillsNeedingAttention` feeds the sidebar badge.
- Firebase `firestore.ts`; collections `bills`, `billPayments`, `transactions`.
- Logic `billsUtils.ts` (the door; the code by question in `logic/`: `periods`, `instalments`, `pauses`, `payments`, `status`, `overdue`, `urgency`, `runway`, `forecast`, `cadence`, `coverage`, `clearable`), `billSections.ts` (which section a bill falls in), `billDeadline.ts` (the date a row shows), `payPeriods.ts` (what one payment can settle, and the one asked for next), `billPaid.ts` (the payment and its expense), `billPeriodText.ts` (periods in words), `monthTimeline.ts`, `yearCost.ts`, `billAlerts.ts`; tests `billsUtils.test.ts`, `useBills.test.tsx`, `billPause.test.ts`, `billInstalments.test.ts`, `prepay.test.ts`, `payAhead.test.tsx`, `billsBadge.test.tsx` (the menu's «Πληρωμές» badge), `billStrip.test.ts`, `billViews.test.ts`, `billParts.test.tsx`, `BillsPage.*.test.tsx`.

### `budget` — goals AND investments logic (despite the name)
- Page `InvestmentsPage.tsx`; shared screen `components/GoalsWorkbench.tsx` (tabs: shared `PageTabs`), `GoalsOverview`, `GoalCard`/`InvestmentsShared`, `GoalStacks` (the list, grouped by `goalGrouping.ts`), `GoalWizard`, `GoalHistory` (its moves; a deposit opens and is deleted there), `GoalDeleteModal`, `GoalEndModal` (what became of its money; its check `GoalEndCheck`), `GoalElsewhere` + `GoalMove` (it goes to a debt, bill, goal or investment), `GoalExpenseModal` (one payment out of it), `GoalFilled` (opens it, in `MainLayout`).
- What a goal is for: `goalCategory.ts` (the category, where its spending is filed, the usual ones), `components/GoalWhyStep` (the question), `GoalWhyModal` (it alone, for an older goal), `useGoalWhy.ts` (the answer in words).
- Forms `AddNewGoalModal.tsx`, `EditGoalModal.tsx` (their check: `components/GoalCheck`), `ContributionWizard.tsx` (with its save: `GoalMoneyWizard.tsx`; from «Νέα συναλλαγή»: `GoalMoneyPick.tsx`, who can take money: `goalMoneyChoices.ts`); parts `goalParts.ts`, `components/GoalPartsEditor.tsx`, `GoalPartsSheet` + `GoalPartsPay` (reading them, paying them), `GoalPartPaidModal` (a ✓ pressed again).
- Money a goal spent `goalSpending.ts` (the withdrawal and its expense), `goalHolding.ts` (who holds what), `goalEnd.ts` (spending from a goal, ending it), `goalExpenseEdit.ts` (an expense it paid, corrected), `goalElsewhere.ts` (its money going to a debt, bill, goal or investment), `goalRefund.ts` (what it had paid, given back), `goalPlacing.ts` (its money when the card that kept it is deleted), `investmentKeys.ts` (the query keys).
- Hooks `useInvestments.ts`, `useCoveredLink.ts`, `useCoveredFunding.ts` (goal paid by a friend → debt).
- Firebase `firestore.ts`; collections `investmentGoals`, `investmentContributions`, `transactions`, `debts`.
- Tests `investmentsUtils.test.ts`, `goalPlace.test.ts`, `goalParts.test.ts`, `goalHolding.test.ts`, `goalEnd.test.ts`, `goalElsewhere.test.ts`, `goalRefund.test.ts`, `goalPlacing.test.ts`, `goalSpending.test.ts`, `coveredLink.test.ts`, `GoalWizards.test.tsx`, `components/GoalsWorkbench.test.tsx`.

### `goals` — «Στόχοι» page only
- `GoalsPage.tsx` is the only file; everything else imports from `../budget/`.

### `business` — «Δουλειά», several businesses, a day's closing each
- Page `BusinessPage.tsx` — two routes = two views: `main` (`/business`, tabs via `usePageTab`, business picker `?business=` via `GoalPickMenu`, «+» = new closing) and `manage` (`/business/manage`, «Οι δουλειές μου», «+» = new business); `BusinessDialogs` (a business's wizard and delete, shared by both). `NewClosingPage` (`/business/new`, «Νέο κλείσιμο»: `ClosingWizard asPage` with the saved panel; no business yet → `FirstBusinessInvite`, whose «Νέα δουλειά» opens `BusinessWizard` on the page; once saved, the closing wizard shows). `ClosingWizard` (closing; a dialog, or `asPage`), `BusinessWizard` (a business and its lines; the first income line has no ✕), `BusinessesTab` (the «Οι δουλειές μου» cards, `DeleteBusinessModal`, `FirstBusinessInvite`), `BusinessCalendar`, `BusinessEntryView` (+ `BusinessDeleteModal`), `BusinessListSheet` (the overview's «Μέρες» tile and each «Πού πήγαν τα έξοδα» line opened into their closings, read-only, each row → `BusinessEntryView`). Month header: the shared `MonthNav`.
- Hook `useBusiness.ts` (`useBusinesses`, closings, save/delete, `useDeleteBusiness`); `useBusinessFilter.ts` (`?business=<id>`, shared with the business statement); switched on per account (`useHasAccess`, keys in `businessKeys.ts`).
- Firebase `business.ts`; collection `businessEntries` + linked `transactions` (virtual category `BUSINESS_CATEGORY_ID`); businesses on the user doc (`businesses`).
- Logic `businessSummary.ts` (figures, `personalRecord`, `expenseLineClosings`, `lossDays`, `closingDays`), `businessEdit.ts` (a business as the form leaves it, `linesReady`, `INCOME_LINES_MIN`), `businessFormat.ts` (names, signs); tests `businessSummary.test.ts`, `businessEdit.test.ts`, `BusinessWizard.test.tsx`, `NewClosingPage.test.tsx`, `businessRecord.test.ts`, `src/firebase/business.test.ts`, `src/firebase/syncBusiness.test.ts`.

### `calendar` — «Ημερολόγιο», the month day by day
- Page `CalendarPage.tsx`; `components/MonthCalendar`, `MoneyTimeline`, `CalendarTimeline`.
- Hook `useCalendarSources.ts`; read-only (bills, debts, incomes, goals, planner one-offs).
- Logic `calendarDays.ts`, `dayTone.ts`; tests `calendarDays.test.ts`, `CalendarPage.test.tsx`.

### `categories` — category manager and pickers
- No route of its own: `CategoryManager.tsx` is the whole of `/names/categories` (drawn by `NamesPage`); `CategoryPicker`, `CategoryMultiPicker` (a limit's categories), `CategoryModal`, `NewCategoryButton` used by forms. `CategoryDeleteModal` asks where its records go (`names/CategoryTarget.tsx`, shared with the merge). `frequentCategories.ts` — the picker's «Συχνές».
- Hooks live in `transactions/hooks/useTransactions.ts` (`useCategories` …); collection `categories`.
- `useCategoryPresets.ts` — what the user changed on the ready ones, and the way to change it.
- Tests `CategoryManager.test.tsx`, `CategoryManager.ready.test.tsx`, `CategoryDeleteModal.test.tsx`, `categoryUsage.test.ts`, `frequentCategories.test.ts`, `CategoryPicker.frequent.test.tsx`.

### `debts` — «Χρέη & δάνεια», people and bank loans
- Page `DebtsPage.tsx` (`/debts`): tabs «Επισκόπηση» (balance bar + the two sides by person or by month, `debtSides.ts`, `debtsBy.ts`), «Σχέδιο αποπληρωμής» (`DebtOrder`), «Αρχείο N» (closed debts, `archivedDebts`). Rows link to the person's / loan's page.
- Page `DebtPersonPage.tsx` (`/debts/person/:key`, `/debts/loan/:id`): «Ενεργά · Εξοφλημένα» for a person. One debt in sight is
  `DebtInside.tsx` (hero, buttons, a loan's three tiles, the receipt folded, payments, «Αν δίνεις παραπάνω;»); several are a
  hero with their total and a `DebtCard.tsx` each, opening its own page. `DebtPayments.tsx` (the list), `DebtPaymentModal.tsx`
  (one repayment: what it was, delete, `DebtPaymentForm.tsx` to correct it), `DebtWhatIf.tsx` (`PayMore`, `RateWatch`).
- Dialogs, one at a time: `DebtActionsSheet` («Ενέργειες»: edit / forgive / take back / delete as steps), `AddDebtModal` (wizard; `embedded` inside the sheet; the loan's terms `useLoanTerms.ts` + `LoanTermsStep`, «Πήγε σε στόχο;» `DebtGoalQuestion`), `RepaymentWizard`, `PayManyWizard` (one payment over many debts, from the person's page), `ForgiveDebtModal` (`embedded`), `MoneyMovedPicker` (the yes/no tile pattern), `RateExplainer` (opens in place).
- Hook `useDebts.ts` (incl. `useHealDebtCash`).
- Firebase `firestore.ts`; collections `debts`, `debtPayments`, `transactions`, `investmentContributions` (covered goals).
- Logic `debtsUtils.ts`, `debtSides.ts` (sides, archive, page paths), `debtCash.ts`, `payMany.ts` (which debts, how the amount is shared, the records), `rateExample.ts`; tests `payMany.test.ts`, `PayManyWizard.test.tsx`, `debtsUtils.test.ts`, `debtSides.test.ts`, `debtCash.test.ts`, `AddDebtModal.*.test.tsx`, `DebtsPage.*.test.tsx`, `DebtPersonPage.test.tsx`.

### `errors`
- `ErrorBoundary.tsx` (route `errorElement`), `NotFoundPage.tsx` (`*`, and `/business` when off).

### `incomes` — «Έσοδα», expected incomes and their arrival
- Page `IncomesPage.tsx` (four routes = four views, the header's tabs via `SectionTabs`); «Σύνοψη» = `components/IncomeSummary`, the other figure cards only on «Όλα»; `components/IncomeFormModal` (its check `IncomeCheck`), `IncomeManage`, `IncomeMonthsAhead`, `ArrivedSheet`, `ConfirmSheet`.
- Hooks `useIncomes.ts` (`useIncomesNeedingAttention` feeds the sidebar badge), `useSalaryIncome.ts`, `useIncomesMigration.ts`.
- Data: income list on the user doc; an arrival is a `transactions` record.
- Logic `incomesUtils.ts` (the door; the code in `logic/`: `shape`, `occurrences`, `amounts`, `arrived`, `month`, `year`, `categories`, `suggestSalary`), `incomeMigration.ts`, `detectSalary.ts`; tests `incomesUtils.test.ts`, `IncomesPage.test.tsx`, `incomeMigration.test.ts`.

### `kit` — every shared piece on one page, for whoever builds (development only)
- `KitPage.tsx` at `/kit`: a tab per kind (`BasicsTab` colours, type, corners, elevation · `ButtonsTab` · `FieldsTab` · `ChoicesTab` · `CardsTab` · `ListsTab` · `WindowsTab` with `KitWindow`, `ExpenseForm`, `EditForm`, `RecordView` · `WaitingTab`), the real pieces with invented figures; no Firestore of its own.
- `kitLook.ts` — the look worn while the page is open (the reader's saved one is never written); `KitFrames.tsx` — the page in frames 375 and 1366 wide, one look or all eight; `leftOut.ts` — the shared pieces it does not draw, and why.
- Not in a production build: `import.meta.env.DEV` in `src/lib/router.tsx`. Tests `KitPage.test.tsx`, `kitLook.test.ts`, `kitShowsAll.test.ts` (a shared piece neither drawn nor in `leftOut.ts` fails).

### `layout` — the frame around every signed-in page
- `SectionTabs.tsx` — a section's pages as the page header's link tabs (Transactions, Incomes, Bills, Planner, Calendar).
- `MainLayout.tsx` (mounts `Sidebar`, `Topbar`, `AppFooter`, `AddFab`, `BillAlertPopup`, `GoalFilled`, `TourGate`, `NavPendingBar`, `PageAddProvider`; starts the idle prefetch).
- `Sidebar.tsx` (nav groups), `Topbar.tsx` (theme toggle, `LanguageToggle`, demo badge), `usePendingNav.ts`, `useProfile.ts`, `pageEnter.ts`, `useShellGroup.ts` (the shell in the page's menu-group colour, spreading from the tap).
- Tests `MainLayout.test.tsx`, `AddFab.test.tsx`, `NavPendingBar.test.tsx`.

### `legal` — terms, privacy, cookies
- Page `LegalPage.tsx` (text in `legalContent.ts`); `CookieBanner` (analytics consent), `LegalLinks`, `AgeTermsConsent`, `RecaptchaNotice`.

### `names` — «Δικαιούχοι», «Κατηγορίες»
- Page `NamesPage.tsx` — two menu entries, a route each: `PageHeader` with the page's own «+» (what
  `usePageAdd` registered, via `useCurrentPageAdd`) + `view="payees"`
  → `PayeesTab.tsx` / `view="categories"` → `categories/CategoryManager.tsx`. No tabs on the page.
  Layouts: payees = compact cards in a grid (2/3/4 per row) with filter chips «Όλοι · Στις
  προτάσεις · Διπλοί»; categories = three columns by type «Έξοδα · Έσοδα · Και τα δύο» (`CategoryColumn`, each
  paged), chips instead of columns on phones. Styles `names/css/Names.module.css`.
- Hook `useNameActions.ts` (rename payee everywhere, merge categories); Firebase `names.ts`; collections `transactions`, `bills`, `categories`, user doc.
- Tests `NamesPage.test.tsx`, `categoryMerge.test.ts`.

### `overview` — «Επισκόπηση», the home page
- Page `pages/OverviewPage.tsx`; `components/OverviewHero`, `OverviewTabs`, `MoneyBreakdown`, `PaydayCard`, `CashFlowChart`, `BankStrip`.
- «Σύνοψη» from 1200px: two columns, the other cards in `PaydayCard`'s `around` ([overview:wide]); below it the hero and `TileGrid`.
- Hook `usePaydayOutlook.ts`; read-only. The page waits for the records and the banks' reading; each tile counted from another list (bills, goals, debts) shows a bar until that list has come (`OverviewTile.pending`); so does «Σήμερα» before «all clear» (`AttentionList pending`).
- Logic `overviewUtils.ts`, `overviewTabs.ts`; tests `overviewUtils.test.ts`, `overviewTabs.test.ts`, `overviewTabs.position.test.ts` («Περιουσία» lines vs the Banks page), `pages/OverviewPage.test.tsx`.

### `budgets` — «Προϋπολογισμοί»
- Page `BudgetsPage.tsx` (design Α: `MonthNav`, the month's total, one card per limit; a card opens the Planner's
  `LineSpendSheet`, «+» and edit open the Planner's `EntryEditor`; under the month, grey, the limits that do not run
  in it — «έρχεται» / «τελείωσε», when they run, ⋮ Επεξεργασία / Διαγραφή via `ConfirmSheet`); logic `budgetMonth.ts`
  (`elsewhere`, + test). No store of its
  own: the Planner's limit lines (`planner-lines`, written through `lineFromDraft`), what each spent from `lineMonthSpend`.

### `plannerPage` — «Θα τα βγάλω;», the planner (Allocation merged in)
- Page `PlannerPage.tsx` (two routes = two views, the header's tabs via `SectionTabs`): the top is `components/PlannerTiles`, on a phone the small `PlannerGlance` that opens it (`PlannerPeriod`, `QuestionsLine` in both); `PlanLedger` on «In / Out», `PlannerTimeline` (a box a month) on «Months»; `PlanMonthRows`, `SoFar` (what the month under way already brought and took), `EntryEditor`, `MonthFlowSheet`, `HorizonPicker`; `BalanceLine.tsx` at the root.
- Inputs `plannerInputs.ts` (`PLANNER_KEYS`, on the user doc; `lineFromDraft` — the one way a line is written, also by Budgets); no hook file — reads other features' hooks.
- Logic `lineWhen.ts` (`lineWhenLabel`: when a line runs, in words — the Planner's rows and Budgets), `rowDetails.ts` (what a row's sheet says), `plannerUtils.ts` (the door; the code in `logic/`: `horizon`, `goalNeeds`, `lines`, `oneOffs`, `planTypes`, `buildPlan`, `readPlan`), `plannerActuals.ts`, `payCycles.ts`, `limits.ts` (`isLimit`: a line with categories), `lineSpending.ts`, `planDays.ts`, `allocationMigration.ts`; tests next to each, `planReconciliation.test.ts`.

### `settings` — «Ρυθμίσεις»
- Page `pages/SettingsPage.tsx` (tabs `settingsTabs.ts`, drawn by the shared `PageTabs`); it holds the forms (`useProfileForms.ts`, `useSignInForms.ts`), so what is typed stays while another tab is open. Tabs `components/ProfileCard`, `PreferencesTab`, `DataTab`, `SignInCards`, `DeleteAccountDialog`; typed answers `SettingsField`; errors' words `accountErrors.ts`; `components/NavStylePicker` (colourway), `MotionEffectsSetting`, `BusinessSetting`, `BillAlertSetting`, `ResetDataSection`, `StatementSection`, `DownloadSection` + `DownloadFirst`
  (the data as one Excel: `download/useDownload.ts` → `accountData.ts`, everything read · `accountSheets.ts` + `transactionsSheet.ts`, a sheet for each thing · `xlsx.ts`, the file, with no package).
- Firebase `firestore.ts` (`updateUser`, `resetUserData`), `auth.ts`, `accountDeletion.ts`.
- Tests `pages/SettingsPage.test.tsx`, `settingsForms.test.tsx`, `accountErrors.test.ts`, `displayName.test.ts`.

### `statement` — printable statement
- `StatementPage.tsx` (route `/statement`, opened by `StatementSection`'s link in Settings › Data), `MonthRangePicker.tsx` (the year ‹ › over the shared `MonthRunGrid`); logic `statementUtils.ts` (`monthsRange`, `periodFromParams` / `periodParams`), `businessStatement.ts` (the business side: turnover, expenses, profit by line and month, `buildBusinessStatement`), `statementPdf.ts` (+ tests). The sheet on screen and the PDF draw the same model (`PdfStatement`). Tabs «Προσωπικά · Δουλειά» (link tabs) only with «Δουλειά» on. Prints only the sheet: the print rules hide whatever does not hold `.sheet` and unfix the shell.

### `tour` — first-run welcome tour of the signed-in app
- `TourGate.tsx` (mounted in `MainLayout`, `?tour=1` reopens it), `WelcomeTour.tsx`, `tourState.ts`; "seen" flag on the user doc.
- The demo's separate guided tour (driver.js) is `src/demo/guidedTour/`.

### `transactions` — «Συναλλαγές»
- Pages `pages/TransactionPage.tsx` (list + calendar view; its parts in `components/`: `TransactionTableRow` on a desktop, `DayGroups` → `TransactionCard` on a phone, `FilterSummary`, `MobileSummary`, `CategorySelect`, `Pagination`; how a record looks in `rowLook.ts`), `pages/LedgerPage.tsx`. A new transaction is only a dialog (`AddTransactionModal`, «Μεταφορά» swaps in `TransferWizard`), opened by the band's round «+» or the floating «+».
- Forms `components/AddTransactionModal.tsx` (reference wizard), `EditTransactionModal`, `TransferWizard`, `WizardSteps`, `PayeeInput`, `TransactionsViewModal`.
- Hooks in `hooks/`: `useTransactions.ts` (also categories), `useTransfers.ts`, `usePayees.ts` (user doc), `useRecordLocks.ts`.
- Firebase `firestore.ts`; collections `transactions`, `categories`, user doc.
- Logic `transfers.ts`, `linkedRecords.ts`, `ledger.ts`, `transactionInsights.ts`, `recordFacts.ts` (what the same name adds up to in a year, a repayment's two parts), `fuelFacts.ts`, `fuelPrice.ts` (a litre's price, kept in the base currency), `payeeStore.ts`, `transactionFilter.ts` (the category filter's choices — the user's categories one per name plus the used virtual ones: «Δουλειά», «Μεταφορά», «Δάνεια», «Τόκοι» — and the search: description, category name in both languages, a business's name, «Κέρδος»/«Ζημιά»; used by the list and the ledger; names from `hooks/useSearchNames.ts`); tests next to each, `hooks/useTransactions.test.tsx`.

## Locales

- `src/i18n/locales/el.json` and `src/i18n/locales/en.json`; setup `src/i18n/index.ts`.
- Every string exists in BOTH files. Add keys without reordering the files (agents share them).
- Each language is its own build chunk (`locale-el`, `locale-en` in `vite.config.ts`), downloaded only by who reads it (ARCHITECTURE, «i18n»).
