# Data flow — reads, saves, deletes, linked money

How data moves between a screen and Firestore. Read this instead of re-tracing the hooks.
Collections, fields, indexes and rules are in `docs/DATABASE.md`; the standing rules in
`.claude/rules/firestore.md`; the owner's reasons in `docs/DECISIONS.md`.

- **Keep it updated in the same change** that adds a read path, a save, a delete or a link
  between records.
- **The code is the truth**: `src/firebase/*.ts`, `src/lib/listCache.ts`, the feature hooks.

## Read path

    screen → feature hook (useQuery) → TanStack cache ─(miss/stale)→ syncedList
           → IndexedDB copy "sync:<uid>:<name>" + changes since cursor → Firestore

- Hooks: `useTransactions`, `useCategories` (`features/transactions/hooks/useTransactions.ts`),
  `useInvestmentGoals` / `useAllContributions` (`features/budget/useInvestments.ts`),
  `useBills` (`features/bills/useBills.ts`), `useDebts` (`features/debts/useDebts.ts`),
  `useBusinessEntries` / `useBusinesses` (`features/business/useBusiness.ts`), `useWorkspace` /
  `useWorkspaceSetting` (`shared/hooks/useWorkspaceSetting.ts`).
- Data-layer getters (`getTransactions`, `getBills`, … in `src/firebase/firestore.ts`,
  `getBusinessEntries` in `business.ts`) all call `syncedList(name, uid)`
  (`src/firebase/syncList.ts`).
- `syncedList`:
  1. reads the device copy (`localGet`, IndexedDB `myfiwallet-local`, `src/lib/localStore.ts`);
  2. if there is a trusted copy (`needsFullSync` false, `src/lib/deltaSync.ts`): reads the
     user doc once (shared, 5 s, and taken from the app's own `getUser` when that has just asked: `shareUserRead`; never one
     from the cache or with a write still queued) for the delete log + reset stamp, prunes that log once per read, then queries
     `userId == uid && updatedAt > cursor − 60 s`; merges by id, drops logged deletions
     (`mergeChanges`), saves the copy;
  3. else, or on any error: reads the list whole and stores it.
  A queued write has no `updatedAt` yet, so the changes query misses it: online, the queue goes first (`queuedWrites.ts`, 3 s at
  most); offline or past that, the queued documents are laid on the rows from Firestore's cache — shown, never kept in the copy.
  An answer `fromCache` (offline) is shown but never advances the cursor. A whole read that comes
  back `fromCache` AND empty is not taken as «the list is empty»: the device copy is returned if
  there is one, otherwise it fails with `NO_ANSWER_YET` (offline on a device that never read the
  list) — retried when the connection returns, the page waiting meanwhile (no false empty state).
- **The 60 s are counted, not read again, after a bulk change** (`changesAfter`): a rename or merge stamps all its records alike, so they would
  stay in the overlap, and be billed, at every read until something newer is written. When the copy holds 3 or more rows there
  (`COUNT_OVERLAP_FROM`), only `updatedAt > cursor` is read, and the server counts the overlap (1 read per 1.000); any other number than
  the copy's, or no answer in 3 s, and the overlap is read as usual. Every device still reads the changed records **once**, the one
  that changed them too: its write covers the time of a change another device made just before, and only the record itself tells of it.
- **What the weekly whole read corrects is recorded** (`src/firebase/weeklyCheck.ts`), to decide if a count can take its place
  (`[sync:plan]`): the same answer gives both the server's list and what the changes query would have made of the copy; the difference
  is counted in rows added, changed, removed, and a trial `count()` is asked beside it. Only a read made because the week was up
  counts. The sums wait on the device and go to `users/{uid}.syncCheck` 15 s after the last list, once a week at most, with
  `increment`, so an account's devices add up. Per device and week: 1 read a list (9 at most, more over 1.000 records), 1 write. Not to Analytics: only those who said yes to
  cookies would be heard, and a wider use of that yes means asking them again.
- Two device caches, two jobs: Firestore's own persistent cache (`config.ts`, offline answers
  and queued writes) and the app's IndexedDB copy (what makes a warm start ~1 read per list).
- TanStack defaults (`src/lib/queryClient.ts`): fresh 5 min, kept 30 min, `retry: 1`, refetch on reconnect / mount-when-stale, its own
  refetch on focus off. What is read again and is the same keeps its identity, rows matched by `id` (`src/lib/keepUnchanged.ts`), so no
  memoised figure is worked out again for it.
- **Back in the app** (`src/lib/refreshOnReturn.ts`): in front again or back online, 2 min or more after the last time, the account's lists
  (`src/lib/accountLists.ts`) on screen are asked for what another device changed; the rest are marked old and read as their page
  opens. It waits for an open form (`formsClosed`; a form standing on a page says so with `formInUse`) and for the saves on their way, then
  asks once. Nothing in the demo, hidden, offline or by timer. A save started while it reads stops that list's read: its news comes the next time.
  Cost: the user's document and one read a list (2 with more than one record in the last minute before the cursor), plus what
  changed: Transactions 5, Overview and Goals 9 (`callCounts.test.ts`). Money: `refreshOnReturn.money.test.tsx`.
- Zero-read readers: `useCachedList(key)` / `useCachedData` / `useCachedWorkspaceList`
  (`shared/hooks/useCachedList.ts`) return what the cache holds, never fetch — for name checks
  in forms. `useTransactions({ fetch: false })` only listens (menu badges).
  `useRecordLocks` reads goals from the cache only.
- Workspace settings: first paint from localStorage, then the user doc (`["workspace", uid]`,
  stale 30 min); a device-only value is pushed up once.
- Failed loads (`src/lib/queryAutoRetry.ts`): any errored query still on screen is retried
  silently after 5 s, 15 s, 45 s, 2, 5, 10 min (only while online and visible), and at once on
  `online` / tab visible. **Never a "didn't load / try again" message** (`uiConventions.test.ts`
  checks).
- **The skeleton shows at most `SKELETON_MAX_MS` (8 s)** (`src/shared/hooks/usePageLoad.ts`). Every page decides its loading branch with `usePageLoad(missing)`:
  `missing` = a list it needs has no data yet (never answered, or only failed: `noAnswerYet`). Inside the 8 s the skeleton; data → the page (a list that answered `[]` → its
  invitation at once); still nothing → the page's frame and add with `PageWaiting` (a quiet line, no error words), retries going on, the page filling in when the data comes.
  Never `isLoading || isError`, which keeps the skeleton for as long as a read fails, nor `isLoading` alone, which turns false on a failure and shows «nothing here». A read
  may also never answer (an iPhone back from the background). A list shown before that fails to refresh stays on screen (TanStack keeps `data`).
- Lists on the user doc (accounts, incomes, businesses, planner lines, saved payees): while the
  account's copy has not come and the device has none (`useWorkspaceMissing`), their add is
  disabled — sent without the account's copy (offline), it would overwrite the stored list.
- Sign-out: the settings still waiting are sent first (`sendWorkspaceNow` in `useSignOut`). `forgetAllLocal()` clears every `sync:` key (`logout`, `src/firebase/auth.ts`); the menu's
  sign-out (`signOutToDemo`) also clears the account's localStorage keys (`forgetAccountStorage`) and
  Firestore's own copy with its queue, unless a save is still unsent (then it stays, and goes up at the next
  sign-in here), and lands on the public demo with a full page load.

## A record of something that happened is dated today or earlier

Before writing, these writers call
`refuseFutureDates` (`shared/utils/dates.ts`) and throw `FutureDateError` — nothing written — for a
day on or after the start of the day after tomorrow (a day of slack: forms store a day as local or
UTC midnight, and a phone may cross a time zone; the forms themselves refuse tomorrow already):
`createTransaction`, `updateTransaction` (only when the edit sends `date` — an unchanged day is
left out), `saveTransfer`, `createContributionWithTransaction`, `createCoveredFunding`,
`writeGoalMoney`, `markBillPaid`, `updateBillPayment`, `markBillPeriodsSettled`, `createDebt`
(its `dueDate` is a plan, not checked), `updateDebt` (`forgiven.date`), `editDebt` /
`editCoveredDebt`, `createDebtPayment`, `updateDebtPayment`, `saveGapRecords`, `saveClosing`
(`business.ts`). A whole-record correction (`saveTransfer`, `saveClosing`, `editDebt`,
`editCoveredDebt`, `updateDebtPayment`) takes the record's stored day (`storedDate`, read by the form
before the optimistic patch) and lets it through unchanged, so a record dated in the future before
the rule can still be corrected. Planned writers (`createBill`, goals, `updateBill`, planner and
income settings) are not checked. Not checked either: `syncDebtCash` (derived from the debt's own,
already-checked days). Tests: `firebase/happenedDates.test.ts`, `shared/utils/dates.test.ts`.

**How a day is stored and read back.** Every form saves a picked day as LOCAL
MIDNIGHT (`dayToDate` / `parseISODay`) and opens a stored date on its LOCAL calendar day
(`toISODay`) — the day the lists show. Midnight exists on both days the clocks change in Greece, and money code compares by local day. Older records stored at UTC midnight
read as the same day and are not rewritten. An edit that leaves the day alone does not send it (`updateTransaction` gets no `date`; `EditGoalModal` sends `deadline` only
when the day changed), so «No change, no Save» and the future-date rule compare days, never hours.

**Read far from where it was written.** Midnight in Greece is the evening before in Rome, London or New York. `storedDay` (`dates.ts`)
gives back local midnight of the day that was meant; `withItsDays(collection, row)` (`src/firebase/storedDays.ts`, `DAY_FIELDS`) does it for
every day field of a record. `syncedList` applies it to what it RETURNS: the device's copy and the server keep the instant that was written.
A read straight from the server whose dates are shown, or compared with a list's (`deleteContribution`, `placeGoalMoney`, `getDebtsByIds`),
goes through it too, or a mirror would not be found abroad (`isMirrorOf` compares instants). A new day field goes in `DAY_FIELDS`.

## Every write runs once, and says how it went

A second delete of the same record names documents the first has just deleted; production rules refuse a delete of a missing doc and fail the whole batch, an error toast for
something that went through (`firebase/firestore.test.ts`, "run twice"). Two locks, one per layer:

- **Data hook**: every mutation is `useOnceMutation` (`shared/hooks/useOnceMutation.ts`), never TanStack's
  `useMutation` (`shared/hooks/actionsRunOnce.test.ts`). `onceBy` (required) names what makes two calls the
  same action: the record for deletes / online-only changes — a second call while the first is in flight
  starts nothing and hears the first one's answer; `sameCall` (the same vars object) for optimistic saves,
  where two equal saves are two records. Bill «Πληρώθηκε» is keyed by bill + period + instalment.
- **Screen**: the button that started it is locked until the answer — `DeleteButton` / `ConfirmSheet` /
  `GoalDeleteModal` wait for the promise their handler returns; anything else uses `useRunOnce` (a ref, so a
  double-click is refused before React draws `disabled`). While it runs: «Διαγραφή…» / «Αποθήκευση…», every
  other button disabled, no ✕, no Esc, static backdrop. A closing dialog takes no presses
  (`theme.css`, `.modal.fade:not(.show) .modal-content`).
- **The screen never hangs**: a Firestore write promise settles only on the SERVER's acknowledgement, which can take many seconds on a phone. Two kinds of write, two rules:
  - **New / edit** never wait: `saveWithoutWaiting` — optimistic cache patch (rows everywhere at once), the
    dialog closes, success toast + `celebrateSave` at once; a later refusal → the hook's `onError` puts the
    cache back + the `onFailure` toast (hung off the write's own promise, so it is said after the dialog has
    gone). Batched linked writes (bill payment, goal deposit/withdrawal, covered funding, repayment, gap
    records, business closing, transfer, «Ήρθε») included.
  - **Online-only** (deletes, a bill payment undone, bulk, reset, merges, rename everywhere, business delete, closing a goal, «Ήρθε»
    undone): `answerOrLetGo(work, { records, succeeded, failed, close })` (`shared/utils/pendingRecords.ts`) —
    the dialog stays locked while it runs, **7 s at most** (`LET_GO_MS`): then it closes with the info toast
    `toasts.stillRunning` («Συνεχίζει — θα σου πούμε μόλις γίνει»), the records stay marked pending (rows
    `.row-pending`, actions disabled — `usePendingRecords`, built into `useSavedFlash`), and the real outcome
    comes as a success/error toast when it settles (the mark clears then). On time: success → toast + close;
    failure → error toast, the dialog as it was.
  - **Pending marks** (`pendingRecords.ts`): `"action"` for an online-only action, `"save"` for a save not yet
    acknowledged (`saveWithoutWaiting(…, records)`). Lists disable a record on `"action"`; the Overview's
    clickable items (attention rows for bills/debts, goal cards, the bill timeline) on either. Costs nothing in Firestore.
  - `actionsRunOnce.test.ts` checks: no `await x.mutateAsync` / `.then` in screens; every `mutateAsync` left is a
    delete/remove/merge/rename/close inside `answerOrLetGo`; no `mutate(…, { onSuccess/onError })`.
- **Honest answer**: success toast only after it went, an error toast saying what did not happen. Deletes are
  not applied to the lists until the server agrees (except `useDeleteTransaction` / `useDeleteTransfer`, which
  put the row back on error). Never `mutate(…, { onSuccess })`: TanStack drops those callbacks when the
  component unmounts or a second `mutate` is made.
- **A toast after every new / edit / delete** (`.claude/rules/ui.md`). Plain wording under `toasts.*` in the
  locales; durations from `lib/toastDefaults.ts`. `celebrateSave` does not toast — a form that celebrates still
  toasts once. Debt hooks toast their own failures (`debts.saveFailed` / `debts.deleteFailed`), the screens
  only the success. A refused workspace write (`useWorkspaceSetting`) toasts `toasts.settingNotSaved`.

## Save path (create / edit)

    form wizard review → Save → saveWithoutWaiting(mutation, vars, onFailure)
      → onMutate: editList (optimistic patch, same ids) → mutationFn: firestore.ts (batch)
      → onSuccess: confirmList (patch again, list stays fresh)
      → onError: restoreList (put back + refetch) + toast from onFailure

- `saveWithoutWaiting(mutation, vars, onFailure?, records?)` (`src/shared/utils/saveWithoutWaiting.ts`):
  starts `mutateAsync` and returns at once («The screen never hangs»). Cleans user text first;
  `onFailure` hangs off the write's promise (survives the dialog unmounting); `records` are marked `"save"`
  pending until acknowledged (the Overview waits on them).
- Ids: `newDocId(collection)` made on the device, held per vars object by `idsFor`
  (`listCache.ts`) so a retry rewrites the same doc instead of a duplicate.
- Cache edits (`src/lib/listCache.ts`): `editList` (skips a never-loaded list), `confirmList`
  (patches; never-loaded → refetch only if on screen), `restoreList`, idempotent
  `upsertById` / `removeWhere`. No `invalidateQueries` after a normal save — refetching a
  list re-reads all of it when Firestore's 30-min resume window has passed.
- Lost write: the mutation's `onError` restores the cache; the `onFailure` toast says so
  (e.g. `goals.depositFailed`, `transactions.saveFailed`). Errors toast 6 s
  (`lib/toastDefaults.ts`).
- Offline: additive saves queue in Firestore's disk cache and survive app close
  (`OfflineAction "entry"`, `shared/utils/offlinePolicy.ts`): the app's query client hands every write to Firestore at once
  (`networkMode: "always"`, `queryClient.ts`). A delete is refused instead (below).
- Every write is confirmed in the UI before it goes: the wizard's review step for new records,
  a before → after summary for edits, `DeleteButton` (`shared/components/DeleteButton.tsx`)
  for deletes, with counts for cascades.
- The success toast of an optimistic save fires when the local write is applied (the dialog closes then); a
  lost write still restores the lists and toasts through `onFailure`. A double Save cannot fire twice: formik's
  `isSubmitting` / a `saving` state set in the click disables it, and the dialog is gone or inert at once.
- What is put on screen before the server answers: `useDebtRefresh().preview` draws the debt and the money it moves (`debtCashRecords`) as the post-save `sync` will write
  it; `createDebt` / `createDebtPayment` / `createCategories` take a device-made id (`newDocId`, `newCategoryIds`), so the row on screen is the one stored;
  `useSaveGapRecords` puts its transactions and debts in; `useUpdateGoal` / `useUpdateCategoryGroup` merge the fields. All roll back on a refusal.
- After a resolved save: `celebrateSave({ kind, collection, id?, milestone? })` and
  `useSavedFlash` on the list (`src/shared/feedback/saveFeedback.ts`; reference:
  `AddTransactionModal`). Costs nothing in Firestore.
- Workspace settings (`useWorkspaceSetting`): `setValue` → query cache + localStorage now → sent after 700 ms of quiet or when the
  screen is left, one dotted field `workspace.<key>` (`saveWorkspaceValue`). **What is sent depends on what `setValue` was given:**
  - **a function (every list and map, by id)**: the account's own copy is read from the server (`getUser(uid, true)`: one read, shared
    by keys changed together, always asked after the last change), every change since the last send is made on it in order, and the
    result goes to the account, the screen and the device. So what another device wrote meanwhile stays, and what it deleted stays
    deleted; the same entry changed on both: the last saved wins. A result equal to the account's is not written.
  - **a plain value (single settings)**: goes as it is, no read.
  - That read is the whole workspace, so all of it goes on screen (`onAccount`): what the other device wrote in any list, free.
  - **The account cannot be asked** (offline, a failed read, no answer in `ACCOUNT_COPY_MS`): a list's change waits, on the device too
    (`LATE_KEY`: the value before and after), so it outlives a closed app. Tried again when the connection returns, when the app comes
    to the front, and after 5 s, twice as long each time, up to 5 min. Then what differs is laid on the account's list by id
    (`laidOn`, `shared/utils/lateChange.ts`). What has waited never goes whole, however the app closes.
  - **A late bank reading** joins at its own time (`withLateReading`, told by `whenLate`), once the saves on their way are answered and the
    records are asked again. From there on every card nobody read (`filled`) is worked out again, in later readings too. Whenever an
    account's copy brings other readings than those on screen, the records are asked with it (one delta read): never one without the other.
  - Still written whole from this device, over the other's: a list changed less than 0.7 s before the page was hidden or closed, a
    sign-out with something unsent, a full disk, an old version of the app, a counted record corrected offline (its batch carries the
    readings, so a refusal after the app was closed leaves them corrected), two tabs offline on one list (one record between them).
  - Changes the account refused are made again with the key's next one. Once the device's account has changed or was signed out of
    (`deviceOwner`), whatever is waiting writes nothing, on the device or the server.
  - «Ενημέρωση υπολοίπων» and a new card ask for the account and the changed records as they open (`useFreshBalances`, usually two
    reads); a box nobody typed in takes the new figure and says so. Offline, or saved before the answer: as this device has it.
  - A bank reading made on a newer list takes each card it does not name at what that list expects it to hold (`withReading`,
    `features/accounts/accountsUtils.ts`): a card added on the PC joins beside the 640 the phone read, not the 700 the PC expected.
  - `savedPayees` is no workspace key: an edit sends the names it takes out and puts in (`arrayRemove` / `arrayUnion`,
    `changeSavedPayees` in `names.ts`), so it needs no read, offline either.
  - Tests: `useWorkspaceSetting.devices.test.tsx`, `workspaceLists.test.tsx` (each list), `accounts/twoDevices.test.ts` , `countedReadings.test.tsx`,
    `lateReadings.test.tsx` and `lateModel.test.ts` (money: 200 random runs of two devices, against the events in cents).

### No change, no write

Two locks, one per layer:

- **Screen**: every edit form compares what it holds with what it opened with through
  `useFormChanged` (`shared/hooks/useFormChanged.ts`, by meaning — `shared/utils/sameValues.ts`: trimmed text,
  numbers as numbers, dates as days, empty = absent). Unchanged → Save (and the review's Save) disabled with
  «Δεν άλλαξε τίποτα» (`UnchangedHint`), and the handler returns before any toast. Changing a value back
  disables it again. `noChangeNoSave.test.ts` lists the edit forms and checks each one uses it.
- **Data layer**: every update hook declares `unchangedWhen` on `useOnceMutation` — the update's fields compared
  with the record in the cached list (`sameAsStored`, zero reads). Equal → the call resolves at once and runs
  NOTHING: no `onMutate` cache patch, no Firestore write (it would still bump `updatedAt` and send the record to
  every device by the delta sync), no `onSuccess`. Hooks: `useUpdateTransaction`, `useUpdateCategoryGroup`,
  `useUpdateBill`, `useUpdateBillPayment` (nothing given also counts), `useUpdateGoal`, `useUpdateDebt`, `useEditDebt`
  (with no goal money to correct), `useUpdateRepayment`, `useSaveTransfer` (a correction whose two halves are stored
  so), `useSaveClosing` (a correction whose closing and personal record are stored so). A record not in the cache is
  never judged unchanged (the write goes). Workspace values (`useWorkspaceSetting`): a value equal to the held one,
  exactly (a value may hold a moment, where «the same day» is not the same; the order of the fields does not count), is not sent — unless its last
  write was refused. The profile and preferences forms (Settings) check before `updateUser`.
- Each net compares the update **as its writer writes it**: `forUpdate` writers (`updateTransaction`, `updateBill`,
  `updateInvestmentGoal`, `updateDebt`, `updateCategories`, `updateUser`; `updateDebtPayment`'s optional fields) leave an
  `undefined` field as stored, so it is not compared, while `null` (take it off) must match an absent field — so a
  cleared field that IS stored counts as a change and is written;
  `updateTransaction` always writes `metadata` (none = taken off), and `editDebt` takes off every optional field the
  form leaves empty (`debtEdit`) — both compared as such. A debt's or repayment's card is compared apart (`sameCard`):
  `""` (main) and absent (no money moved) are two answers; a transfer's halves are written whole, so a note left out counts as cleared. Dates are compared as days (no form edits an hour).

### Clearing a field

Emptying an optional field in an edit form (a note, an icon, a goal's deadline, a bill's due month, a city) must take
it off the stored document — not leave the old value there to come back with the next sync. One rule, the same on
both sides of the save:

- **The form says it**: an edit form sends `null` for an optional field the user emptied, and leaves out
  (`undefined`) a field it does not show or did not touch. Never guess «cleared» from `undefined`.
  Forms: `EditTransactionModal` (notes), `EditGoalModal` (icon, colour, notes, deadline, plan-from, parts),
  `AddBillModal` on an edit (notes, due month, pause, start month), Settings profile (age, city, country).
  The update DTOs type these fields `T | null` (`IndexTypes.ts`).
- **The write**: `forUpdate` (`src/firebase/data/writes.ts`) — `undefined` left out, `null` → `deleteField()`,
  anything else written with user text cleaned and no `undefined` at any depth. Used by `updateTransaction`,
  `updateCategories`, `updateInvestmentGoal`, `updateBill`, `updateDebt`, `updateUser`.
  `updateTransaction` also always speaks for `metadata` (fuel): none takes it off.
- **The cache patch**: `mergeFields` (`src/lib/listCache.ts`) applies the same rule to the cached row — `null`
  deletes the key, `undefined` keeps the old value — in `applyTransactionUpdate`, `useUpdateCategoryGroup`,
  `useUpdateGoal`, `applyBillUpdate`, `useUpdateDebt` and the Settings profile; so the screen and the server agree.
- **Already explicit, unchanged**: `editDebt` / `editCoveredDebt` take off every optional loan field the form leaves
  empty (`debtEdit`); `updateDebtPayment` (`accountId: null`, empty note); `saveClosing` (notes, card, link);
  transfers and debt cash are written whole (`set`), so a cleared field is simply not in the new document.
- **A balance updated because a form refused** (`SpendRefusal` → `/accounts`): an ordinary check-in, typed by the reader. A payment of
  today is written after it and taken off it, so `CheckInModal` (`leaves`) says to add one that has already left the bank.
- **Workspace values** (accounts, planner lines, incomes, businesses, check-ins …) are written whole per key
  (`saveWorkspaceValue`): a field left off an entry is gone from the server too. Nested `undefined` is stripped
  (`withoutUndefinedDeep`) — Firestore would refuse the whole write for it — and a value of `undefined` deletes the key.
- **An expense a bank reading had counted, corrected**: the form hands the change (`CountedChange`: each record as it was and as it is) to the save, only when a reading
  on the device had counted it. `updateTransaction` / `writeGoalMoney` read the user document (one read), work the readings out on it (`withCounted`,
  `adjustCheckInsForEdit`), so one another device took since is kept, and write them in the record's own batch. On screen at once, back on a refusal
  (`features/accounts/countedReadings.ts`). Tests: `countedReadings.test.tsx`, `adjustCheckIns.test.ts`, `EditTransactionModal.goal.test.tsx`.
- **Rules**: the live `validDoc` checks only the fields present (types, sizes, ≤ 80 fields), so deleting a field
  passes.
  `type` and `amount` are never cleared.
- Tests: `src/firebase/clearFields.test.tsx` (each writer against the demo's in-memory store, which applies
  `deleteField()` and refuses an update of a missing document; and the hooks — cache and store agree).

## Delete path

- **Online only.** `requireConnection("delete")` in the data layer throws
  `OfflineActionError` (`offlinePolicy.ts`); the screen disables the control with a reason
  through `useOfflineGuard("delete")` (`shared/hooks/useOfflineGuard.ts`). Same for
  `"settings"` (business definitions too) and `"bulk"` (mark many periods paid, rename/merge
  names).
- Deletes are not optimistic in most hooks: rows go in `onSuccess` (`confirmList`).
  Exceptions: `useDeleteTransaction`, `useDeleteTransfer` remove first and restore on error.
- Every delete runs once (see «Every write runs once» above): the confirm waits for the answer through
  `answerOrLetGo`, locked, 7 s at most — on time it closes with the success toast, or stays with the error
  toast and nothing removed; past 7 s it lets go with «Συνεχίζει…», the record stays pending (disabled
  everywhere), and the toast comes with the answer.
- «Ήρθε» undone: its records and the word about the same time go together (same 7 s rule) — «Incomes «Ήρθε»» below.
- **Every delete goes through `commitLogged(uid, write, recreated?)`** (`syncList.ts`): it sees what the batch deletes and puts the
  log — ONE write to `users/{uid}.syncDeletes.<name>__<id>` — in the SAME batch, so a record is never gone without its entry,
  even if the app closes that moment. Then the rows leave this device's copy. An entry's time is the server's, as `updatedAt` is,
  so no device's clock decides what is deleted; not stamped yet, it is never kept in the copy; offline the row is only not shown (`deletesOnTheirWay`). Only an account's deletion and a bulk reset go unlogged.
- Fixed ids written again (debt cash, a business record re-created) are named in `recreated`: their entry leaves the log in the
  same batch, so no device drops them.
- **A row the server has not taken yet** (`hasPendingWrites`) is shown but never kept in the device's copy: refused, the right
  amount is back at the next read. A whole read that meets one keeps the row the copy had, and its older cursor; one that meets a
  delete on its way leaves the copy as it was.
- **Clocks**: a whole read dated over a week ahead counts as old; resets are compared as «another one than I saw», not by time (a
  copy that never looked reads whole once if there has been any).
  Tests of all this: `src/firebase/syncFaults.test.ts`.
- Bulk reset (`resetUserData`) writes no log; `noteReset` stamps `syncResetAt`, before the first batch and after the last → every
  device reads whole.
- Only name docs known to exist in a batch (see DATABASE.md Traps, `stillThere`).

## Linked money — the dangerous part

Records that describe one fact are written in ONE batch and edited/deleted together. On the
Transactions page their transaction half is locked: `recordLock` / `isFullyLocked`
(`src/features/transactions/linkedRecords.ts`), computed by `useRecordLocks`
(`features/transactions/hooks/useRecordLocks.ts`, no extra read: debts from the shared
`["debts", uid]` query) and explained by `LockNote`
(`features/transactions/components/LockNote.tsx`) with a link to where it is changed.
Lock kinds: `goal`, `debt`, `business` = fully locked; `transfer` = edited/deleted as a pair;
`covered` = amount/date/card/type follow the debt; `goalPaid` = with the goal closed, or a bill's (`ownMoney` false), they stay as written;
with it open they are corrected and the goal's withdrawal with them (below). It can be deleted.

### Transfers (between your own accounts)
- Docs: two `transactions`, `xfer_<id>_out` (expense on `from`) and `xfer_<id>_in` (income on
  `to`), same `transferId`, `transferPart`, `TRANSFER_CATEGORY_ID`
  (`features/transactions/transfers.ts`). Neither counts as income or spending
  (`isMoneyMove`).
- Write: `saveTransfer` one batch of two `set`s (`firestore.ts`); an edit rewrites the same
  two ids, keeping `createdAt`. Hook `useSaveTransfer` (`hooks/useTransfers.ts`), form
  `TransferWizard`.
- Delete: `deleteTransfer` deletes both in one logged batch. If
  one half is already gone the batch is refused; the delete on `TransactionPage` takes an orphan
  half alone with `deleteTransaction`.
- List shows one row per transfer (`oneRowPerMove`): the half it left by; among one card's records, that card's own half.
- Tests: `features/transactions/transfers.test.ts`, `firebase/firestore.test.ts` ("deleting
  what is left of a transfer"), `linkedRecords.test.ts`.

### Goal deposits / withdrawals
- Docs: one `investmentContributions` + its mirror `transactions` (`goalId`, `goalName`,
  `contributionType`, `isGoalTransaction` or `isInvestmentTransaction`, `heldBy?`).
- Write: `createContributionWithTransaction`, one batch (`firestore.ts`); hook
  `useAddContribution` (`features/budget/useInvestments.ts`), optimistic on both lists.
- Link: none stored. The mirror is found by goalId + type + amount + exact date (+ `paidExpenseId` among several alike)
  (`deleteContribution`, `firestore.ts`); exactly one match is deleted.
- **Spent (a withdrawal that paid an expense):** the same batch also writes the expense, under an id made first; the mirror
  names it (`paidExpenseId`) and it names the goal (`fromGoalId/Name/Amount`). Lists show one row, the expense
  (`oneRowPerMove`); the card moves once (the withdrawal +, the expense −, the goal's hold −). Withdrawal or goal deleted →
  the expense stays, its goal fields taken off (`lessFromGoal`, one read; a goal's are queried by `fromGoalId`).
- **Delete an expense a goal paid** (DECISIONS `[goal:spend-slowly]`): `deleteTransaction` with `{ goalId }` reads the goal. Still open →
  the withdrawals that paid it (`withdrawalsFor`: contributions and mirrors queried by `paidExpenseId`) go in the same batch, so the money
  is back in the goal and with whoever held it. Closed or gone → they stay: money set free. An old pair is named by the hook
  (`withdrawalId`, from `tieToWrite`) and its contribution found by its figures (`isMirrorOf`); a mirror with no contribution stays. 3 reads
  and what they find. The list hides the withdrawal with the expense; the delete dialog says where the money goes (`LockNote`).
- **Pairs written before those fields** are tied in `useTransactions`' read (`pairOldGoalSpends`,
  `features/budget/goalSpending.ts`): same amount, day and card, and the expense says the goal — by its note, or by its
  name when it has no note; an old close with part of the money on record (a smaller withdrawal) by the note alone. Marked
  `tiedOnRead` on the device, never stored; editing such an expense writes the tie on both records in the same batch
  (`tieToWrite` → `updateTransaction`), so its new words cannot part them.
- Delete one: `deleteContribution` — query the goal's records of the same amount (`mirrorOf` picks the mirror), batch-delete contribution + mirror. From the goal's history, deposits only
  (`DepositWindow`); refused by the screen when the goal is ended, a debt goes with it, another goal's move wrote it, or the money has been used (`depositStays`).
- Delete goal: `deleteInvestmentGoal` — queries contributions and mirrors from the server,
  deletes them, goal LAST (`firestore.ts`), one log write. What it had paid and was given back is written with it («Σου τα επέστρεψαν;» below). Loans someone paid that are
  owed no more go in the same write (`erase`, see «Goal paid by a friend» below).
- **End a goal** («Τι έγιναν τα λεφτά;»): `writeGoalMoney` writes what `goalEndRecords` (`features/budget/goalEnd.ts`)
  worked out, in one batch: a withdrawal for every bit of the user's own money (what others hold first, then card by
  card, then what no record accounts for), each with its mirror; the new expenses, or the tie on ones already written;
  and `ended` on the goal. The goal stays, complete (`computeGoalStats`), its cards read `goalHeadline`. Money someone
  held left its card when handed over: its expense is written on that same card, where the two cancel. Over the goal → an
  ordinary cost of the card; under → a withdrawal that paid nothing (available again). A few writes, no reads.
- **What an investment holds** (`computeGoalStats`): deposits less withdrawals, floored at 0 at the end of each day (before its first
  deposit, of each month); what the floor caught is `totalGain`, so deposits − withdrawals + gain = `totalSaved`. A monthly or yearly one does not ask for a gain
  back. `netWorthSeries` walks the same rule. Worked out from the records, nothing stored; a savings goal has no gain.
- **Spend it bit by bit** («+ Έξοδο»): `goalSpendRecords` → the same `writeGoalMoney`, without `ended`. A new expense is one record,
  paid from the paying card's part of the goal first (or from what the one who paid holds, never past it); past what the goal has, the rest is
  the card's own and `fromGoalAmount` says how much was the goal's — 0 still ties it to the goal, as an ordinary, unlocked expense.
  What someone holds is touched only when they paid. What the goal paid stays in its progress: `spentSoFar` (`computeGoalStats`, from
  `paidExpenseId`), `collected` = `totalSaved` + it; `ownSaved` is what is left. Not for repeating goals nor a cushion (`"aside"`), where
  money taken is to be put back. What was spent, over the goal too: `goalSpent` (its expenses, whole).
- **Correct an expense a goal paid** (DECISIONS `[goal:expense-edit]`): `goalExpenseEdit` (`features/budget/goalExpenseEdit.ts`), pure, written by `writeGoalMoney` in one batch. What the
  goal gave goes back in and it pays the expense again as it is now: the withdrawals already written, and their contributions, are changed in place, one more is added, one too
  many deleted (`gone`: only then a connection is needed). Bank readings that had seen them are corrected with the expense, in the same batch (`moved`, see the Workspace values above). Only words changed →
  an ordinary `updateTransaction`. The form's hook is `useGoalExpenseEdit`; nothing more is read, the goals and contributions being the lists on the device.
- **A part's ✓** (`GoalPartsPay` → `GoalExpenseModal`): the same payment, its expense carrying `goalPartId` and, when it was all of it, the goal's `parts` with `done` in the same
  batch. What was paid of a part is worked out from its expenses (`payParts`), never stored. An expense already in the goal's account (`counted`: the
  goal's own, or one someone else paid) only takes `goalPartId`: no money moves. Taking the ✓ off is one update of the goal; another part for the expense, one of the expense (`movedToPart`), and of the goal when a ✓ goes with it.
- **«Τελείωσε»**: `goalEndRecords` with `how: "done"` — frees what is left; `ended` lists only what the closing wrote (nothing, if all was spent).
- **«Σου τα επέστρεψαν;»** (DECISIONS `[goal:refund]`): `refundRecords` (`features/budget/goalRefund.ts`), pure, written in the same batch as the delete (`deleteInvestmentGoal(…, refund)`)
  or the closing (`writeGoalMoney`, `records.refund`), both through `refundWrites`. The expense is never deleted: a bank reading may have seen the money gone, and without it those days
  would show money missing. What came back becomes two neutral rows, out on the old day (keeping its `createdAt` / `inReading`) and in on the new one; what was lost stays the expense, smaller. The
  goal's part follows when it is closed: its withdrawal shrinks or goes neutral, and a neutral deposit puts the money back in it, so a goal opened again has it. When it is deleted its own
  records go anyway and only the expenses change. An expense gone meanwhile refuses the whole write. `oneRowPerMove` hides the rows; the card's own movements ask for them (`onCard`).
- **«Πάνε αλλού»** (DECISIONS `[goal:elsewhere]`): `goalElsewhereRecords` (`features/budget/goalElsewhere.ts`) → the same `writeGoalMoney`, one batch, no
  reads: all the goal's withdrawals (what does not go there is free again), `ended.how: "moved"` with `ended.to`, and the record the place writes anyway:
  - debt → a `debtPayments` doc carrying `fromGoal…` + its rows from `debtCashRecords`, which carry it on (interest first), so the debt's own sync writes the same;
  - bill → `billPaidRecords` (payment + expense, as `markBillPaid`), the expense with `fromGoal…`; dearer than the goal: paid whole, the rest is the card's;
  - another goal → a deposit in the same place (card or holder) for each withdrawal, mirrors with `fromGoal…`: no card moves; money with no mirror goes without one;
  - investment → one deposit from the asked card, its mirror with `fromGoal…`.
  What someone holds is used first and comes back on its own card. `isFromOtherGoal` (`moneyModel.ts`) keeps goal → goal out of the month's new deposits.
  Undone from the debt, the bill or the other goal: the goal stays closed and the money is free, as with a deleted expense.
- **Open it again**: `reopenInvestmentGoal`, online only — reads the goal's records by query, deletes those `ended` names,
  unties the expenses it tied, removes `ended`; one log write. Gone elsewhere: also the payment or the deposits there, read by id first (one read each); a loan's
  later interest is synced again. Refused (`cannotTakeBack`) when the other goal or investment is closed or no longer holds the money.
- **Expenses already written:** each withdrawal is dated on the expense's own day (the day the goal held that much, if later —
  `dayItHad`), so the month and any bank reading since stay right; `inReading` when the last reading, that same day, holds the expense. What
  someone held left one card and the expense may be on another: the form asks whose money paid (`byCard`). Theirs → the withdrawal goes on
  the expense's card; the user's card → it comes back on the card it left, on the closing day. The expense itself is never edited.
- **Known:** deleting such a goal takes those records with it, and the two cards part again; the delete dialog says so, card by card (`goalDeletion`).
- Locked: the mirror (`goal`), changed only from the goal.
- Tests: `features/budget/useInvestments.test.tsx`, `firebase/firestore.test.ts`
  (deleteInvestmentGoal, deleteContribution, «a withdrawal and the expense it paid»), `goalSpending.test.ts` (one month on
  every screen), `goalHolding.test.ts`, `goalEnd.test.ts` and `goalEnd.edges.test.ts` (ending, opening again, bit by bit, deleting an expense), `goalElsewhere.test.ts` (every place: before, after, undone from each side), `ContributionWizard.test.tsx`.

### Goal paid by a friend ("covered")
- Docs, one batch (`createCoveredFunding`, `firestore.ts`): `investmentContributions`
  (`coveredBy`, `debtId`, no mirror), `debts` (`direction "owed_by_me"`, `forGoalId`,
  `coveredExpenseId`, `accountId: ""`), `transactions` expense (what was bought). Built by
  `coveredFundingVars` (`features/budget/coveredFunding.ts`), from the goal wizard or the
  debt form. Ids fixed up front (`useCoveredFunding`); the contribution, the expense AND the
  debt are put in their lists on screen at once, under the
  mutation key `coveredFundingKey`.
- The debt's loan record `debt_<debtId>` on the main account goes in the same batch and cancels the expense there — no card moves.
- Edit: `editCoveredDebt` — debt + contribution + expense in one batch, each read first with
  `stillThere` (`firestore.ts`); the plan from `coveredEdit` (`coveredLink.ts`).
- Deleting the goal — two answers per LOAN (`GoalDeleteModal`, choice tiles,
  nothing pre-picked):
  - «Του τα χρωστάω ακόμα» — debt, expense and loan record stay; the deposit goes with the goal
    (the debt keeps `forGoalId` to a goal that is gone).
  - «Δεν του χρωστάω τίποτα — σβήσ' τα» (cancelled & refunded, or typed by mistake) — as if it
    never happened: the debt, its expense, its deposit and its cash records (`debt_<id>` …)
    deleted IN THE SAME BATCH as the goal (`deleteInvestmentGoal` with
    `erase: CoveredErase[]`, read by `coveredErasure`, `firestore.ts`). Spendable and every card
    are unchanged by it (the expense and its loan record cancelled on the main account);
    «Χρωστάς» drops by the debt; the month's spending drops by the expense.
  - A loan already partly repaid is not asked: it stays, and the dialog says how much was paid
    back and what is left (erasing it would delete repayments that moved a card — delete them
    on «Χρέη» first if they were a mistake). Settled / let-go loans: a note, nothing asked.
  - Which loans: by their stored links (`goalLoans`, `features/budget/goalLoans.ts`) — the
    `debtId`s the goal's deposits carry + debts with `forGoalId` = the goal — never by what
    the device holds. `useGoalLoans` waits for the debts list and for any covered-funding save
    in flight, then reads from the server by id only the linked debts the list lacks
    (`getDebtsByIds`: 1 read + 1 repayment query each). Asked per loan, so the same person's
    two loans can end differently; the question names the day when a person has two.
  - The erase reads from the server, per loan: the debt (1), its repayments (`userId + debtId`,
    ≥1), its cash records (`transactions` `userId + debtId`, ≥1), its expense (1) — ~4 reads a
    loan. Only documents that are there are named (production refuses a missing delete). A loan
    deleted from «Χρέη» meanwhile is skipped; one with repayments on the server throws
    `CoveredRepaidError` (nothing written; the page re-reads the debts and says so); a debt of
    another goal throws. Each loan's records go whole in one batch (`commitDeleteGroups`,
    ≤ 450), the goal last. One log write a batch. Cost per erased loan: ~4 reads, 3 deletes.
  - Older debts with `forgiven.refund` still show «Ακυρώθηκε» on «Χρέη»; nothing writes it.
- Delete: `deleteDebt` with `covered`: the deposit and the expense go in the debt's own batch, if they are still there.
- Locked: the expense (`covered`; payee locked when the debt does not name it — older debts
  found it by figures, `coveredExpenses` in `coveredLink.ts`).
- Tests: `goalLoans.test.ts`, `useGoalLoans.test.tsx`, `components/GoalDeleteModal.test.tsx`
  (several loans), `firebase/firestore.test.ts` («a goal someone paid for, deleted with its
  loans (2+ loans)» — strict deletes, figures by hand), `coveredLink.test.ts`,
  `useCoveredLink.test.tsx`, `coveredDebt.demo.test.ts`, `features/debts/AddDebtModal.goal.test.tsx`.

### Debts and repayments → their cash
- Docs: `debts`, `debtPayments`, and DERIVED `transactions` with fixed ids
  `debt_<debtId>` (loan, `debtPart "loan"`), `debtpay_<paymentId>` (principal),
  `debtint_<paymentId>` (interest) — only when the debt/repayment names a card
  (`accountId`, `""` = main). Loan + principal are transfers; interest is spending/income.
  (`features/debts/debtCash.ts`)
- **One batch**: a save carries its cash with it (`cashFor` → `commitWithDebtCash`, `firestore.ts`): `set` only the
  records the save adds or changes (`changedCash`), so a list another device has changed since writes nothing over it. All or none:
  the app closed right after, even offline, leaves neither without the other. What the save takes away (`existed` ids only)
  goes in a second batch queued with it: a record already gone elsewhere is refused there, without taking the save along. A repayment
  and those deletes also touch the debt's `updatedAt` (`onlyWith`, one write; a correction names the repayment too): with it
  gone they are refused whole. Then `useDebtRefresh().sync` re-reads the debts and writes (`syncDebtCash`) only what the debt, as the
  server holds it, says otherwise: interest another device's repayment changed, or the money of one deleted there or refused. `existed` = the ids on the cached list, corrected by what `preview` noted (`onServerOf`): the save edits
  the screen first, so a record it took off is still on the server and one it put there is not yet. With the transactions not
  loaded the save goes alone, the cash follows in `sync`, and the server is asked what is there (one read an id). A failure of that later write is a warning toast (`debts.moneyLater`), healed
  by `useHealDebtCash` (`debtCashDrift`) once per Debts visit (`useDebts.ts`, `DebtsPage.tsx`) — never a record marked `debtKept`.
- Delete an OPEN debt (Ενέργειες on its page, typed by mistake): `deleteDebt` reads the debt, its repayments and its cash from the server
  (`userId + debtId`, so another device's too) and deletes them in one batch, but for money marked `debtKept`; a covered one's deposit and
  expense go with it. Over 450 documents: a repayment with its money at a time, the debt last. The lists follow with no read.
- Delete a repayment: `deleteDebtPayment` — it, its cash and the later interest worked out again, in one batch (`cashWithout`).
- **Delete CLOSED debts («Αρχείο», one or many: the money is kept, no choice)**:
  `deleteClosedDebts(userId, debtIds)` (`firestore.ts`; hook `useDeleteClosedDebts`, run once by the ids, returned to
  `answerOrLetGo` — 7 s let-go, rows pending, one toast with the count, a second «already deleted elsewhere» one if any were
  skipped). Reads from the server per debt: the debt (1), its repayments, its cash records (`transactions`) and its goal
  deposit (`investmentContributions`), each `userId + debtId` (automatic indexes) — ~4 reads a debt. A debt not there is
  skipped and nothing of it named. Writes per debt, together in one batch (≤ 450 a batch; a debt bigger than a batch goes
  alone in several, the debt doc last): delete the repayments and the debt; UPDATE each cash record `debtKept: true` (and
  `updatedAt`); UPDATE a friend's goal deposit to drop `debtId` (the deposit stays with the goal). The covered expense is not
  touched. One log write a batch. Every document is still one write — the batch saves round trips,
  not writes. Nothing a card or a total adds up to moves: the cash keeps `debtId`/`debtPart` (`isDebtTransfer` counts it the
  same); `recordLock` leaves a `debtKept` record free (an ordinary, editable one); `debtCashDrift` / `useHealDebtCash`
  never rewrite or remove one. The confirmation says how many debts and repayment records go and how many money records stay
  (`closedDeletePlan`, from the device). Tests: `firebase/firestore.test.ts` («deleteClosedDebts»: 3 of 5, balances per card by
  hand before = after, kept marks, unlinked deposit, one log write, skipped, 450 chunking, oversize debt), `debtCash.test.ts`
  (heal leaves kept money), `transactions/linkedRecords.test.ts` (no lock), `debtSides.test.ts` (`closedDeletePlan`),
  `DebtsPage.overview.test.tsx`.
- Locked: every cash record (`debt`), changed on «Χρέη & δάνεια».
- Bank-reading gap records may create debts / repayments / their cash in ONE batch
  (`saveGapRecords`, `firestore.ts`), and so does one payment over many debts.
- **One payment over many debts** (`PayManyWizard`, `payMany.ts`): only `owed_by_me`, open, with no interest (`payableTogether`),
  two or more with the same person. `splitPayment` fills the smallest remaining first (same amount: the older first); more than
  they need is refused. `payManyWrites` makes an ordinary repayment + its `debtpay_` row (`repaymentCash`) for each debt that got
  money, saved by `useSaveGapRecords`: 3 writes a debt (`onlyWith`), no reads before, then the debts' changes. Nothing ties them together
  afterwards: each is corrected or deleted alone.
- Tests: `features/debts/payMany.test.ts`, `useDebts.test.tsx` (the batch, refusal, against one by one, undo of one),
  `debtsTwoDevices.test.tsx` and `firebase/offlineSaves.test.tsx` (another device, the app closed, no connection),
  `features/debts/debtCash.test.ts`, `firebase/firestore.test.ts` (syncDebtCash),
  `debtsUtils.test.ts`, `features/accounts/gapRecords.test.ts`, `firebase/syncEveryList.test.ts`.

### Banks & cash on the Overview «Περιουσία» (read-only)
- «Από τι αποτελείται» = `positionParts` (`overview/overviewTabs.ts`): «Τράπεζες & μετρητά» = `projectedTotal`
  (the Banks page total, Σ `expectedByAccount`), «Από αυτά, στους στόχους» = −`goalHeldTotal`, then owed to me /
  owed by me; net = banks − goals in banks + owed to me − owed by me = the money card's balance + owed to me −
  owed by me. Investments and goal money handed to someone (`heldBy`) are listed beside the net, not in it.
  Before the first reading: one line, the records' sum. The series' running month counts every record, a
  future-dated one too, as `currentBalance` does (`netWorthSeries`). Tests: `overviewTabs.position.test.ts`.

### Records of a deleted card
- Deleting a card (`AccountsPage`, `DeleteAccountModal`) writes the user doc: the card leaves `money-accounts` (`accountsWithout`) and
  every check-in (`withoutAccount`). Its transactions, debts and closings keep the `accountId`, except goal money kept in it:
- **Goal money kept in it is placed first** (`placeGoals`, `features/budget/goalPlacing.ts` → `placeGoalMoney`, `firestore.ts`), goal by goal;
  only when that is written does the card go, so a refusal leaves both as they were. On card X → the goal's in-bank records there (mirrors and
  contributions, withdrawals too) take X's `accountId`: their `realDelta` is 0, so only `goalHeldByAccount` / `freeByAccount` change. «Δεν τα έχω» → one
  withdrawal of the amount, today, on the deleted card, with its mirror and no expense. `heldBy` money and expenses the goal paid keep their card;
  an old pair known by its card is tied for good (`tieToWrite`). Asked: open goals with money there by `goalCardOf`, so for the main card also
  records that name none or a card deleted earlier. Other cards gave out more than they kept → what is left of the goal is all here.
- Cost: reads every record of the goals asked (two queries each), online only, one batch (450+ writes: more, and running it again finishes).
- One test, `ofDeletedCard` (`shared/utils/balance.ts`): names a card that is not among the ones there are. `accountOf` gives
  no account for it (`""` / absent is still the main one). Each reading carries the cards there are (`CheckInReading.cards`)
  and hands them to its anchor (`OpeningBalance.cards`), so `projectedTotal`, `currentBalance`, `netWorthSeries`, the gaps and
  `expectedByAccount` leave out the same records and Σ cards = total = to spend + in goals.
- **Goal money still on a deleted card** (`goalInBank`; cards deleted before the question, ended goals opened again, the last card deleted): the goal
  still has it, so it stays in `goalHeldTotal`, is held out of «to spend», and counts on the main card's goal money (`goalCardOf`).
- With no cards left at all, nothing is left out: the balance is what every record adds up to.
- Edits: `chosenAccount` / `accountMissing` take the stored card and keep it when it is deleted; `adjustCheckInsForEdit` then
  touches no reading. Its name anywhere: `storedCardName`.
- Tests: `features/accounts/deletedCard.test.ts` (figures), `deletedCard.forms.test.tsx` (corrections), `features/budget/goalPlacing.test.ts`
  (goal money, on the real writer), `AccountsPage.test.tsx` and `DeleteAccountModal.test.tsx` (the question, a refused write).

### Bill payments
- Docs: `billPayments` (`transactionId`) + `transactions` expense (`billId`), one batch
  (`markBillPaid`, `firestore.ts`; hook `useMarkBillPaid`, `useBills.ts`).
- Settled outside the app: `markBillPeriodsSettled` — payments only, no expense, bulk, online
  only (`firestore.ts`).
- **A clearing bill** («εκκαθαριστικός»): ONE final figure for several unpaid
  periods. `markBillCleared` writes, in one batch, the expense, ONE payment with the whole amount on
  the LATEST period (`covers` = the other rows' ids), a 0-row per other period (`coveredBy` = the
  clearing) and, for a final bill, `pause: { from: <this month> }`. One expense ↔ one payment, so an
  edit of the expense from Transactions changes only the clearing row (never the 0-rows). Undo
  (`unmarkBillPaid`) and deleting the expense (`deleteTransaction`) take the covered rows too —
  from the device's copy (`covers`), or for `deleteTransaction` off the payment it reads anyway, each `stillThere`; a payment that
  could not be read, with its rows unknown, stops the delete. Averages and the
  «usually» range read a clearing as its equal share per period and skip the 0-rows
  (`perPeriodShare`, `averagePaidAmount`, `paidAmountRange`). Hook `useClearBill`, form
  `ClearBillModal`, offered from the bill sheet and from the pay form when 2+ months are owed;
  not for bills split into instalments (`clearablePeriods`). What a period in instalments still asks for, part by part and never more than it owes in
  total, is `unpaidParts` (`bills/logic/payments.ts`): the month's forecast, the late list, the planner and the coverage all read it; tests `instalmentEdges.test.ts`. Tests: `bills/clearing.test.ts`,
  `bills/ClearBillModal.test.tsx`, `demo/demoSafety.test.ts` («a clearing bill, in memory»).
- **Many periods paid at once** (`[bill:prepay]`): the same write and the same undo as a clearing (`markBillCleared` through
  `useClearBill`), with `together: true` on every row — n periods = n + 1 documents, one batch, no read. The mark changes how
  the rows are READ: a clearing leaves its other periods at 0, here every period counts its equal share of the
  amount (`periodPaidAmount`; the cents left over on the latest one), in what is paid this period, the month's forecast, what is still owed
  and `coverageForMonths`. Transactions, statistics, budgets and balances read the ONE expense, whole, on its day.
  `paidRun` = how far the bill is paid without a gap (a pause is passed over): `paidThrough`, `paidAheadCount`, the next due
  date. A covered period has no money of its own, so it is undone, corrected and opened through `mainPayment`. Form `MarkPaidModal` (its
  step `PeriodPicks`; which periods and ready lengths: `payPeriods.ts`; their names: `billPeriodText.ts`), not for bills in
  instalments. One period alone is an ordinary `markBillPaid`. Tests: `bills/prepay.test.ts`, `payPeriods.test.ts`,
  `payAhead.test.tsx`, `BillsPage.prepaid.test.tsx`, `useBills.test.tsx`, `firebase/firestore.test.ts`.
- Edit from Bills: `updateBillPayment` — payment + expense (only if `stillThere`) in one
  batch. Edit from Transactions: `updateTransaction` with a `BillPaymentLink` updates the
  payment's amount/paidDate in the same batch (`firestore.ts`).
- Undo: `unmarkBillPaid` — payment + expense (if there). Delete expense from Transactions:
  `deleteTransaction` takes the payment too (looked up by `transactionId`, or `stillThere`).
- Delete bill: payments go (queried from the server), the bill LAST; their **expenses stay**
  as real spending with a dangling `billId` (`deleteBill`, `firestore.ts`).
- Not locked on Transactions: a bill expense is editable there and carries its payment along.
- The count «N to pay» (menu badge, phone menu dot, «Πληρωμές» tab, Overview «Εκκρεμή») is ONE rule,
  `billsNeedingAttention` (late, due within 7 days, or its day come and still inside its grace days; a paid one for its next payment too unless weekly: `billAsks`), on the ONE cached bills list, on the ONE
  day `useToday()` — `useBillsNeedingAttention` for the menu, the same call in `BillsPage`. A payment patches
  that list (`editPayments` → `computeBillStatus`), so every count drops at once, no read.
- Tests: `features/bills/useBills.test.tsx`, `transactions/hooks/useTransactions.test.tsx`
  ("a bill's expense"), `firebase/firestore.test.ts` (deleteBill, "a bill payment whose
  expense is gone", updateTransaction, deleteTransaction).

### Business closing → personal transaction
- Businesses (name, income lines, expense lines) live on the user doc (`businesses`,
  `useBusinesses`), written by `BusinessWizard` through `useWorkspaceSetting` — zero reads,
  one debounced write. A rename touches no closing (lines are named by id).
- Docs, one batch (`saveClosing`, `src/firebase/business.ts`): `businessEntries`
  (`linkedTransactionId`) + `transactions` (`businessEntryId`, `businessId`): an income of the
  profit, or an expense of a loss; none when profit = 0. Built by `personalRecord`
  (`features/business/businessSummary.ts`): `categoryId` = `BUSINESS_CATEGORY_ID` (virtual,
  «🏪 Δουλειά»), description «Κέρδος · <business>» / «Ζημιά · <business>»; `saveClosing`
  forces the category and `businessId` again. No `categories` document is ever written.
- Edit: the previous record is read (`stillThere`): there → updated (type may flip, business
  and description follow the closing); gone → re-`set` under its id (`recreated`); no longer
  wanted → deleted only if there.
- Delete a closing: `deleteClosing` — entry + record (if there) in one batch, one log write.
- Delete a business: `deleteBusinessRecords` — `userId == + businessId ==` read FROM THE SERVER
  on both `businessEntries` and `transactions` (only existing docs are named), each closing in
  the same batch as its record, ≤ 450 deletes a batch, one log write (also on a part-way failure,
  for what did go; the error carries `deleted`). Then `useDeleteBusiness` removes the business
  from the user doc LAST. The confirmation's counts come from the closings on the device
  (`businessReach`), no read. Cost: N + M reads, N + M deletes, 1 log write, 1 user-doc write.
- Taking a line off a business: no closing is rewritten; a line closings name stays as
  `removed: true` (`buildBusiness`, `features/business/businessEdit.ts`).
- Hooks: `useSaveClosing` / `useDeleteClosing` / `useDeleteBusiness`
  (`features/business/useBusiness.ts`), forms `ClosingWizard.tsx`, `BusinessWizard.tsx`.
- Locked: the personal record (`business`), changed only on «Δουλειά».
- Tests: `firebase/business.test.ts` (strict-delete rules simulated, cascade chunks and
  part-way failure), `firebase/syncBusiness.test.ts`, `features/business/businessSummary.test.ts`,
  `businessEdit.test.ts`, `businessRecord.test.ts` (category display, counted once),
  `demo/fixtures.test.ts`.

### Incomes «Ήρθε»
- Income definitions live on the user doc (`workspace.incomes`); «Ήρθε» writes one
  `transactions` income with `incomeId` + `incomeDue` (`arrivalTransaction`,
  `useRecordArrival`, `features/incomes/useIncomes.ts`).
  One document: a word already kept about the time («όχι ακόμα», a moved day) stays, and the record outweighs it.
- Undo (`useUndoArrival` → `undoArrival`, `firebase/firestore.ts`): the records still there and the word «ήρθε» about the time go in
  ONE batch, off the screen at once and back together if refused. The word is deleted by its own path
  (`workspace.planner-occurrences.<key>`), so the user's document is not read and what another device said of other times stays; one read
  per record (`stillThere`). Online only. The `ConfirmSheet` stays locked until the answer; a refusal toasts. A time come by a word alone:
  an ordinary workspace change.
- Not locked: deleting the transaction takes the «Ήρθε» back everywhere.
- Tests: `features/incomes/undoArrival.test.tsx` (refused, app closed, offline, two devices), `IncomesPage.test.tsx`, `useSalaryIncome.test.tsx`.

### Names: payee rename, category merge
- `renamePayeeEverywhere`, `mergeCategoriesEverywhere` (`src/firebase/names.ts`; a category deleted with records in it too): update every
  record id held on the device (a category's goals too), ≤ 450 per batch, the user doc / dropped categories LAST.
  Bulk/delete → online only. Tests: `firebase/names.test.ts`.

## Demo mode — zero Firebase calls

- Unknown devices start in the demo (`startsInDemo`, `src/demo/demoMode.ts`; never on
  `/login`, `/register`, `/terms`, `/privacy`). Decided once per page load. A deliberate sign-out
  makes the device unknown again (`rememberSignedOut`) until the next sign-in.
- Every Firestore function comes from `src/firebase/firestoreApi.ts`, which routes to
  `src/demo/memoryFirestore.ts` in the demo — so `firestore.ts` runs unchanged on an in-memory
  map. `config.ts` hands out throwing stand-ins for Auth/Firestore in the demo.
- Seeded by `seedDemo` (`src/demo/demoSession.ts`) from `demoData` / `demoCollections`
  (`src/demo/fixtures.ts`), built through the app's own writers' shapes (period keys,
  `transferRecords`, `debtCashRecords`, `coveredFundingVars`, `personalMove`). Language
  change reseeds; refresh starts over.
- Nothing persists: `localStore` and the workspace cache are no-ops / in-memory in the demo;
  `readMeter` counts nothing.
- The in-memory store is more forgiving than production: deleting a missing doc succeeds and
  there are no rules — never use the demo to rule out the batch trap.
- **Every new collection or field needs fixtures in `src/demo/fixtures.ts`**;
  `fixtures.test.ts` keeps the figures consistent. Guards: `demoSafety.test.ts` (no real SDK
  call), `demoIsolation.test.tsx`, `memoryFirestore.test.ts`.
- Every new Firestore call must go through `firestoreApi.ts`, never `firebase/firestore`
  directly.
