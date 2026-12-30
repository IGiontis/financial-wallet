# Database — Firestore collections, fields, indexes, rules

The map of what MyFiWallet stores in Firestore and how it is read. Read this instead of
re-exploring `src/firebase/`. How data moves (read / save / delete, linked money) is in
`docs/DATA_FLOW.md`; the standing data rules are in `.claude/rules/firestore.md`; the owner's
reasons are in `docs/DECISIONS.md`.

- **Keep it updated in the same change** that adds or changes a collection, a field, an index
  or a rule.
- **The code is the truth**: types in `src/shared/types/IndexTypes.ts`, writers in
  `src/firebase/firestore.ts` (the door; the code by subject in `src/firebase/data/`), `src/firebase/business.ts`, `src/firebase/names.ts`. If this
  file and the code disagree, the code wins — fix this file.

## Budget: the free plan

- Firebase Spark: **50K reads / 20K writes a day for the whole project**, no Cloud Functions.
  3 users once burned 12–15K reads/day (every app open re-read all transactions).
- How the app stays inside it:
  - **Delta sync** (`src/firebase/syncList.ts`, rules in `src/lib/deltaSync.ts`): each list is
    read whole once per device into IndexedDB, then only `updatedAt > cursor`; a warm start is
    ~1 read per list (an empty answer is billed as 1; 2 after a bulk change, DATA_FLOW). Whole re-read weekly, after 60 days
    away, after a reset, or on `SYNC_VERSION` bump.
  - **Firestore's own disk cache** (`persistentLocalCache`, `src/firebase/config.ts`) answers
    offline and survives app close.
  - **Query cache**: `staleTime` 5 min, `gcTime` 30 min (`src/lib/queryClient.ts`); a return to the app costs 5–9 reads, once
    in 2 min at most (`src/lib/refreshOnReturn.ts`, DATA_FLOW); saves patch the cache instead of refetching
    (`src/lib/listCache.ts`).
  - **One user-doc read** shared by profile, currency, workspace (`useWorkspace` reuses
    `exchangeRateKeys.user`) and all synced lists (`readUser` in `syncList.ts`, 5 s window, which takes `getUser`'s read):
    one read an opening, two when the first list asks later than that. Counted in `callCounts.test.ts`, with the calls of the deletes.
  - **Shared default categories** kept on the device 7 days (`ref:categories-default`,
    `getDefaultCategories`); on a first opening the seed and the list share one query
    (`readDefaultCategories`). The seed runs once per device per list revision
    (`categories-seeded-version` in localStorage, `src/firebase/seedCategories.ts`).
  - **Per-user settings on the user doc** (`useWorkspaceSetting`): opening costs no read of their own; writes
    debounced 700 ms. A list or map changed: one read of the user doc before its write (shared by keys changed together); a
    single setting: none.
  - **Pages read only when opened**: e.g. `businessEntries` only on «Δουλειά».
- **Read meter** (dev only): `meterRead()` in `src/lib/readMeter.ts`; totals on
  `window.__reads` and `[reads]` console lines. Off in production and in the demo.
- Every synced list is the user's whole collection. Date-windowed reads and stored monthly totals: `docs/ROADMAP.md` R35.

## Shape — conventions for every collection

- Flat, one collection per kind; every document carries `userId` (except `users/{uid}`, keyed
  by uid, and the shared default `categories`, `userId: null`).
- Every write stamps `updatedAt: serverTimestamp()` — the delta sync depends on it. Creates
  also stamp `createdAt` by `writtenNow()`: the server's time, or the device's own when written with no connection, as it decides
  whether a bank reading of the same day holds the record (`isAfterReading`).
- `undefined` is stripped and user text cleaned before every write (`clean` /
  `cleanTextFields`, `firestore.ts`). In an update, `null` means "the user cleared this field" and becomes
  `deleteField()`; `undefined` means "not touched" (`forUpdate`; DATA_FLOW «Clearing a field»).
- Ids are usually made on the device first (`newDocId`, `firestore.ts`) so the optimistic
  row and the stored doc share an id; some ids are fixed by meaning (transfers `xfer_…`,
  debt cash `debt_…`, `debtpay_…`, `debtint_…`).
- Dates are Firestore Timestamps on the server, `Date` on the device; read through
  `firestoreToDate`.
- Owned collections (account deletion + test): `OWNED_COLLECTIONS` in
  `src/firebase/ownedCollections.ts`.

## Collections

### transactions
- One money record: an expense, income or investment move.
- Fields: `amount` number (positive), `type` `"income" | "expense" | "investment"`,
  `categoryId`, `date`, `description` (the payee), `notes?`, `accountId?` (Banks & cash card;
  absent = main account; a card since deleted = on none), `metadata?` (fuel), `inReading?`.
- Link fields (each makes it half of a linked set — see DATA_FLOW "Linked money"):
  - `billId` → bills (expense from paying a bill; payment names it back via `transactionId`)
  - `incomeId`, `incomeDue` "YYYY-MM-DD" → an income definition on the user doc («Ήρθε»)
  - `goalId`, `goalName`, `isGoalTransaction`, `isInvestmentTransaction`, `contributionType`,
    `heldBy?` → mirror of an investmentContributions doc
  - `paidExpenseId?` (on a goal's withdrawal) → the expense it paid; that expense carries `fromGoalId`,
    `fromGoalName`, `fromGoalAmount` (how much of it the goal paid, ≤ `amount`; 0 = the goal's, paid by the user alone), `goalPartId?` (which of its parts it was; also on what someone else paid for the goal) — as do a debt's rows and another goal's or an investment's deposit that a goal's money made. Older pairs have neither:
    tied as they are read (`pairOldGoalSpends`)
  - `transferId`, `transferPart` `"out" | "in"` → the other half, ids `xfer_<id>_out/_in`
  - `refundId`, `refundPart` `"out" | "in"` → one refund of a goal's expense: out on the day it was paid, in on the day it came back; neither income nor
    spending (`isRefunded`, `isMoneyMove`), on a card's movements only
  - `debtId`, `debtPaymentId?`, `debtPart` `"loan" | "principal" | "interest"` → debt cash,
    ids `debt_<debtId>`, `debtpay_<paymentId>`, `debtint_<paymentId>`; `debtKept?: true` — its debt was deleted from «Αρχείο»
    and the money kept: not locked, never synced/healed, still counted as debt money
    (`src/features/debts/debtCash.ts`)
  - `businessEntryId` + `businessId` → businessEntries (the day's profit/loss) and its business;
    `categoryId` is then always `BUSINESS_CATEGORY_ID` (`"__business__"`, `src/shared/utils/categories.ts`):
    a virtual category shown as «🏪 Δουλειά» / «Business» through `findCategory` / `VIRTUAL_CATEGORIES`
    — no `categories` document, never one of the user's.
- Writers: `firestore.ts` (`createTransaction`, `updateTransaction`, `deleteTransaction`,
  `markBillPaid`, `createContributionWithTransaction`, `createCoveredFunding`,
  `writeGoalMoney`, `reopenInvestmentGoal`, `syncDebtCash`, `saveTransfer`, `deleteTransfer`, `saveGapRecords`,
  `editCoveredDebt`, `deleteInvestmentGoal` with `erase` (a covered
  loan's expense and cash records)), `business.ts` (`saveClosing`, `deleteClosing`,
  `deleteBusinessRecords`),
  `names.ts` (payee rename, category merge).
- Read: `getTransactions` → `syncedList("transactions")`; hook `useTransactions`
  (`src/features/transactions/hooks/useTransactions.ts`), key `["transactions", uid]`.
- Other queries: `userId == + goalId ==` (goal delete, contribution delete), `userId == +
  debtId ==` (a covered loan's cash records, erased with its goal; a closed debt's money, kept by `deleteClosedDebts`), `userId == +
  categoryId ==` count, `userId == + businessId ==` (business delete). Equality-only → automatic
  single-field indexes.
- Rules: `type` must be income/expense/investment; `|amount| ≤ 1e9`.

### categories
- One category. Two kinds in one collection:
  - **Shared defaults**: `isDefault: true`, `userId: null`, seeded from
    `src/firebase/defaultCategories.ts` (fixed English names, translated on display). Rules
    let users read them, never write them — the seed's write is refused in production and
    marked done (`seedCategories.ts`).
  - **User's own**: `isDefault: false`, `userId: uid`.
- Fields: `name`, `type` (TransactionType), `icon?`, `color?`, `isDefault`, `userId`.
- A "both" category is two docs with one name, one per type, written/renamed/deleted in one
  batch (`createCategories`, `updateCategories`, `deleteCategories`, `firestore.ts`).
- Writers: `firestore.ts` category functions; `names.ts` (merge deletes the dropped ones last).
  «Δουλειά» never writes here (its records use the virtual `BUSINESS_CATEGORY_ID`).
- Read: `getCategories` (`firestore.ts`) = own via `syncedList("categories")` + defaults
  (`isDefault == true`, cached 7 days); merged and de-duplicated by `type-name`. Key
  `["categories", uid]`.
- A category in use (`categoryUsage.ts` counts the lists already on the device) is deleted only after its records are moved, as in a merge
  (`mergeCategoriesEverywhere`, `names.ts`): one write a record.

### investmentGoals
- One goal (savings) or investment.
- Fields: `name`, `goalType` `"targeted" | "open_ended"`, `targetAmount?`, `targetPeriod?`,
  `deadline?`, `planFrom?` "YYYY-MM-DD", `parts?` `GoalPart[]` (`{id,label,min,max,done?}`, `done` = said to be paid whole; target
  = Σ max), `isActive`, `isCompleted`, `completedAt?`, `icon?`, `color?`, `notes?`,
  `categoryId?` (what it is for: an expense category's id, or `"aside"` = «Απλά στην άκρη», a cushion that refills; absent = never asked, and on investments),
  `ended?` `GoalEnd` (what became of its money — `how` "spent" | "back" | "moved", `on` "YYYY-MM-DD", `saved`, `spent`, and the ids its
  ending wrote or tied: `contributionIds`, `transactionIds`, `tiedIds?`; `to?` where it went, `{kind: "debt" | "bill" | "goal" | "invest", id, name, amount, paymentId?}`; absent = still open).
- Completion is derived on read; adding money writes no goal update.
- Writers: `createInvestmentGoal`, `updateInvestmentGoal`, `deleteInvestmentGoal` (cascade),
  `writeGoalMoney`, `reopenInvestmentGoal`.
- Read: `syncedList("investmentGoals")`; `useInvestmentGoals`
  (`src/features/budget/useInvestments.ts`), key `["investments", uid, "goals"]`.
- Rules: goal `parts` a list ≤ 50.

### investmentContributions
- One deposit or withdrawal against a goal.
- Fields: `goalId`, `amount`, `contributionType` `"deposit" | "withdrawal"`, `date`, `notes?`,
  `accountId?`, `heldBy?` (handed to a person to keep), `coveredBy?` (a person paid it),
  `debtId?` (the debt that came with `coveredBy`), `paidExpenseId?` (a withdrawal that was spent: the expense it paid; what the goal's progress and a deleted expense go by), `refundId?` (a withdrawal whose expense was given back whole: counted nowhere, `countedContributions`).
- No stored link to its mirror transaction: the mirror is found by `goalId` +
  `contributionType` + `amount` + same `date` ms + `isInvestmentTransaction`
  (`deleteContribution`, `firestore.ts`). A `coveredBy` contribution has no mirror.
- Writers: `createContributionWithTransaction`, `createCoveredFunding`, `deleteContribution`,
  `editCoveredDebt`, `deleteDebt` (a covered one), goal delete/close, `placeGoalMoney` (`accountId`, a deleted card's goal money).
- Read: `syncedList("investmentContributions")`, all at once (no N+1);
  `useAllContributions`, key `["investments", uid, "contributions"]`.

### budgets
- **Legacy, never written.** Kept in `OWNED_COLLECTIONS` because older accounts still have
  documents; cleared by account deletion and by Settings → reset (`RESET_COLLECTIONS`,
  `firestore.ts`). The limits are the Planner's lines (`planner-lines`).
- No type, no reader. Covered by the live rules.

### bills
- One recurring bill.
- Fields: `name`, `amount` (period total; an estimate when `isVariableAmount`), `categoryId`,
  `frequency` `"weekly" | "monthly" | "yearly"`, `intervalCount?`, `anchorDate?`, `dueDay?`,
  `dueMonth?`, `graceDays?`, `installmentCount?`, `installmentIntervalMonths?`, `isActive`,
  `pause?` `{from "YYYY-MM", to?, yearly?, months?}` (`months` 0–11: a yearly pause's months picked one by one — then `to` is not read), `startsOn?` "YYYY-MM", `notes?`, `icon?`, `color?`.
- Writers: `createBill`, `updateBill`, `deleteBill` (`firestore.ts`); `names.ts`
  (category merge).
- Read: `syncedList("bills")` + `syncedList("billPayments")`, combined into `BillWithStatus`
  by `useBills` (`src/features/bills/useBills.ts`), key `["bills", uid]`
  (`src/features/bills/billCache.ts`).

### billPayments
- One paid period (or instalment) of a bill.
- Fields: `billId`, `periodKey` ("2026-07" / "2026-W30" / "2026"), `installmentIndex?`,
  `amount`, `paidDate`, `transactionId?` (the mirrored expense; absent when settled outside the
  app), `covers?` (one payment for several periods: the ids of the other periods' rows it settled) / `coveredBy?`
  (such a row — amount 0, no expense; the id of the payment that settled it), `together?` (`true` on all of them: many
  periods paid at once, `[bill:prepay]`; absent = a clearing bill). Writes stamp
  `updatedAt` though the type omits it. The three fields need no rules: the live
  rules check ownership, ≤ 80 fields and the amount, not field names.
- Writers: `markBillPaid` (with its expense), `markBillCleared` (one expense + the payment +
  a 0-row per other period, for a clearing and for many periods at once, and the bill's `pause` when it was a final bill — one batch),
  `markBillPeriodsSettled` (no expense, bulk),
  `updateBillPayment`, `unmarkBillPaid`, `updateTransaction`/`deleteTransaction` (via
  `BillPaymentLink`), `deleteBill`.
- Queries: `userId == + billId ==` (bill delete), `userId == + transactionId ==` (find the
  payment of an expense).

### debts
- One loan or IOU with a person.
- Fields: `person`, `direction` `"owed_by_me" | "owed_to_me"`, `amount`, `date`, `dueDate?`,
  `label?`, `interestRate?` (makes it a loan), `termMonths?`, `interestFreeMonths?`,
  `rateType?`, `baseRate?`, `margin?`, `rateReviewedAt?`, `notes?`, `accountId?` (present =
  the debt moves money; `""` = main account), `forGoalId?` + `coveredExpenseId?` (goal paid by
  a friend), `forgiven?` `{date, amount, note?, refund?}` (`refund`: only on older ones, read as «Ακυρώθηκε», never written), `inReading?`.
- Writers: `createDebt` (addDoc), `updateDebt`, `editDebt`, `editCoveredDebt`,
  `deleteDebt`, `createCoveredFunding`, `deleteInvestmentGoal`
  (`erase`), `getDebtsByIds` (read by id),
  `saveGapRecords` (`firestore.ts`).
- Read: `syncedList("debts")` + `syncedList("debtPayments")` together, `useDebts`
  (`src/features/debts/useDebts.ts`), key `["debts", uid]`.
- Kept apart from transactions on purpose: borrowed money is not income. Its money on a card
  is derived transactions (`debtCashRecords`), never typed.

### debtPayments
- One repayment against a debt.
- Fields: `debtId`, `amount`, `date`, `accountId?` (absent = moved nothing), `notes?`,
  `inReading?`, `fromGoalId?` / `fromGoalName?` / `fromGoalAmount?` (paid by a closed goal's money; carried onto its rows by `debtCashRecords`).
- Writers: `createDebtPayment`, `writeGoalMoney`, `updateDebtPayment`, `deleteDebtPayment`, `deleteDebt`,
  `saveGapRecords`.
- Query: `userId == + debtId ==` from the server (a goal's loan read by id, `getDebtsByIds`;
  a loan erased with its goal refuses if any exist). Equality-only → automatic indexes.

### businessEntries
- One «Κλείσιμο ημέρας» (a day's closing) of ONE business, on the «Δουλειά» page.
- Fields: `businessId` (a business on the user doc, `businesses`), `date`, `incomes`
  `BusinessIncome[]` (`{lineId, amount}`, only amounts > 0, ≤ 30), `expenses` `BusinessExpense[]`
  (`{lineId?, name?, amount, note?}` — a line of the business, or a one-off «άλλο έξοδο» with a
  `name` and no `lineId`; only amounts > 0, ≤ 30), `lineIds?` (distinct line ids of both lists,
  ≤ 60), `notes?`, `accountId?`, `linkedTransactionId?` (the personal income/expense; absent when
  profit = 0). Limits: `LINES_MAX` (`src/features/business/businessKeys.ts`), refused by
  `saveClosing` before writing.
- Figures (`src/features/business/businessSummary.ts`): turnover = Σ incomes, expenses =
  Σ expenses, profit = turnover − expenses, in whole cents.
- Line ids point at lines on the user doc (`businesses`); a rename touches no closing. A line
  taken off a business while closings name it stays there as `removed: true` (names the old
  amounts, not offered in new closings).
- Writers: `saveClosing`, `deleteClosing`, `deleteBusinessRecords` (`src/firebase/business.ts`).
- Read: `syncedList("businessEntries")`, only when the page opens — «Δουλειά», or the statement's «Δουλειά» tab; `useBusinessEntries`
  (`src/features/business/useBusiness.ts`), key `["businessEntries", uid]`.
- Query: `userId == + businessId ==` from the server (business delete). Equality-only →
  automatic indexes.

## The `users/{uid}` document

### users

Keyed by the uid (no `userId` field). Read by `getUser` (`firestore.ts`) and the sync's
`readUser`. Rules: only that user reads and writes it.

- Profile: `id`, `email`, `username`, `firstName`, `lastName`, `displayName?`, `age?`,
  `country?`, `city?`, `photoUrl?`, `locale`, `currency` (display; the codes: `shared/utils/currency.ts`), `baseCurrency` (set once
  at `createUser`, never changes), `createdAt`, `updatedAt`, `lastLoginAt?`. Written by
  `createUser`/`updateUser` (Settings, `LanguageToggle`).
- `savedPayees?: string[]` — the names added by hand on «Δικαιούχοι» (the rest come from the transactions): `usePayees`, `renamePayeeEverywhere` (`names.ts`).
- Legacy `openingBalance` / `openingBalanceDate` may remain on old docs; nothing reads them.
- Sync bookkeeping (`syncList.ts`):
  - `syncDeletes` — map `"<collection>__<id>"` → the server's time of the deletion (a number, by a device's clock, in
    entries written before 2026-12-29); kept 60 days, pruned on read;
    `commitLogged` writes a key in the delete's own batch, and removes it when a fixed id is written again.
  - `syncResetAt` — ms of the last bulk reset; a device that sees another one than last time reads its lists whole.
  - `syncCheck` — what the weekly whole reads found (`weeklyCheck.ts`), by collection, only numbers above 0: `reads` (weekly
    reads), `off` (those that corrected something), `missed` (those of them where a count would have seen nothing), `added` /
    `changed` / `removed` (rows corrected), `notCounted` (the count was not answered). Temporary, until ROADMAP R35 (γ) is decided.
- `workspace` — map of per-user settings, one dotted field per key
  (`saveWorkspaceValue`, `firestore.ts`), via `useWorkspaceSetting`
  (`src/shared/hooks/useWorkspaceSetting.ts`); localStorage is its device cache. Keys:
  - Planner: `planner-horizon`, `planner-opening`, `planner-opening-source`, `planner-lines`,
    `planner-oneoffs`, `planner-skip`, `planner-occurrences`, `planner-salary`
    (`src/features/plannerPage/plannerInputs.ts`, `incomeMigration.ts`). `planner-lines` is read AND written by
    the Planner and by «Προϋπολογισμοί» (`features/budgets`), both through `lineFromDraft`.
    A line (`BudgetLine`): `id`, `label`, `amount`, `kind`, `from?`/`to?` "YYYY-MM", `yearly?`, `until?`, `months?` (0–11, a
    yearly season picked one by one — then `to` is not read), `categoryIds?`, `since?` "YYYY-MM-DD" (the day it was written;
    absent on lines older than 2026-12-28, which count from the 1st).
  - Ready categories: `category-presets` (`shared/utils/categoryPresets.ts`), by the category's id: `{name?, icon?, hidden?}`,
    only what differs; laid over the shared list in `useCategories`, never written on it.
  - Incomes: `incomes` (definitions), `incomes-declined-salary`
    (`src/features/incomes/logic/shape.ts`) An income: `fridayBefore?` (expected the Friday before
    when its day falls on a weekend; absent = on its own day; never on a weekly one).
  - Banks & cash: `money-accounts`, `balance-check-ins`
    (`src/features/accounts/accountsUtils.ts`). An account: `id`, `name`, `kind` (bank|cash), `color?`, `main?`
    (never asked; read for old records with no card), `belowZero?` + `belowZeroLimit?` (a
    Credit card, which may go below zero, and how far, positive; banks only; absent = Debit). A check-in (`BalanceCheckIn`): `id`, `at`, `amounts`,
    `acceptedGap?`, `filled?` (cards nobody read in it, standing at what was expected; absent on older ones = all read), and what corrections of a record's day did to it: `letGo?` (ids moved past it), `tookIn?` (by id, what it had of one moved
    before it) — written by `adjustCheckInsForEdit` alone.
  - Bill alerts: `bill-alerts`, `bill-alerts-reach`, `bill-alerts-scope`,
    `bill-alerts-by-bill`, `bill-alerts-off`, `bill-alerts-seen`
    (`src/features/bills/useBillAlerts.ts`)
  - Business: `business-on` (feature switch, `FEATURE_KEYS` in `useHasAccess.ts`),
    `businesses` (`Business[]`: `{id, name, incomeLines, expenseLines}`, each line
    `{id, name, removed?}`; ≤ 20 businesses, ≤ 30 offered lines of each kind —
    `src/features/business/businessKeys.ts`, read defensively by `readBusinesses`). All made by
    the user; nothing is seeded.
  - Legacy allocation: `allocation-buckets`, `allocation-moved-to-planner`
    (`allocationMigration.ts`)
  - Tour: `tour-seen` (`src/features/tour/tourState.ts`)
- Rule of thumb: small per-user definitions go here (zero extra reads); a growing list of
  records gets its own collection on `syncedList`.

## Indexes

- **Composite (userId ASC, updatedAt ASC)** on every synced list: `transactions`, `categories`,
  `investmentGoals`, `investmentContributions`, `bills`, `billPayments`, `debts`,
  `debtPayments`, `businessEntries`. Without it the changes query fails with
  `failed-precondition`; `syncedList` logs `[sync] <name>: … needs an index` with Firestore's
  one-click link and reads that list whole for the session (`syncList.ts`).
- They are made by hand in the Console (Firestore → Indexes), which is the truth; `firestore.indexes.json` is the list of what must be there, held to the code by
  `publishing.test.ts`. All nine were seen «Enabled» in the console on 2026-12-30. One missing on a live device comes to Analytics as a `code_error` of kind `failed-precondition`.
- All other queries are equality on `userId` + one field → automatic single-field indexes. One has two: a deposit's mirror
  (`deleteContribution`: `transactions` by `goalId` + `amount`). **An index exemption must leave every field queried here
  alone, `transactions.amount` too**: the query would be refused, and the delete with it. No query uses `orderBy` or `limit`.

## Security rules

**Live in the Firebase console, pasted there by the owner** (`[data:rules-console]`). `scripts/rules/console-copy.rules` is a copy for tests alone:
`npm run rules:test` tries it on the local emulator (every collection: a stranger cannot read, write or delete), `npm run rules:compare` tells whether it is
still what the console has. Rules that change are changed in the copy first, tested, then handed over. A new collection needs a new `match` block handed to the owner, in
the same style, plus its composite index. Until he pastes it, the collection is dead in
production (every read/write `permission-denied`). Live rules as the owner pasted them on
**2026-12-29**:

- `users/{uid}`: read and write only by that user.
- `categories`: read the shared defaults (`isDefault == true`) or your own; create/update only
  your own with `isDefault == false`; delete your own.
- Every other collection (transactions, investmentGoals, investmentContributions, bills,
  billPayments, debts, debtPayments, budgets, businessEntries): read/delete if the stored doc is yours, create
  if the new doc is yours, update if both are (the owner can't change).
- Every write outside `users` passes `validDoc`: ≤ 80 fields; `amount` a number with |amount| ≤ 1e9;
  description/notes/name/label/person strings ≤ 1000 chars; goal `parts` a list ≤ 50.
  Transactions also need `type` in income / expense / investment (transfers are an income and
  an expense half).
- `businessEntries` also passes `validClosing`: `businessId` a string, `incomes` and `expenses` lists ≤ 30 each, `lineIds`
  (optional) a list ≤ 60.
- Anything not listed is denied.

## Traps

- **Production rules refuse update/delete of a document that does not exist, and that fails
  the WHOLE batch.** Only name documents known to exist. The guard is `stillThere`
  (`firestore.ts`): one read, "unsure (offline)" counts as there. **A READ of a missing document is refused too**
  (`permission-denied`: read and delete share one condition), so every existence check goes through `readIfThere`, which takes
  that answer as «gone»; never a bare `getDoc` + `exists()`. Used by
  `billPaymentsFor`, `updateBillPayment`, `unmarkBillPaid`, `editCoveredDebt`,
  `saveClosing`, `deleteClosing`. Cascades read their children from the
  server by query instead (`deleteBill`, `deleteDebt`, `deleteInvestmentGoal`, `reopenInvestmentGoal`, `placeGoalMoney`); a
  covered loan erased with its goal is read by id + query first (`coveredErasure`), and a read
  error stops the delete rather than counting as there.
  `syncDebtCash` deletes only the ids passed as `existed`; not passed (the list has not loaded), it asks the server, one read each.
- **The app's local emulator (`npm run emulators`) runs without rules** and hides this; so does the demo's in-memory store
  (`src/demo/memoryFirestore.ts`). Tests simulate it with `rules.strictDeletes`
  (`src/firebase/firestore.test.ts`, `business.test.ts`).
- **Batches ≤ 450 ops** (Firestore allows 500): `commitUnlogged`, `commitDeleteGroups` (`firestore.ts`),
  `commitOps` (`names.ts`); a delete's log entry is one more. Beyond one chunk, the parent (goal, bill, category) goes last.
- **Account deletion must cover every collection** the app writes: `OWNED_COLLECTIONS`
  (`ownedCollections.ts`); `ownedCollections.test.ts` scans the source for every literal
  collection name and fails if one is missing. Flow: `deleteMyAccount`
  (`src/firebase/accountDeletion.ts`) → reauth → `deleteAllUserData` (`firestore.ts`):
  closes the write gate (`deletionGate.ts`), waits ≤ 15 s for queued writes, sweeps every
  owned collection **from the server** until empty (≤ 3 leftover sweeps), then the user doc,
  then clears `sync:<uid>:` on the device. Cost ≈ N + 21 reads, N + 1 deletes. Another open
  tab can still write afterwards (no server-side sweep without Cloud Functions).
  A collection the console rules refuse to read (a new one, its block not pasted
  yet) counts as empty — nobody could have written there — so it can't sink the
  deletion (`ownedOnServer`, tested in `firestore.test.ts`); any other error still stops it.
- Settings → reset (`resetUserData`, `firestore.ts`) is narrower: only the chosen groups
  (transactions; bills+billPayments; goals+contributions; debts+debtPayments; businessEntries; budgets + the limits among `planner-lines`; own categories), with
  `noteReset` before the first batch and after the last (2 writes), so one that stops half-way leaves no device showing what went. Debts or closings without the
  transactions (or the other way round): their money stays, `heldTransactions` / `untied` (DECISIONS [reset:ties]); one read a debt and list, one a business.
- The sync log is in the delete's batch (`commitLogged`): refused by the rules, or with no user document, the delete goes once
  more without it and the console says so; other devices then catch up at the weekly whole read.
