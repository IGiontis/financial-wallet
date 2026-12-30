# Components — the registry: "need X → use Y at path Z, not W"

Before building any UI, find the need here. If nothing fits, ask — then add the new piece here in the same change.
Paths are the truth; if this file and the code disagree, the code wins — fix this file.

Rules (what a page must look like, and why) are not repeated here: `.claude/rules/ui.md` (the
rules), `docs/DECISIONS.md` (the owner's reasons), `CLAUDE.md`. Data paths: `.claude/rules/firestore.md`.
Each entry: `path` — what it is — when to use it — (not / instead of).
**See them all**: `/kit` on a development server, in every colourway, theme and width. A new shared piece is drawn there (`src/features/kit/`) or named in its `leftOut.ts`.

## Page frame & header

- `src/shared/components/PageShell.tsx` — the box every routed page sits in: one width, one padding;
  `narrow` for a form or reading column. Every page, loading state included (`PageShell.test.ts` checks the router).
  It also publishes `--page-bleed-x` / `--page-bleed-top` — how far it holds the page off the content area's
  edges — which only `PageHeader`'s band reads to pull itself out; on `.form-page` (the shell as a rounded
  surface card) both are 0, so the band keeps to the card. Styles: `src/shared/css/PageShell.module.css`.
- `src/shared/components/PageHeader.tsx` — **THE header of every page** (owner, 2026-11-24, «option Β»;
  it was a soft card from 2026-11-19, «option Α»): one full-bleed BAND on the page's `--surface`, flush
  against the top bar — no radius, no shadow, nothing above it, edge to edge across the content area, one
  hairline (`--border-soft`) as its bottom edge — holding, in one row, the square icon-only «+»
  (`addLabel` + `onAdd`, optional, `addDisabled` greys it), the `h1.h5` `title`, the one-line `subtitle`
  (optional) and an `actions` slot on the right (optional) — plus `backTo` / `backLabel`, the «‹ Πίσω»
  link a record page needs; and, as `children` at the band's FOOT, the page's ONE row of tabs/selectors
  (`PageTabs`, a `ViewSwitch`, a `DensitySwitch`, a `GoalPickMenu`). A control's own
  bottom margin is taken back in here, so the band's padding is the gap. Not sticky, and it never re-adds
  `env(safe-area-inset-top)` (the top bar paints the notch). Phone-first: the «+» keeps its 44px, the
  title wraps (never truncates), the actions drop to their own line before anything is squeezed.
  Reference: `DebtsPage`, `OverviewPage`, `DebtPersonPage` (the back link). Styles:
  `src/shared/css/PageHeader.module.css`. Tests: `PageHeader.test.tsx`, `pageHeader.convention.test.ts`
  (every routed page of the signed-in app draws its header with it, and the band stays a band).
  Never a header of a page's own.
- `src/shared/components/AddButton.tsx` — `AddButton` (the square icon-only «+», `label` = aria/title,
  `small` in a row of small buttons). `PageHeader` draws the one in a page's header; use `AddButton`
  directly only elsewhere (an empty state, a card's own add). Never a text «+ Κάτι» button. `icon` = the page's
  section icon, worn with a small «+» badge (`src/shared/css/AddButton.module.css`, R18); `PageHeader` finds it from
  the address itself (`pageIconFor`), so a page passes nothing. `group` = the page's menu group: its colour instead of
  the brand's (`.grouped`, `--add-group-*`); `PageHeader` finds it too (`pageGroupFor`, `PAGE_GROUPS` in
  `src/shared/utils/pageIcons.ts`), and the floating «+» fills itself with it.
- `src/shared/components/MonthRunGrid.tsx` — twelve months in a grid and a run of them in two taps (first starts, second
  ends, the months between lit); `single` (one month), `lastMonth`, `hint`. The statement's period and a planner line's
  «one month every year». **`MonthPicks`** in the same file: the twelve months, each tap on or off (R76) — a planner
  line's «Κάποιους μήνες · κάθε χρόνο» and a bill's or an income's yearly pause. Styles `src/shared/css/MonthRunGrid.module.css`.
- `src/features/bills/PeriodPicks.tsx` — boxes to tap for a bill's own periods (months of a year, years, weeks of a month), each
  with its state (paid, late, paused), ready lengths above them, ‹ page › and «all of 2027»; `options` (`payablePeriods`), `chosen`,
  `onChange`. Real dated periods, not «every January» — that is `MonthPicks`.
- `src/shared/css/LengthPills.module.css` — a row of ready lengths («3 μήνες · 6 μήνες · 1 χρόνος»): `.row` > `.pill` (+ `.on`).
  The planner's `HorizonPicker` and `PeriodPicks`.
- `src/shared/utils/pageIcons.ts` — `PAGE_ICONS` (each section's icon, the ONE table the menu `Sidebar` draws from)
  and `pageIconFor(pathname)` (longest section the address is in). Used by `PageHeader`'s «+» and the floating
  «+»'s menu (`AddFab`). A new section gets its icon here, never one of its own in the menu.
- `src/features/budget/components/GoalsWorkbench.tsx` — the Goals/Investments page frame (`PageHeader` with
  `addLabel`/`onAdd` and `PageTabs` inside it, overview/cards/list, `empty`). Use for another goal-like screen.
- `src/shared/hooks/usePageAdd.ts` — `usePageAdd(label, onAdd)`: tell the floating «+»
  (`src/features/layout/AddFab.tsx`) what this page adds; same words as the page's `AddButton`. With one
  registered, the «+» opens a menu «Τι θες να προσθέσεις;» — this label first, then «Νέα συναλλαγή» (R47). A page that is itself a form has no «+» (`FORM_PAGES` in `AddFab`).
  `src/shared/components/PageAddProvider.tsx` provides it (app shell only).
- `src/shared/hooks/useDataReady.ts` — `useDataReady()`: the account's records, categories and user document have
  all answered (R51). Worked out once by `src/shared/components/DataReadyProvider.tsx` in `MainLayout` (no read of
  its own); `true` outside the shell. Every action on the account's data is shut until it is — `PageHeader`'s «+»,
  `AddFab`, the Topbar's account menu, `ResetDataSection`, deleting the account. A new one reads it too.
- `index.css .stat-head` — a card's/section's title over its figure (hairline under). Not a hand-styled `h6`.
  Where the hairline and the stacked layout don't fit (a title beside its figure, a card many to a grid), take the
  SIZES and nothing else: `--stat-label-size` / `--stat-label-weight`, or `--stat-card-title-size` for a card in a
  grid (`GoalCard` `.bandName`, Analytics' `.cardTitle`, Overview's `Panel`). Never a small bold line
  (`.claude/rules/ui.md` 12).
- `src/shared/components/ChartZoom.tsx` — `ZoomButton` (in a chart card header) + `ZoomModal` (end of
  tree): "see it bigger" for any chart. Styles: `src/shared/css/ChartZoom.module.css`.

## Tabs & in-page views

- `src/shared/components/HeroCard.tsx` (+ `src/shared/css/HeroCard.module.css`) — a page's ONE hero (the kit sheet): `label`,
  `value`, `percent` (a bar), a word at each end under it, `action` (a link beside the label), `children`: `HeroLines` (what the figure is made of), `HeroNote`. Its
  gradient (`--hero-dark` → `--hero-light`, `--on-hero` ≥ 8:1 on both) is the page's by itself: `--hero-plan-*`, `--hero-holdings-*` by `data-shell-group`, elsewhere the
  colourway's ([hero:pages]); with `tone` the green / red one (`--hero-income-*`, `--hero-expense-*`). `HeroSkeleton` while loading (its real `label`, `bar`, `note`, `lines`). Never two on a page, no buttons on it. Overview, Banks,
  Goals' overview, the inside of a debt.
- `src/shared/components/MoneyTile.tsx` — THE figure tile, on every page ([tiles:money]): `label`, `value`, `sub`, `tone` (`income` / `expense` → wash + edge, none
  → white; a net: `toneOfNet`, `utils/tone.ts`), `ink` (a state colours the figure alone), `icon` top right or `corner` (an eye), `to` / `onOpen` (the whole tile
  opens, with a «›»), `pending` (`bars`: which lines it will have), `children` (`MoneyTileRows`, a small chart). `MoneyTiles` is their row (`narrow`: beside a side column, four across only from 1200px), `MoneyTilesSkeleton` the row loading, a place per tile under its own name (`tiles`). Styles: `src/shared/css/MoneyTile.module.css`.
- `src/shared/components/ChoiceSlides.tsx` — mounted once in `MainLayout`: every choice group in a page or a dialog
  (`Segmented.module.css` `.group`, `ViewSwitch` `.switch`) slides its chosen mark to the new option (R65, owner
  2026-12-15: «θέλουν animation … σε όλα αυτά»). It finds the groups itself — a new group needs no code; one
  `.active`/`.on` → `data-slide` and `--slide-*` on the group, drawn by its `::before`; several chosen (or a two-way
  owe/lend question) → no mark, the colours fade. «Κινούμενα εφέ: Όχι» stills it.
- `src/shared/components/TopbarTitle.tsx` — the page's title in the top bar (R72, owner's «Α», 2026-12-15): signed in,
  `PageHeader` draws its `title` there — plain words in the shell's lettering after a breathing «live» dot in the group's `--nav-group-*`, no icon — and keeps its `h1` visually hidden
  for screen readers. `TopbarTitleSlot` (context) is the bar's place, set by
  `MainLayout`; absent in the demo (its bar is full) and outside the layout, where the title stays in the band.
  With it, `PageHeader` draws a slim band (R73): the page's icon (`pageIconFor`, a mark) and the subtitle left; right
  `actions`/back, the tabs, then the add as a round «+» (`AddRound`; `addInTabs` when the tabs already hold «Νέα» —
  Transactions). On a phone only the tabs; no tabs → no band there.
- `src/shared/components/PageTabs.tsx` — THE page tabs, the one tab look on every page, always inside `PageHeader`
  (R61, owner's «Α», 2026-12-14): one rounded track, a dark pill in the page's menu-group colour
  (`--shell-<group>-day`, found from the address; the app's own shell where there is none) that slides to the
  chosen tab — across a section's pages too, since it remembers where the last page's pill stood. Every tab has an
  `icon`; the icons show only where the whole row fits with them, the words always. While the page is not known
  yet its place is held by `SkeletonTabs`. «Κινούμενα εφέ» off: it does not slide.
  Two modes, same markup:
  - state tabs — `base`, `label`, `tabs: {id,label,icon}[]`, `value`, `onChange`: a real tablist (arrows, Home/End,
    roving tabIndex, `data-view={id}` on each). Label the panel with `src/shared/utils/pageTabIds.ts`
    (`pageTabIds(base, tab)` → `{tab, panel}`). Keep the tab in `?tab=`. Reference: `BusinessPage`,
    `GoalsWorkbench`, `OverviewPage`; `SettingsPage` (each tab its own route, `onChange` navigates).
  - link tabs — `label`, `links: {to,label,icon,badge?,badgeTone?,badgeLabel?}[]`: child routes as tabs (`NavLink end`),
    a count beside a tab's word. `AddRound` (same file): a header's add beside the tabs — a round «+» in the group colour, its words as name and hover title (R73 «Γ»). Used by `features/layout/SectionTabs.tsx` — `<SectionTabs section="bills" |
    "incomes" | "transactions" | "planner" | "calendar" />` in a page's `PageHeader`: the section's pages as the header's
    tabs (owner, 2026-12-04), with the due / waiting counts on «Πληρωμές» / «Εισπράξεις».
  Optional `data-tour` for the guided tour. Styles: `src/shared/css/PageTabs.module.css`.
- `src/shared/hooks/usePageTab.ts` — `usePageTab(tabs, first, storageKey)` → `[tab, choose]`: the open tab in
  `?tab=` (replace, not push), remembered on the device for a visit with no `?tab=`; the address wins.
  Reference: `OverviewPage`, `BusinessPage`. (`useGoalTab` gives it the goal screens' tabs.) `openPageTab(…)`: the same answer without the hook, for the route loader.
  `readStored(key)`: one JSON value of the device. The tabs, first tab and key of each page: `src/shared/utils/pageTabLists.ts` (`PAGE_TABS`, `PAGE_VIEWS`).
- `src/shared/components/ViewSwitch.tsx` — 2–3 ways of laying out the SAME rows («Λίστα | Ημερολόγιο»):
  `label`, `options: {id,label,icon?,short?}[]`, `value`, `onChange`, `stackOnPhone`, `block`. Not page tabs.
  Styles: `src/shared/css/ViewSwitch.module.css`.
- `src/shared/components/DensitySwitch.tsx` + `src/shared/hooks/useDensity.ts` — «Απλό · Κανονικό · Αναλυτικό»: how much each
  row of a list says (simple = figure + one line; normal = + progress, dates, last event; detailed = + full history).
  `const [density, setDensity] = useDensity(pageKey)` (remembered per device, `density:<pageKey>`, anything else stored reads
  as the default `normal`) → `<DensitySwitch value={density} onChange={setDensity} />` (a `ViewSwitch` with these three words).
  Reference: `features/debts/DebtPersonPage.tsx`, `features/bills/BillsPage.tsx` (`useDensity("bills")`, beside the
  view switch: views left, density right from 992px, stacked on a phone; off «Λίστα» it keeps its room hidden —
  `visibility: hidden` + `inert` — so nothing shifts). Not page tabs.
- `src/features/bills/BillsPage.tsx` `BillStrip` / `BillStripCard` / `BillFootDay` + `src/features/bills/billStrip.ts` —
  the bills list: one card per bill (head = name + figure, the same at every density; inside, a line per date led
  by a pocket-calendar day block, red when late — every unpaid period on its own line — and a status icon
  ✓/!/⚠ with its label at its right; paid cards on `--paid-wash`), cards two side by side where each gets 22rem,
  more with the density. «Κανονικό» ends in a foot of two `BillFootDay` boxes — «Προηγούμενος» (the last
  payment's day, the paid green) and «Επόμενος» (the next due day, dashed and empty), each the same square
  date block with its figure under the word, «—» and the word when there is no such day.
  Feature-local: for another date-led list, lift it into `shared/` first rather than copy it.
- `src/features/settings/settingsTabs.ts` — Settings' tab ids/paths (`/settings/<id>`), drawn by `PageTabs`
  in `SettingsPage`.

## Forms & wizards

- `src/shared/components/formModal.ts` — `FORM_MODAL` (`{ backdrop: "static" }`): spread on every `<Modal>`
  that takes data. Read-only views keep closing on backdrop. Also **`moneyToneHead(tone)`** (`MoneyTone` =
  `"expense" | "income" | "goal" | "invest"`) — the class for a money dialog's HEADER band (rule 15a): red for money going out or
  owed by me, green for money coming in or owed to me; the BODY stays the plain surface so the red and green
  figures in it stay readable. `<ModalHeader className={moneyToneHead(borrowed ? "expense" : "income")} …>`;
  nothing passed = a plain header (a transfer, a bank reading, a confirmation). Colours: `styles/theme.css`
  «A money dialog's tone goes on its HEADER». Replaced the old body wash `.wash-expense`/`.wash-income`
  (index.css) — **never tint a dialog's body**.
- `src/shared/components/DialogFooter.tsx` — **THE footer of every dialog and wizard** (rule 15b). Left slot: `back`
  (Πίσω / Ακύρωση, a form or wizard) OR `remove` (`DeleteButton` with its word, a window that shows a record) — the types
  refuse both; `children` = the way forward. `main`: a record's one or two main buttons share the whole width, the rest are
  an `ActionList`. Equal heights, Back never wraps; on a phone the forward button takes the rest, the `UnchangedHint` stands
  above, and a delete that does not fit goes to a line of its own. Children go in bare (a fragment, never a `<div>`).
  `bare` + `className`: the same in a plain `<div>` for a wizard laid out as a PAGE (`TransactionWizard.module.css .pageFooter`;
  reference: `ClosingWizard` on `/business/new`). Styles: `src/shared/css/DialogFooter.module.css`. Never a
  `ModalFooter className="justify-content-between"` of a dialog's own.
- `src/shared/components/ActionList.tsx` — what can be done to a record, as rows in one bordered list in its window's body:
  `ActionRow` (`icon`, `label`, `line` = what it does; `disabled` + `reason`; `busy` + `busyLabel`; `end` = a mark in place of «›»; `expanded` + children for a
  field that opens under it), delete last as `<DeleteButton row />`. References: `GoalDetailsModal`, `BillDetailModal`,
  `DebtActionsSheet`. Styles: `src/shared/css/ActionList.module.css`.
- `src/shared/components/modalMotion.ts` — `MODAL_MS` (dialog fade, = `--motion-modal`) and
  `installModalMotion()` (installed once at startup), which also shakes a whole window pressed outside when it does not close there. Use `MODAL_MS` for anything timed to a dialog closing.
- `src/shared/components/dialogClickGuard.ts` — `installDialogClickGuard()` (once, App.tsx): for `CLICK_GUARD_MS`
  (500ms) after a dialog leaves the page, a press or click on anything that was already there is dropped, so the second
  click of a double-click on Delete/Save never opens the row now under the pointer (R12). A dialog that opens as
  another closes (view → its delete confirm) takes clicks at once. Nothing to add per dialog.
- `src/shared/components/steadyWindow.ts` — `useSteadyWindow(rail, step)`: the window of a wizard keeps its top and only grows
  ([wizard:height]); each step opens at its top. `WizardSteps` calls it — nothing to add per wizard; a window that
  goes from screen to screen without a rail puts `<SteadyScreens step={…} />` (`src/shared/components/SteadyScreens.tsx`) first inside its `<Modal>` (`DebtActionsSheet`). Styles: index.css, `[data-steady]`.
- `src/features/transactions/components/WizardSteps.tsx` — the numbered step rail: `steps`, `current`,
  `onGo`, `label?`, `open?`, `large?`; also exports `TypeBadge`. Every add/record/edit wizard.
  Reference: `AddTransactionModal`, `AddDebtModal`, `ClosingWizard`. **Every step shows its word at
  every width** (owner, 2026-11-24, rule 17): under 576px a rail of 4+ steps shrinks its dots and
  rail to make room (`.stepsMany`), and only a word that still does not fit is cut with «…» — the
  button's own name and its `title` keep it whole. **A step passed is a soft dot with ✓**, where you are is the full
  one with a halo, and the line from dot to dot fills as you go and empties as you go back; the dot it reaches turns
  when the line gets there (R60, `--step-travel` in `TransactionWizard.module.css`).
- `src/shared/components/FormCheck.tsx` (+ `src/shared/css/FormCheck.module.css`) — **«Έλεγχος», the last step of every form** ([form:check]): the form
  hands data, never markup. `icon, tint?, title, meta?, figure?, line?` (what the figure is, rule 15c) on top; `changes?` = «Τι αλλάζει»,
  edit only, from `changedAnswers(stored, current, answers)` (`src/shared/utils/changedAnswers.ts`, by the comparison of `useFormChanged`,
  so the list and Save agree); `warning?`; `rows` (`{ step, title, sub? }`, a tap goes back to its step via `onGo`; no `onGo` = only read back);
  `without?` = what was left empty, as it reads after «Χωρίς» (`check.no.notes`); children = `CheckLines` (`title?, lines, onGo?`: sums that add
  up, «Τι θα γίνει») and notes. **An answer that matters even as «Όχι»** (not active, no money moved) is a row, never part of the sentence.
  Per form: `BillCheck`, `IncomeCheck`, `GoalCheck`; the rest call it themselves. In tests: `src/test/formCheck.ts`.
  Not here: a change of name (`PayeeNameModal`, `CategoryMergeModal`: one old → new line), the transactions (below).
- `src/shared/components/RecordTop.tsx` (+ `src/shared/css/RecordTop.module.css`) — icon in a soft square, name, `meta`, main figure and its line: the top of `FormCheck` (`large`)
  and of `TransactionReviewBody`.
- `src/shared/css/Wizard.module.css` `.wizNote` — a quiet note inside a form.
- `src/features/transactions/components/TransactionReviewBody.tsx` — one transaction read back: icon, name, `meta` (the
  category), signed `amount` on top; `tied` (`Tied`: `title`, `why`, `to` + `state`, `tone`) = the coloured line to its bill, debt or
  goal; `facts` / `fuel` (`Fact[]`) = the boxes; `notes`; `foot`. Never a box for what the top says. Used by the details
  (`TransactionsViewModal`) and, through `TransactionReview`, by both wizards' review step.
- `src/shared/hooks/useArrivedId.ts` — `const [id, done] = useArrivedId("bill")`: the record a link asked this page to open
  (`<Link to="/bills" state={{ bill: id }}>`), once. Bills (`bill`), Goals and Investments (`goal`), Accounts (`account`) read it.
- `src/features/transactions/components/css/TransactionWizard.module.css` — the transaction wizard's
  page/step/type-card/saved-panel classes; shared by `MarkPaidModal`, `ContributionWizard`, `GoalDeleteModal`;
  the page and saved-panel classes are used by `ClosingWizard asPage` alone.
- `src/features/transactions/components/SavedCheck.tsx` — the drawn tick for a page wizard's "saved" panel (`ClosingWizard asPage`).
- `src/shared/hooks/useStepTried.ts` — `{ tried(step), mark(step), reset() }`: show a step's errors only after
  Next/Save was refused there. Not one global `submitted` flag.
- `src/shared/utils/typedBlur.ts` — `typedBlur(formik.handleBlur)`: a blur counts as touched only once
  something was typed (no red on open).
- `src/shared/utils/deliverFile.ts` — `deliverFile(blob, name, title, share?)` hands a made file over: the phone's share sheet, else a download
  (a NotAllowedError = ask for a fresh tap); `onPhone()` = a touch screen or the installed app. Statement and `useDownload`.
- `src/shared/utils/afterPress.ts` — `afterPress(then)`: what a field shows as it is left waits for the press that left it, or the line would push the
  pressed button away and lose the tap (`MoneyInput`).
- `src/shared/utils/validationMessage.ts` — `validationMessage(msg, t)`: render a Yup message stored as an
  i18n key (`"validation.maxChars|40"`).
- `src/shared/utils/cleanText.ts` — `cleanText` (multi-line), `cleanLine` (one line), `textKey` (compare key),
  `cleanTextFields(obj)`. `saveWithoutWaiting` already cleans; use these for anything saved another way.
- `src/shared/hooks/useFormChanged.ts` — **«No change, no Save»**, THE check every edit form makes:
  `const { unchanged } = useFormChanged(isEdit ? opened : undefined, current, normalize?)` → Save
  `disabled={… || unchanged}`, `if (unchanged) return` in the save handler, and `<UnchangedHint show={unchanged} />`
  straight before Save. `opened` = the record as the form shows it (formik: `formik.initialValues`); `undefined` for a
  new record (never «unchanged» — it is gated on its required answers). `normalize` picks the saved fields / maps
  a «no»-hidden answer away / `asNumber` a figure typed as text / `asSet` a list whose order means nothing.
  Every edit form uses it (`noChangeNoSave.test.ts` checks). Not formik's `dirty` (strict: «50» ≠ 50, «a » ≠ «a»).
- `src/shared/utils/sameValues.ts` — the comparison behind it: `sameValues(a, b)` (text trimmed + inner spaces
  folded, numbers as numbers incl. «50,00» vs 50, dates as local calendar days, ""/null/[]/{} = absent, lists by
  content in order, objects by fields), `asNumber`, `asSet`, `canonical`; and `sameAsStored(stored, update)` — the
  data layer's net (`useOnceMutation`'s `unchangedWhen`).
- `src/shared/components/UnchangedHint.tsx` — `UnchangedHint` (`show`, `className`): «Δεν άλλαξε τίποτα» / "Nothing
  has changed" beside a disabled Save (`common.nothingChanged`). Inline row editors put it under the row (`d-block`).
- `src/features/accounts/AccountPicker.tsx` — the "which card / cash" step (required, nothing preselected; a corrected record of a deleted card keeps it, and says so). A stored record's card in words, deleted ones included: `storedCardName` (`accountsUtils.ts`).
- `src/features/accounts/useEmptyCards.ts` + `EmptyCardsLine.tsx` — which places are grey where money leaves, and the line under them (inside
  `AccountPicker` already; the transfer's own cards use them directly). `replaces`: the corrected record; `BankCard disabled` is the look.
- `src/features/accounts/useSpendCheck.ts` + `SpendNote.tsx` — «can the account give it?» under every amount that takes money out
  (rule 22): `useSpendCheck(accountId, amountInBase, { day, replaces })` (`replaces`: the record corrected, an income's money taken off) → `blocked` for Next/Save, `<SpendNote check onLeave>` for the words (`onLeave` closes the dialog).
- `cardMoveLine` + `countedByReading` (`accountsUtils.ts`) — a card before → after on a form's check, or «δεν αλλάζει» and why where the last reading holds it already.
- `src/features/accounts/SpendRefusal.tsx` — the red box of a refused amount: its words (children), «Πήγαινε στην κάρτα ›» and the question before
  it leaves (`SpendNote` draws it; the goal wizard passes its own `way`). Opens `/accounts` with the update on that account (`useArrivedId`).
- `src/features/accounts/BankCard.tsx` — one account drawn: a bank card, or a leather wallet for cash (`kind`); `compact` for a row of
  several. `CashIcon.tsx` = the small wallet beside cash's name in a list or a choice; never an emoji. Colours: `--wallet-*`.
- `src/features/accounts/ReviewCard.tsx` — the chosen card on the review step, optional before → after `delta`.
  On the transaction wizards it goes in `TransactionReviewBody`'s `lead` slot (under the subtitle, before the
  amount): the review lists the card before the amount, as the steps ask them (WHERE before HOW MUCH).
- `src/features/categories/CategoryPicker.tsx` — the category step grid (`value`, `type`, `onChange`,
  `manage: "create" | "link" | "tile"`, `frequent`; `topTitle` = another heading over those, `other` = an answer that is no category). `frequent` = ids from `frequentCategoryIds`
  (`frequentCategories.ts`: hand-written records of the last 3 months, used ≥ 2 times, 6 at most): «Συχνές» first,
  a line «Όλες · Α–Ω», the rest — none twice; searching shows one list, those first (R46). Every caller passes it.
- `src/features/categories/CategoryMultiPicker.tsx` — the same cards, several at once (`selected`, `onToggle`,
  `takenBy`, `ownerId`, `label`): a ✓ on a chosen card, the search box, another limit's categories last, faded and
  dashed with its name, not pressable. A limit's categories (`EntryEditor`).
- `src/features/transactions/components/PayeeInput.tsx` — a name field with suggestions (payees: `usePayees().payees`, every name used, most used first)
  (payees, or other lists via `wording`); `MatchedName` highlights the match. Reused by debts, goals, names.

## Choices (yes/no, one-of-many, period pickers)

- `src/shared/components/YesNoChoice.tsx` — a yes/no question as two tiles: `question`, `value`
  (`undefined` = unanswered), `onChange`, `children` (shown on «Ναι»), `whenNo`, `required`, `hideQuestion`.
  A new record passes `true` (starts on «Ναι») unless «Ναι» takes money from a card or erases records —
  the inventory is in `docs/DECISIONS.md`. Never a switch in a form. Styles: `src/shared/components/css/YesNoChoice.module.css`.
- `src/shared/components/ChoiceTiles.tsx` — answers one under the other, each a tile with icon, name, a line of what it means and an
  amount at its end: `onOpen` goes to the next question at once, `value` + `onPick` marks one, `values` + `onPick` any number.
  `compact`: small tiles side by side, for answers that are only a name (`DeleteAccountModal`); `required` for the group's `aria-required`.
  `sideHint` (`sideTone: "income"` in green): under the amount, what it does — «Κλείνει», «Μένουν 550,00 €» (`PayManyWizard`).
  Styles: `src/shared/components/css/ChoiceTiles.module.css`. Reference: `GoalEndModal`.
- `src/features/debts/MoneyMovedPicker.tsx` — "did money change hands, through which card?" — `YesNoChoice` +
  card pick (`value: null` unanswered, `""` yes-without-card). Any record that may or may not move cash.
- `src/shared/css/Segmented.module.css` — THE one-of-many control (one grey group, the chosen mark slides — `ChoiceSlides`): `.group` > `.item` (+ `.active`);
  `.even` = equal halves for a two-way choice (+ `.owe` / `.lend` tints, see `AddDebtModal`).
  A filter row with counts («Όλοι 21 · Στις προτάσεις 7 · Διπλοί 2»): `.group` + `.item` with
  `Names.module.css` `.chips` / `.chip` / `.chipCount` — equal thirds that wrap inside the chip on a
  phone (fits 320px, no sideways scroll), natural width from `md`. Reference: `PayeesTab`, `CategoryManager`.
  Period pickers, filters, scopes. Never a Bootstrap `btn-group`, and never page tabs (`PageTabs`;
  `uiConventions.test.ts` refuses `aria-selected`/`NavLink` beside it).
- `src/shared/css/ChoiceSwitch.module.css` — sizing for a segmented control in a settings row
  (`ThemeSwitch`, `MotionEffectsSetting`, `BusinessSetting`).
- `src/shared/components/EveryPicker.tsx` — «Κάθε πότε»: count + unit, both picked (`unit`, `count`,
  `units`, `onChange`); `carryEvery`, `EVERY_MAX`. Bills, incomes, planner lines.
- `src/shared/components/DayPicker.tsx` — day of month 1–31 as a 7-column grid (`value`, `onChange`,
  `clearable`). Not a 31-row `<select>`. Styles: `src/shared/components/css/DayPicker.module.css`.
- `src/shared/components/ThemeSwitch.tsx` — `ThemeSwitch` (Light/Dark/Auto; on a phone each icon above its word).
  Settings and sidebar only.

## Fields (dates, money, names, required mark)

- `src/shared/components/DateField.tsx` — `DateField`: every date input; value is an ISO day string
  (`yyyy-MM-dd` or `""`); `month` for month mode, `clearable`, `minDate`/`maxDate`, `small`;
  **`happened`** for the date of something that happened — the days after today are greyed out
  (today from `useToday`, so it moves at midnight; the earlier of it and `maxDate` wins). The form
  still checks the value with `happenedDayError` (a stored future day may stay, only a changed one
  is refused). Planned dates leave it off; every field's kind is listed in
  `shared/components/dateFieldKinds.test.ts` (see `.claude/rules/ui.md` «Dates»). Also
  `MonthPicker` (opens the month grid from any button, e.g. a month title). Never `<input type="date">`.
  Styles: `src/shared/components/css/DateField.module.css`; calendar theme in index.css «Date picker».
- `src/shared/components/RequiredMark.tsx` — `<Label>{t(..)}<RequiredMark /></Label>` on required fields only
  (field carries `aria-required`). Never a typed «*». Styles: `src/shared/components/css/RequiredMark.module.css`.
- `src/shared/components/SearchInput.tsx` — the one search field (icon, clear ×): `value`, `onChange`,
  `size="sm"`, `block` (as wide as the window or picker that holds it; on a page it stops at 20rem), `onKeyDown` (Enter picks the first hit in a picker). EVERY search box is this one —
  pages, the category picker, the payee sheet. Styles: `src/shared/components/css/SearchInput.module.css`.
- `src/shared/utils/search.ts` — THE search rule (owner, 2026-11-30): `matchesQuery(name | names[], query)`,
  `searchQuery(query)` to fold a query once for a long list. Case, accents, final ς and spaces aside, AND
  Greeklish across alphabets («sklav» finds «Σκλαβενίτης», «σελ» finds «Shell»; within one alphabet the
  letters decide, and the sound route needs two sounds). Every list a search box filters goes through it —
  `search.test.ts` fails on a bare `toLowerCase().includes(query)`. The transactions search builds on it
  (`transactionFilter.matchesSearch`); the payee suggestions rank letter hits first, sound hits after
  (`payeeStore.filterPayees`).
- `src/shared/components/DecimalInput.tsx` — EVERY box a number with decimals is typed into (owner,
  2026-11-30, SOS: an iPhone could not type «3,44»): a text box with the decimal keypad that takes «,» and
  «.» alike, keeps on screen what was typed and hands the form the figure with a dot. Never the browser's
  `type="number"` for decimals (iOS refuses the comma) — `DecimalInput.test.tsx` scans for it. `allowNegative`
  where a figure may be below zero. Whole numbers (months, days, instalments) keep `type="number"`.
- `src/shared/components/MoneyInput.tsx` — `MoneyInput`: EVERY box an amount of money is typed into
  (owner, 2026-11-26). An `InputGroup`: the number, and at its END a grey cell with the currency's SIGN
  («€», «$», «£»; the code on hover). **`currency` = the currency the figure is TYPED in**, not the one on
  screen: leave it out for the display currency (then convert with `convertToBase`, reference
  `AddTransactionModal`); pass `currency={baseCurrency}` where the form stores what is typed as it is
  (bank readings, debts, transfers, goals' target, planner lines). `onChange` hands back the figure as text
  with a DOT whichever mark was typed (`DecimalInput`) — a Formik number field stores
  `v === "" ? "" : Number(v)`. A
  `FormFeedback` (or an extra cell such as «από 500 €» / «/μήνα») goes in as `children`, so it stays a
  sibling of the input. `min` (0.01; `0` where zero is allowed; `null` for none — then a minus can be typed; the
  FORM checks the figure), `type="text"` for a field read with `parseAmount` («1.234,56», no autofill), `size="sm"`, `ariaLabel` when no
  `<Label for>` names it, `onFocus`, `className` (the group) / `inputClassName` / `inputStyle` (the input).
  **Never a currency in a label («Ποσό (EUR)» broke onto two lines on a phone), never a hand-made currency
  `InputGroupText`** — `MoneyInput.test.tsx` scans the `.tsx` files for both. Every amount box is on it,
  the compact ones too: where a row is too narrow for name + two amounts, the amounts take their own line
  (`GoalPartsEditor`, the payment correction in `BillDetailModal` — owner's pick «Β», 2026-11-30). The group WRAPS so its feedback line drops under the
  number (an empty one takes no room) and an invalid box shows no «!» icon — it hid the figure
  (2026-11-30). **`wrong`** = the figure as it stands will not do: said when the field is left with something typed; `invalid` is for the refused
  «Next» and what must be said as it is typed. Styles: `src/shared/css/MoneyInput.module.css`.
- `src/shared/utils/currency.ts` — THE currency sign: `currencySymbol(code)` → «€» / «$» / «£» for an input's
  suffix or a decorative money sign (`useCurrencyConverter().symbol` = the display currency's);
  `currencyLabel` (Settings picker); `MONEY_MARKS` (strip signs/codes before parsing, used by `parseAmount`).
  Never a typed «€» in a `.ts`/`.tsx`/locale string — `currency.test.ts` refuses one (comments, tests and the
  demo's data aside); a figure inside a sentence is `{{amount}}` filled with `format(…)`.
- `src/shared/utils/iconText.ts` — `isSingleIcon` / `iconProblem` / `graphemes`: an icon field takes one emoji.
  Every icon field cuts what is typed to `firstGrapheme` (`shared/utils/categoryNames.ts`) and shows `iconProblem`
  as it is typed: `CategoryModal`, and goals/investments (`GoalLookStep` in `budget/components/GoalWizard.tsx`,
  `storedIcon` = an older text icon that still opens and saves unchanged; touched, it is asked to be replaced).
- `src/shared/utils/upperCase.ts` — `localeUpperCase(text, lang)`: Greek capitals without tonos. Not `toUpperCase()`.

## Lists, rows & row actions

- `src/shared/components/RowMenu.tsx` — the ⋮ menu on a row: `label`, `entries: RowMenuItem[]` (`icon` on every one, `danger`
  for delete) with `MENU_DIVIDER`. Floating UI, not reactstrap `Dropdown` (Popper misplaces it here). `disabled` + `title` shut
  the whole menu (the account menu before the data has come, R51). The bare ⋮ is 20px to see, 40px to press.
  Styles: `src/shared/css/RowMenu.module.css`.
- `src/features/budget/components/GoalPickMenu.tsx` — «Όλοι ▾»: a small button opening a one-of-many
  choice under it (`label`, `value`, `options: {id,label,count?}[]`, `onChange`, `icon`, `compact`), built on
  `RowMenu` (✓ on the chosen; the toggle's name says the current choice). A filter that applies to a whole page or toolbar. Reference:
  `GoalsWorkbench` (status, group by), `BusinessPage` («Όλες οι δουλειές ▾», `?business=`).
- `src/shared/components/ManageList.tsx` — «Διαχείριση»: grouped names, a tap opens the edit; optional on/off and the ⋮ (`RowMenu`: edit, delete)
  (`groups`, `onEdit`, `onDelete`, `onToggle`, `flash`). Bills/Incomes manage tabs, categories.
  Styles: `src/shared/css/ManageList.module.css`.
- `src/shared/hooks/useLoadMore.ts` — `useLoadMore(total, page, resetKey)` → `{ limit, hasMore, more,
  sentinel }`: draw a long in-memory list a page at a time; put `ref={sentinel}` after the last row.
- `src/features/analytics/components/DetailsTable.tsx` — the figures behind a chart as columns (`DetailsColumn`:
  figure, signed colour, `sm`-up only, total row) — what a chart's zoom sheet ends on.

- `src/shared/components/Stacks.tsx` (`src/shared/css/Stacks.module.css`) — rows in stacks that open and shut (each remembered on the device under `storageKey`), a stack with a `year`
  under that year's heading and total: the goals' list, a debts side by month. Its groups by month: `src/shared/utils/monthPlaces.ts`
  `byMonth(rows, dateOf, now, done?)` (late, the months in order, no date, done).

## Empty, loading, skeletons

- `src/shared/components/Skeletons.tsx` — `SkeletonCard`, `SkeletonTitle` (a card's title line, its words when known), `SkeletonRows` (`icon`, `sub`; `track`: shares
  with their bar), `SkeletonForm` (a dialog's or a page's fields), `SkeletonControl` (one field, filter or switch), `SkeletonTrack` (a thin progress line),
  `SkeletonTabs` (the header's tabs), re-exported `Skeleton`. Never a spinner. Colours come from index.css «Loading skeletons». Pieces with a skeleton of
  their own beside them: `HeroSkeleton`, `MoneyTilesSkeleton`, `PageSummarySkeleton`, `ManageListSkeleton`, `MoneyTreeSkeleton`, `MonthBarsSkeleton`,
  `MonthColumnsSkeleton`, `MonthCalendarSkeleton`, `TimelineSkeleton`, the Overview's `PanelSkeleton`.
- **A page never changes its frame while it loads** (owner, R52, 2026-12-14: «τα skeletons δεν αντικατοπτρίζουν αυτό
  που έρχεται»): its loading branch draws the REAL `PageHeader` — title, subtitle, «+» (`addDisabled`), its tabs /
  `SectionTabs` / view switch on the open one — and only the open tab's body waits: the page's own grid, cards and classes, its titles and labels in words, bars only
  where a figure or a name of the user's will stand.
  - Each page's body is ONE file beside it (`OverviewSkeleton`, `DebtsSkeleton`, `BillsSkeleton`…), one look per tab, drawn by the page and by the route loader
    (`PageLoader`, `src/lib/routeGuards.tsx`) through **`src/lib/routeSkeletons.tsx`: a new route adds its line, a new tab its look**
    (`routeSkeletons.test.tsx` refuses a route or a tab without its own). The loader fetches the one
    of the page being opened, so it must stay small: no page, chart library or date picker in its imports. A class it shares with the page may now load before
    a shared piece's CSS: a page rule that overrides a shared piece is written one level deeper (`.filters .cardSelect`), never on source order.
  - Text waits as `bar(width)` (`src/shared/utils/skeletonBar.tsx`: a `Skeleton` with NO height) inside the real text element, so it takes the line's own height; `inline` inside a sentence or a fixed box.
  - A list of unknown length: 3–5 rows. A card only some users have: left out.
  - To look at them: `localStorage["debug:hold-skeleton"] = "page"` or `"route"` and reload — dev only (`src/shared/utils/devSkeletonHold.ts`).
- `src/shared/hooks/usePageLoad.ts` — **every page's loading branch**: `const load = usePageLoad(missing)` →
  `"loading"` (the skeleton) / `"ready"` (the page, its true empty state included) / `"waiting"` (still nothing
  after `SKELETON_MAX_MS` — the ONE constant, 8 s: the page's frame and add, `PageWaiting` where the content goes).
  `missing` = `noAnswerYet(query, …)` (a query with no `data`: never answered, or only failed — not TanStack's
  `isLoading`, which turns false on a failure; a hook whose `data` is always filled says `missing` itself:
  `useInvestmentGoals`, `useContributions`), or a data hook's own `missing` (`useMoneyAccounts`,
  `useOpeningBalance`, `useIncomeList`, `useIncomes` + `listMissing`, `useCalendarSources`). Never
  `if (isLoading || isError)` (that was the endless skeleton) and never `data = []` shown before it came.
  Reference: `DebtsPage`, `BillsPage`, `GoalsWorkbench` (`load` prop). Tests: `usePageLoad.test.tsx`.
- `src/shared/components/PageWaiting.tsx` — `PageWaiting` (`className`): the one quiet line for `"waiting"`
  («Τα στοιχεία σου θα εμφανιστούν εδώ μόλις έρθουν.», `common.pageWaiting`), `role="status"`. Not an error, not
  an empty state; no "retry" words. Replaced by the page the moment the data comes.
- `useWorkspaceMissing(...keys)` (`src/shared/hooks/useWorkspaceSetting.ts`) — the account's settings have not
  come and this device holds none of `keys`. A list kept on the user doc (accounts, incomes, businesses, planner
  lines) is saved WHOLE, so its add stays disabled while this is true — adding to an unread list would write over it.
- `src/lib/queryAutoRetry.ts` — `installQueryAutoRetry(client)`: failed loads retry on their own while the
  page shows its skeleton, then `PageWaiting`. Never write a "didn't load / try again" message.
- Empty state: no shared component — an invitation with the page's own add (GoalsWorkbench `empty` prop,
  `BillsPage`, `IncomesPage`, `BusinessPage` `invite`, `TransactionPage` `invite`). Shown only when `load === "ready"`.
- `src/shared/components/UpdatePrompt.tsx` + `src/shared/hooks/useAppUpdate.ts` — the blocking "new version"
  prompt (waits while a form is open). App shell only.

## Save / delete feedback & confirmation

- `src/shared/feedback/saveFeedback.ts` — after a save resolves: `celebrateSave({ kind: "new" | "edit", collection,
  id?, milestone? })` (milestone only: goal reached, debt paid off): the dialog flies back into its row, which
  lights — a new one green (`flash-new`), a changed one in the brand. On the list: `const flashClass =
  useSavedFlash(collection, ids)` → `className={flashClass(row.id)}` (`kind: "card"` for cards; the class also
  carries `.row-pending` while an online-only action runs on that record — `{ withPending: false }` for the
  flash alone). Reference: `AddTransactionModal` + `TransactionPage`. Also `afterDialogs`, `announceSaved`/`onSaved` (internals).
- `src/shared/feedback/dialogFlight.ts` — how a dialog leaves (R55, owner's «Α», 2026-12-14): a likeness of it, left
  where it stood, flies into the row it made or changed (`celebrateSave` → the list's `useSavedFlash` claims it) or
  fades there (a delete — `answerOrLetGo`, or `sendOff(collection, id)` called BEFORE a delete that does not wait for
  the server — or no list of its kind on screen). A form never times its close for it.
- `src/shared/feedback/listMotion.ts` — rows that move instead of jumping (`useListMotion`, inside `useSavedFlash`):
  a new record pushes the rows under it down; a deleted one (its likeness taken when the delete is asked,
  `noteLeaving`) turns red and slides left while the rest close the gap. Every row carries `motionClass` (from
  `flashClass`) so it can be found; a row that stands for several records joins theirs with `joinFlash`, never
  `.find(Boolean)` — the class is never empty. Follows the app's «Κινούμενα εφέ», not the system's reduced motion.
- `src/shared/hooks/useRowFlash.ts` — the low-level row light under `useSavedFlash`; use it directly only for a
  flash not tied to a save. `src/features/budget/components/useGoalFlash.ts` — goal cards' version.
- `src/shared/utils/saveWithoutWaiting.ts` — `saveWithoutWaiting(mutation, vars, onFailure?, records?)`: THE way
  every new record / edit saves. Optimistic (the mutation needs an `onMutate` cache patch + rollback); the dialog
  closes at once with its toast, a lost write lands in `onFailure` (toast) — off the write's own promise, so it
  is said after the dialog has gone. `records` (`[["bills", id]]`) are marked `"save"` pending until the server
  has them. Never `await` a Firestore write (`actionsRunOnce.test.ts`).
- `src/shared/utils/pendingRecords.ts` — `answerOrLetGo(work, { records, succeeded, failed, close, letGo? })`: THE
  way an online-only action (delete, bulk, reset, merge, rename everywhere) runs. Return it to `DeleteButton` /
  `ConfirmSheet` / `GoalDeleteModal` / `useRunOnce`: locked while it runs, `LET_GO_MS` (7 s) at most — then
  `close` (or `letGo`), the info toast `toasts.stillRunning`, and `succeeded` / `failed` (with their toasts) when
  it settles. Report the result there, never after the await. Never rejects. Also the store: `markPending`,
  `pendingKindOf` (`"action"` / `"save"`).
- `src/shared/hooks/usePendingRecords.ts` — `const { busy, writing, pendingClass } = usePendingRecords()`: `busy`
  (an online-only action runs on the record) → disable its row and actions, `pendingClass` → `.row-pending`
  (theme.css: faded, no presses); `writing` (any write, a save not yet acknowledged too) → what the Overview's
  clickable items check. `useSavedFlash` already adds `.row-pending`, so a list that lights its saves needs
  nothing more; goal cards/rows add it themselves (`useGoalFlash` is the flash alone).
- `src/shared/components/DeleteButton.tsx` — every delete: asks first (`what` names it in the question; `question` is the whole of it, where the amount, the day or what goes with it must be said);
  `opensConfirm` when the page opens its own fuller confirm (cascades); `row` (+ `line`) = the last row of an `ActionList`;
  `iconOnly` only in a row of a dense list. In the window that shows the record, not in its form (rule 15b).
  **Runs once**: return `answerOrLetGo(() => remove.mutateAsync(id), {…})` from `onClick` and the question stays
  up, «Διαγραφή…», every button and its close/Esc locked, until the answer — 7 s at most; `busy` draws it
  working when the delete runs elsewhere. Never `mutate(…, { onSuccess })` for a delete.
- `src/features/incomes/components/ConfirmSheet.tsx` — the best existing "are you sure" sheet for a cascading
  or irreversible action (`title`, `body`, `hint`, `children` = what will happen, in `CheckLines`, `confirmLabel`, `lockedReason`, `busyLabel`). Reuse rather
  than a new modal. Same lock as `DeleteButton` when `onConfirm` returns a promise.
- A dialog's forms as STEPS of one dialog (never a dialog on a dialog): `AddDebtModal` / `ForgiveDebtModal` take `embedded`
  (their header, body and footer only) and `onSaved` (after a save; `onClose` then means Cancel). Reference:
  `src/features/debts/DebtActionsSheet.tsx` (menu → edit / forgive / delete as steps, Esc and Cancel back to the menu).
- `src/features/budget/components/GoalDeleteModal.tsx` — goal delete: what goes with it, card by card, and what becomes of its loans;
  locked while `onConfirm`'s promise runs.
- `src/features/budget/components/GoalHistory.tsx` — a goal's or an investment's moves; a deposit opens as `DepositWindow` (what it was, its delete, or why it
  cannot go alone: `depositStays`), one window at a time. What a delete does to the cards, as lines: `deletionLines` (also `GoalDeleteModal`).
- `src/features/budget/components/GoalEndModal.tsx` — «Τι γίνεται με τα λεφτά;» of a full (or finished) goal; `GoalFilled` (in `MainLayout`)
  opens it right after a save fills one, the card, the row's sheet and the menu any time. What a goal says of itself, ended: `useGoalEnd`; spent from, or a cushion: `useGoalSpending` — the same on card, row and sheet.
  Three steps ([goal:end-steps]): `GoalAccount` (all it gathered and what is left; ending, also less / exactly / more) with the answers → what the answer needs →
  `GoalEndCheck` (the sum, what is written). «Πάνε αλλού»: `GoalElsewhere` (one list of every place) → `GoalMove` (the card or a bill's amount only when unknown,
  then its own check; figures `useMoveMoney`); both send their footer to the window's (`foot`). Whose money paid it, once a loan is paid back: `coveredShare` (`goalLoans.ts`).
- `src/features/budget/components/GoalRefundFields.tsx` — «Σου τα επέστρεψαν;», with its hook `useGoalRefund` (answers, checks, the records). In `GoalDeleteModal` and in
  `GoalEndModal`'s «Δεν έγινε τελικά».
- `src/features/debts/repaymentLines.ts` — what a repayment does to a debt, as `CheckLines`: interest, off the debt, before and after. `RepaymentWizard`, `GoalMove`.
- `src/features/debts/PayManyWizard.tsx` — one payment over many debts: card → amount and day → where it goes (`ChoiceTiles`, a tap leaves one out) → check. Opened by an outlined button under the person's hero.
- `src/features/budget/components/GoalExpenseModal.tsx` — «+ Έξοδο», and a part's ✓ (`row`): one payment out of a goal that goes on, in two steps (its check: `GoalExpenseCheck`). Its questions are shared with the
  dialog above: `useGoalSpent` (answers, checks, the records they make; `goesOn`) + `GoalSpentFields`; the goal at the top `GoalOfDialog`.
- `src/features/budget/components/GoalPlace.tsx` — `GoalPlace`: the bar of a goal with a deadline, with its mark ([goal:on-track]); figures from `goalPlace` in `investmentsUtils.ts`; what to put in next, on the card (`GoalCard`), from `goalNextStep` beside it.
- `src/features/budget/components/GoalPartsSheet.tsx` — a goal's parts, from its card: how full each is or, once it is full, `GoalPartsPay`; before that a switch between the two, from the goal's first money (`canSpendFrom`, `useGoalEnd.ts`)
  (the ✓, what was paid beside what was planned). A part tapped opens `GoalExpenseModal`; one with a ✓, `GoalPartPaidModal`: what was paid and what of it to change.
- `src/features/budget/components/GoalPaysLines.tsx` — on a check: what the goal has, pays and keeps, and what the user adds. `GoalExpenseCheck`, `EditTransactionModal`.
- `src/features/transactions/components/DeleteTransactionModal.tsx` — «Να σβηστεί;» for a transaction, wherever it is asked; what it and `EditTransactionModal` do with the answer: `useTransactionChanges`.
- `src/features/budget/components/SpendCategory.tsx` — «Κατηγορία: … · Αλλαγή», the picker under it on a tap (goal spending).
- `src/shared/hooks/useWayBack.ts` — `const way = useWayBack(collection)`: a window that gives way to another. `way.from(reopen)` when leaving it, `way.back()` in the
  next one's `onClose` (cancelled: the one before opens again, step by step), `way.done()` where a delete closes it; a save (`celebrateSave`) of that collection is heard by itself.
- `src/shared/hooks/useRunOnce.ts` — `const [run, running] = useRunOnce()`: a button's lock while its action runs.
  `run(action)` refuses a second call at once (a ref — a double-click lands before React draws `disabled`);
  `running` for `disabled` / «Αποθήκευση…» / the dialog's `keyboard={!running}` + `backdrop="static"` + no ✕.
  The action toasts its own result; `run` never rejects. Every save/delete/confirm that is not already a
  `DeleteButton` / `ConfirmSheet`: a save inside it calls `saveWithoutWaiting` and closes (reference:
  `ForgiveDebtModal`); an online-only action returns `answerOrLetGo(…)` (reference: `BillsPage` delete).
- `src/shared/hooks/useOnceMutation.ts` — THE way to declare a write (never TanStack's `useMutation`;
  `actionsRunOnce.test.ts` checks): `useMutation` + `onceBy` (required) — a second call that is the same action
  while the first is in flight starts nothing (`mutate` drops it, `mutateAsync` returns the first promise).
  `onceBy: (id) => id` for a delete / online-only change; `sameCall` (identity) for an optimistic save, where two
  equal deposits are two records. `unchangedWhen` (optional, on every update hook): an update equal to the cached
  record (`sameAsStored`) runs nothing — no cache patch, no write; see `docs/DATA_FLOW.md` «No change, no write».
- `src/lib/toastDefaults.ts` — toast timings per kind (success 2.8 s, error/warning 6 s) and place, installed once; just call
  `toast.success/error/warning` without an `autoClose` of your own, and **`toastDeleted(words)`** (`src/shared/feedback/toastDeleted.tsx`)
  for a delete. On a phone (`src/lib/toastPhone.ts`) a filled bar above the «+», at the top while a dialog is open. Wording for the
  plain «it went» of a record lives under `toasts.*` in the locales («Ο στόχος «…» διαγράφηκε», «Αποθηκεύτηκε»);
  older feature keys (`goals.createdSuccess`, `business.deleted` …) stay where they are.
- `src/styles/theme.css` «A dialog on its way out takes no more presses» — `.modal.fade:not(.show)
  .modal-content { pointer-events: none }`: a second tap on a Save whose dialog is fading out lands nowhere.

## Money display & tones

- `src/shared/hooks/useCurrencyConverter.ts` — THE currency formatter: `format(amount, fromCurrency?)`
  (base → display currency, user's locale, 2 decimals), `convert`, `convertToBase`, `displayCurrency`,
  `baseCurrency`, `symbol` (the display currency's sign, `shared/utils/currency.ts`), `ratesMissing`.
  A figure already in display currency: `format(n, displayCurrency)`.
  Never `new Intl.NumberFormat(..., {style:"currency"})` or `toFixed` for money on screen.
- `src/features/calendar/signedMoney.ts` — `signedMoney(n, format)` → «+70,00 €» / «−25,98 €»; `signOf`.
- `src/shared/charts/` — what every Recharts chart is made of. `chartTheme.ts`: `<CartesianGrid {...GUIDE_LINES} />`, `<XAxis {...PERIOD_AXIS} />`,
  `<YAxis {...moneyAxis(format)} />`, `<Bar {...COLUMN} />`, the pointer (`CURSOR_FILL` columns, `CURSOR_LINE` lines), `seriesColor`, `amountTicks`, `compactNumber`,
  `signedWith`. `TooltipShell.tsx`: the card under the pointer (`TooltipShell`, `TooltipRow`, `TooltipTotal` for what the rows come to). `FadeFill.tsx`: the soft colour
  under a chart's ONE main line; never under several lines.
- `src/features/analytics/components/FigureRows.tsx` — a card's few figures: word left, figure and a small note under it right.
- `src/features/analytics/components/PayeeBars.tsx` — names with their amount and a bar, the largest first; `noteFor` writes the grey note beside it.
- `src/shared/utils/tone.ts` — `Tone` (income/expense/goal/invest/pending) and `toneChip(tone, strong?)`: a
  chip's style. Not hand-mixed tints.
- index.css «Tones» / «Chips» — `var(--{tone}-wash|edge|chip)`; `.tone-tile` + `.tone-tile-income|expense` for a
  total in its meaning's colour (DebtsPage, MonthCalendar).
- `src/features/budget/components/GoalsOverview.tsx` — overview tab of Goals and Investments: `hero` (Goals' big card), its `MoneyTiles` + "nearest" list + `MonthBars`. Business
  reuses `GoalsWorkbench.module.css` `.nearList` for «Πού πήγαν τα έξοδα», each line a `<button>` (`Business.module.css` `.lineButton`, a «›»); what it opens is a
  read-only sheet of the records behind the figure, adding up to it — `LedgerCategoryModal` (ledger), `BusinessListSheet` (business).
- `src/shared/utils/moneyModel.ts` — what counts as in/out: `isSpending`, `isEarning`, `isTransfer`,
  `isMoneyMove`, `goalPaid` / `sumGoalPaid` (what a goal paid of an expense: net = in − out + it)… Every total. `src/shared/utils/balance.ts` — current balance from a reading
  (`currentBalance`, `affectsBalance`; `ofDeletedCard`: a deleted card's record counts in none); `src/shared/hooks/useOpeningBalance.ts` supplies the opening figure.
  Banks & cash figures (Banks page, Overview money card, «Περιουσία» → «Από τι αποτελείται») all come from
  `features/accounts/accountsUtils.ts`: `projectedTotal` (banks & cash now), `expectedByAccount` (each card),
  `goalHeldTotal` (goal money inside them), `freeToSpend` (the cards less the goals); the Overview lines are `positionParts` (`overview/overviewTabs.ts`).

## Names & duplicates

- `src/shared/utils/nameMatch.ts` — `matchName(typed, items, namesOf, ignore?)` → `{kind: "same"|"similar"}`
  (case, accents, spaces, Greeklish, one typo); `matchNameIn` for strings; `sameName`, `nameKey`, `similarPairs`.
- `src/shared/components/NameCheck.tsx` — under a name field: refuses the same, offers the similar
  (`match`, `label`, `onUse`, `useLabel`). Reference: `CategoryModal`, `AccountModal`.
- `src/shared/hooks/useCachedList.ts` — `useCachedList(queryKey)` / `useCachedWorkspaceList(key)` /
  `useCachedData`: names already loaded, zero reads — for `matchName` in a form.
- `src/shared/utils/categoryPresets.ts` — the ready categories as this user changed them: `offeredCategories(list, chosen)` in every
  form that offers categories (no hidden ones), `seededName(c)` to look for a ready one by name — never `c.name === "…"`.
- `src/shared/utils/categoryNames.ts` — category key/aliases, `findScopeDuplicates`, `groupCategories`,
  `CategoryScope`. `src/shared/utils/categories.ts` — `categoryLabel(name, t)` (translated defaults),
  `findCategory`, virtual ids (`DEBT_CATEGORY_ID`, `TRANSFER_CATEGORY_ID`, `BUSINESS_CATEGORY_ID` = «🏪 Δουλειά»):
  a record under one of them shows its name and icon everywhere `findCategory` is used.
- `src/features/transactions/transactionFilter.ts` — `categoryChoices` (a category FILTER: the user's
  categories one per shown name + the virtual ones some record uses) and `matchesSearch` /
  `buildSearchNames` (search by description, category name in el+en, business name, «Κέρδος»/«Ζημιά»);
  names via `hooks/useSearchNames()` (user doc, no read). Any screen that filters or searches records.

## Buttons

- `src/shared/buttons/ActionButton.tsx` (+ `ActionButton.module.css`, `index.ts`) — every button by what it DOES (R21.2):
  `intent` save · next · confirm · add (the brand, filled) · accent (the brand, outlined) · cancel · back · edit ·
  secondary (outlined) · spend (outlined in the expense colour: money going out) · danger (outlined red) · destroy (filled red: the «yes, delete» of a question) · warning ·
  caution (filled amber) · plain (light grey: a pager, a row's icon) · link; `size` sm · md · lg; `busy` (locked,
  spinner and «Αποθήκευση…», width held); `dashed` (any outlined one, in its own colour — for the lighter action beside others); `iconOnly`. `index.ts` also hands out `DeleteButton` and `AddButton`. No page
  draws a coloured Reactstrap `<Button>` (`buttonsFromKit.test.ts`); `forwardButtons.test.ts` reads the forward ones.

## A choice from a list

- `src/shared/components/SelectField.tsx` (+ `src/shared/css/SelectField.module.css`) — the app's one select (R68): `options`
  `{ value, label, icon?, hint?, group?, keywords? }`, `value`, `onChange`; a search inside past 7 choices
  (`matchesQuery`), arrows / Enter / Escape. Under the field on a wider screen, a sheet from the bottom on a phone; a menu,
  not a dialog, so it opens inside one too — drawn inside the `.modal` there, so a screen reader reaches it; Escape closes only
  the list. Role `combobox`, named by its `<Label for>` or `label`. `invalid`, `required`, `onBlur`, `inline` (as wide as its
  words, a filter), `size` "md" (16px, a form) / "sm" (a filter). It is the only one: `oneSelect.test.ts` fails on a browser
  `<select>`. In tests: `pickFrom` / `offered` (`src/test/selectField.ts`).

## Motion

- `src/shared/motion/motion.css` — every `@keyframes` of the app, once each, loaded by `src/index.css` (R21.3). Reuse before
  adding: `fade-in`, `fade-in-full` (to opacity 1), `rise-in`, `bar-run` (an endless short bar). A plain stylesheet writes
  `animation: fade-in …`, a CSS module `animation: global(fade-in) …` — a bare name in a module plays nothing.
  `motionInOnePlace.test.ts` fails on keyframes elsewhere, on an unknown name and on one nothing plays. No TypeScript
  names a keyframe: it puts on a class, or draws with `el.animate`.
- `src/shared/motion/RollingFigure.tsx` — `<RollingFigure>{formatCurrency(x)}</RollingFigure>` around every total, tile and
  balance ([motion:changes]): only the digits that changed turn over; at rest it is the plain text, with nothing around it.
  Not on the rows of a list of records, nor on a figure typed in a form. Inside a `StepSlide` it stays still while the step slides
  (`src/shared/motion/stepContext.ts`); outside one it turns at a month's step too. Its look: `src/shared/css/RollingFigure.module.css`.
- `src/shared/motion/onArrival.ts` — how a page's figures and charts come in ([motion:arrival]). `PageArrival` (`src/shared/motion/PageArrival.tsx`, in `MainLayout`) turns
  `ArrivalContext` on as a page opens and the first time each of its tabs and views (`data-view`) is, off when one is gone back to; `StepSlide` turns it off in what it has stepped to. Inside it a `RollingFigure` counts up from zero when first seen (`src/shared/motion/countText.ts`), and a chart is drawn by
  `useDrawnChart` for Recharts (`ref={box}` on the container, `{...arriving}` on every `Bar` and `Line`) or `useGrow("across" | "up" | "ring" | "arc")` as the ref
  of a bar, a column, a donut's cover, a ring's own part. `Sparkline`, `SegmentedBar`, `HeroCard`, `PageSummary`, `MonthBars`, `MonthColumns` do it themselves.
  `arrives.test.ts` fails on a bare amount or a bar without it, and names what stands still.
- `src/features/budget/components/ProgressRing.tsx` — `<ProgressRing pct accent size stroke>`: how far a goal or an investment is, words in the middle.
- `src/shared/motion/StandStill.tsx` — `<StandStill when={locked}>`: nothing inside counts up or is drawn, for what lies under a veil (a paused goal).
- `src/shared/motion/StepSlide.tsx` — `<StepSlide at={month.getTime()}>` around what a ‹ › steps through: forward from the
  right, back from the left; `inline` for the month's name between the arrows. The pickers, tiles and tabs stay outside it.
- `src/shared/motion/wrongField.ts` — after a refused «Next» / «Save» / «Delete» every field marked wrong (`invalid`, or the common red line,
  `invalid-feedback d-block`, right after a question) shakes at every press and the first takes the focus; in a window, a form or a panel of a page. `ActionButton`
  does it for `next`, `save`, `confirm` and `destroy`: a form only marks its fields, never with a line of its own look (`wrongFieldSaysWhy.test.ts`).
- `src/shared/motion/slideIn.ts` — the slide itself (`slideIn`, `whatFollows`), for a new way of stepping. A wizard's steps (`WizardSteps`) and
  a page's tabs, panels or pages alike (`PageTabs`), do it on their own: a form or a page adds nothing.
- `src/shared/motion/RowsShift.tsx` — `<RowsShift by={order + filter + search}>` around a list that is sorted or filtered: its
  rows (`motionClass`, or a `data-row`) slide to their new places, new ones fade in. A record added or deleted is
  `useListMotion`'s.
  All of them: only a fade with reduced motion (a wrong field shakes all the same), nothing with «Κινούμενα εφέ» off, and a second tap never waits for the first.

## Calendars & charts

- `src/shared/components/Sparkline.tsx` — a run of numbers as a small line at the size of text, no axes: the figure
  beside it is the number. `slots` for a run not yet finished (half a month draws half a line), `floor={0}` for a total
  that only grows, `dot` on the last value, `area` off for a bare line. Overview's net position; the Ledger's «Πού
  πήγαν» / «Από πού ήρθαν» headings (`ledgerCourse`, `features/transactions/ledger.ts`).
- `src/features/calendar/components/MonthCalendar.tsx` — a month grid with header ‹ month ›, in/out totals and
  the picked day's list: say `dayOf` / `renderDay(date, inDialog)`. Any month calendar (Calendar, Business, transactions).
  On a phone the list sits under the month and its rows open; on a wider screen it is a dialog whose rows only show
  (`inDialog`), so nothing ever opens over it.
  A day's foot: `CalendarPage.module.css` `.sheetNet` (the day's total, label left / figure right) and
  **`.sheetAside`** — one quiet line under it for money the day moved that is not its own, e.g. «Μπήκαν
  δανεικά 100,00 €» on «Ημερολόγιο συναλλαγών» (owner, 2026-11-24, «option Γ»): no sign, no green.
- `src/features/calendar/dayTone.ts` — `dayTone({...})`: a day square's colour classes; `dayKey`
  (`src/features/calendar/components/dayKey.tsx`) builds the matching `InfoLegend` line.
- `src/shared/components/InfoLegend.tsx` — what colours mean, behind an ⓘ: `title`, `entries: LegendEntry[]`
  (`id`, `swatch` drawn with the real classes, `text`), `children`. Never a key laid out under a chart.
  Styles: `src/shared/css/InfoLegend.module.css`.
- `src/shared/components/MoneyTree.tsx` — days as a trunk with in/out leaves (`TreeDay[]`); via
  `src/features/calendar/components/CalendarTimeline.tsx` on Bills/Incomes, `MoneyTimeline` on both
  calendars and «Συναλλαγές» → «Δέντρο». A leaf reads DOWN (owner, 2026-11-24, «option Β»): the name
  on its own line, under it the state left and the figure right (`--fs-body`, bold) — side by side the
  name had a third of a 320px leaf and «Ενοίκιο γκαρσονιέρας» broke mid-word. No ↙/↗ direction mark
  any more (the sign and the colour say it; its word stays in the accessible name).
  A leaf's state is DATA, not markup: `state: { kind, word, extra? }` (`TreeLeafState`), and the tree
  owns the mark per kind — ✓ `done` · «!» `due` · ⚠ `late` · ◷ `coming` · ⚑ `first`, each a different
  SHAPE as well as colour. **Under 576px the state is the icon ALONE** — rule 14 («icon + word») has
  its one exception here (owner, 2026-11-24, «μόνο icons … στο κινητό»); the word and «σε 3 μέρες» are
  clipped, never removed, so a screen reader and the tooltip still say them. `note` is the plain line
  for a leaf with no state (a category, «Μεταφορά», «δανεικά»); `neutral` drops the sign for money that
  only moved pocket. Styles: `src/shared/css/MoneyTree.module.css`.
- `src/shared/components/MonthNav.tsx` — `MonthNav` (`month`, `onChange`, `first`, `now`): ‹ the month (tap → the month
  grid) › with «Αυτός ο μήνας» under it; never past this month. For a page that shows ONE month (rule 23) — Business,
  Budgets. Styles: `src/shared/css/MonthNav.module.css` (the Calendar's month and the bills' period draw with them too).
- Shared style pieces, taken with `composes`: `src/shared/css/ChoiceSlide.module.css` (`slides`: the mark under a choice — `Segmented`, `ViewSwitch`) ·
  `src/shared/css/WideColumns.module.css` (`columns`: rows and cards side by side from 992px, `--column-min` what one needs) · `src/shared/css/StepButton.module.css` (`step`: the small ‹ › of a card's or list's period — Statistics, «Κινήσεις») · `src/shared/css/SummaryPanel.module.css` (`card` at rest,
  `figure`, `section` + `sectionTotal` of a list — Bills, Incomes) · `src/shared/css/FieldPair.module.css` (`pair`, on a form's `Row`: an amount and the
  field beside it, one under the other below 360px).
- `src/shared/components/MonthBars.tsx` — a run of months as bars (`MonthBar[]`, tone) — Bills, Incomes,
  GoalsOverview; `src/shared/utils/monthExtremes.ts` picks the highs/lows. Styles: `src/shared/css/MonthBars.module.css`.
- `src/shared/components/PageSummary.tsx` — «Σύνοψη» of Πάγια and Έσοδα (R57): the month card (one figure, a bar, ONE line:
  what is late or what comes next), two tiles, the year. Each card says one thing; details open on a tap. Filled by
  `features/bills/BillSummary.tsx` and `features/incomes/components/IncomeSummary.tsx`; loading = `PageSummarySkeleton`.
  Styles: `src/shared/css/PageSummary.module.css`.
- `src/shared/components/MonthColumns.tsx` — the year's shape: twelve slim columns over a money scale, no figure on them, a tap
  opens the month. Styles: `src/shared/css/MonthColumns.module.css`. `MonthBars` is the one that prints every figure.
- `src/shared/components/SegmentedBar.tsx` — one bar, a piece per item, done ones filled (`BarSegment[]`,
  `segmentLayout`). Styles: `src/shared/css/SegmentedBar.module.css`.
- `src/shared/css/SummaryPanel.module.css` — the strong summary panel beside a list; `composes:` it from the
  page module (Bills, Incomes).

## Data hooks (cache, sync, offline, settings)

Read/save paths and costs: `docs/DATA_FLOW.md`, `docs/DATABASE.md`, `.claude/rules/firestore.md`.
- `src/shared/hooks/useAuth.ts` — `const { currentUser } = useAuth()`.
- `src/shared/hooks/useWorkspaceSetting.ts` — `useWorkspaceSetting(key, initial)` → `[value, set]` like
  `useState`, stored on `users/{uid}`. Per-user settings and small definitions; `useWorkspace`. **A list or map is set with a function,
  by id** (it is made again on the account's own copy: one read); a plain value is for single settings (no read).
- `src/shared/utils/listChange.ts` — `idsChange(from, to)` / `entriesChange(from, to)`: what a form changed in a list of ids or a map,
  as a function to hand to `useWorkspaceSetting`. An entry with an `id`: `upsertById` (`src/lib/listCache.ts`).
- `src/shared/hooks/useLocalStorage.ts` — per-device only (a remembered view). Never for user data.
- `src/shared/hooks/useOfflineGuard.ts` — `useOfflineGuard("delete"|"settings"|"bulk")` → `{ locked, reason }`:
  disable + say why. Policy in `src/shared/utils/offlinePolicy.ts` (`requireConnection` in the data layer).
- `src/shared/hooks/useOnlineStatus.ts` — raw online flag (prefer `useOfflineGuard` for controls).
- `src/shared/hooks/useHasAccess.ts` — `useHasAccess("business")`: opt-in pages; menu, route and page ask it.
  `useAccessState` adds «unknown» while neither the account nor this device holds an answer — a failed read
  included, so a page that is on never says «δεν βρέθηκε» because a read failed (R14).
- `src/lib/listCache.ts` — `editList` / `restoreList` / `upsertById` / `removeWhere`: patch a cached list on save,
  never `invalidateQueries` a whole list. `src/firebase/syncList.ts` — `syncedList`; `commitLogged`, the batch every delete goes through.
- `src/shared/hooks/useNarrowScreen.ts` — `useNarrowScreen()` (< `sm`): turn anchored menus into sheets.
- `src/shared/hooks/useDebounce.ts` — `useDebounce(value, ms)` for typing that drives heavy work.
- `src/shared/hooks/useToday.ts` — `useToday()`: the app's ONE "now" for figures that turn on the day (bills late /
  due, the current period). Shared object, moves only at midnight or when the app returns on a later day. The
  bills badge (`useBillsNeedingAttention`), the Bills page (and its «what the bills leave»), the Overview, the Planner,
  Budgets, Statistics, the Ledger, Business, the Statement, Incomes (`useIncomes`), the bills popup and its settings,
  the cushion and the phone's date filter (`MobileCalendar`) read it — never a clock of their own. A page's month
  ‹ › keeps `picked: Date | null` (none = this month, so it turns with the calendar). Its time of day is that of the
  day's FIRST reading: never compare a record's date-with-time against it — count whole days or up to `endOfDay(now)`.
- `src/shared/hooks/useMotionEffects.ts` — Settings «Κινούμενα εφέ» (this device); drives `--loop-play`.
- `src/shared/motion/reducedMotion.ts` — `prefersReducedMotion()`: the device asks for less motion.
- `src/shared/utils/newId.ts` — `newId()`: an id for a record kept inside another document.
- `src/shared/utils/rounding.ts` — `round2(amount)` (to the cent, never «−0»), `toCents(amount)`, `wholePercent(pct)` (cut, never rounded up to 100) and `floorCents(amount)`: never a bare
  `Math.floor(… * 100)`, which loses one on figures like 29 of 100.
- `src/shared/utils/dates.ts` — **the ONE place for date logic and date display: use these, never format
  a date or count a day yourself** (`dateHelpers.convention.test.ts` refuses `Intl.DateTimeFormat`,
  `toLocaleDateString`, a day and month put together by hand, month names of a file's own, `setHours(0, 0, 0, 0)`, a local `sameDay`/`startOfDay`/`daysBetween`, an inline
  `new Date(d.getFullYear(), d.getMonth(), d.getDate())` and date-fns display patterns outside dates.ts).
  Reading/keys: `firestoreToDate`, `storedDay` (a stored day as it was written, wherever the device is; lists have it already, `withItsDays`), `toISODay`/`parseISODay`/`dayToDate`, `toISOMonth`/`parseISOMonth`, `monthKey`.
  Calendar days (pure, give them `now`/`useToday()`): `startOfDay`, `endOfDay`, `today(now)`, `tomorrow(now)`,
  `sameDay(a, b)` (a missing date is never the same), `isToday(d, now)`, `daysBetween(from, to)` (calendar
  days, signed, DST-safe), `isFutureDay(day, now?)`.
  **Showing a date** — every formatter takes `(date, language)` with `language` = `i18n.resolvedLanguage`;
  a full date is «6 Σεπ 2026» / "6 Sep 2026" and nothing else (DECISIONS `[date:format]`). The month and weekday words are
  written in dates.ts, not asked of the browser:
  | Formatter | Greek / English | Where |
  |---|---|---|
  | `formatDay` | 16 Νοε 2026 / 16 Nov 2026 | every date with its year: rows, reviews, toasts, documents, the date fields |
  | `formatDayShort` | 16 Νοε / 16 Nov | where the year is plain from the page, chart ticks by day |
  | `formatDayNear` | 16 Νοε · 16 Νοε 2025 | a list that may reach another year: the year only when it is not this one |
  | `formatWeekdayDay` · `formatWeekdayDayYear` | Δευ 16 Νοε (2026) | day-by-day lists, plans |
  | `formatDayMonthWeekday` | Δευτέρα 16 Νοεμβρίου | page subtitles, a day's title |
  | `formatMonthYear` | Νοέμβριος 2026 | month titles (Greek nominative) |
  | `formatMonthYearShort` · `formatMonthYearCompact` | Νοε 2026 · Νοε 26 | facts · chart axes |
  | `formatMonthName` · `formatMonthOf` | Νοέμβριος · Νοεμβρίου | a month alone · inside a phrase («από τέλος Νοεμβρίου») |
  | `formatTime` · `formatDayShortTime` · `formatClock` | 14:05 · 16 Νοε, 14:05 · 14:05:22 | when a record was written · the Overview clock |
  | `formatRelativeDays(days, lang)` | σήμερα, αύριο, σε 3 ημέρες, πριν από 3 ημέρες | a day counted from today |
  Where the formatter is handed on (a chart, a child's prop of type `DateFormat`), or for a look with no function of its
  own, `dateFormat(look, lang)` gives the cached one of `DATE_LOOKS` (`"day"`, `"dayShort"`, `"monthShort"`, `"weekday"`,
  `"weekdayShort"`, `"dayNumber"` …). A new look is added there, never built in a screen. `DateField` takes `PICKER_DAY`,
  `PICKER_MONTH` and `pickerLocale(lang)`. «Happened» dates (today or earlier): `isFutureDay(day, now?)` (an ISO day or a Date),
  `happenedDayError(iso, today?, stored?)` → `NOT_IN_FUTURE` (`validation.notInFuture`) or undefined;
  the writers' guard `refuseFutureDates(dates, { now?, stored? })` → `FutureDateError`, with
  `happenedLimit` (start of the day after tomorrow: a day of slack for time zones). Date helpers live
  here, never as local copies in forms.
  **The one rule for "a day" (2026-11-16):** a form READS a stored date as its local calendar day,
  `toISODay(value)` (it takes a Timestamp, a Date or a millis value), and SAVES a picked day as local
  midnight, `dayToDate(iso)` (= `parseISODay`, but an Invalid Date instead of null). Local midnight,
  not noon: almost every writer already stored it (no record or figure moves), it exists on both DST
  Sundays in Greece (clocks change at 03:00/04:00), and money code compares by local day. Older
  records at UTC midnight (`new Date("yyyy-MM-dd")`) still read as the right day. Never
  `toISOString().slice/split` or `new Date(values.x)` for a day — `shared/utils/dayValues.test.ts`
  fails on them outside dates.ts; tests on Greek time in `dates.dayRule.test.ts` and
  `EditTransactionModal.day.test.tsx`.
- `src/shared/types/IndexTypes.ts` — every shared record type (Transaction, Bill, Debt, InvestmentGoal …).

## Colours, type, spacing

| Kind of value | Comes from | Enforced by |
|---|---|---|
| Colours (roles: `--surface`, `--text`, `--brand`, `--income`, `--expense-text`, `--placeholder`, the menu's `--nav-group-*` …; 2 colourways × light/dark) | `src/styles/tokens.css` | `src/styles/contrast.test.ts` (≥ 8:1), `src/styles/noPureColours.test.ts` |
| Tone tints, chips, `.stat-head`, `.tone-tile` | `src/index.css` («Tones», «Chips») | — |
| The shared hover/focus of anything clickable: `.hover-card` (wash + edge) / `.hover-row` (wash only, ring inside); a module opts in with `composes: hover-card from global;` — never a `:hover` of its own. Bootstrap `a.card`/`button.card`/`.card[role=button]` get it by themselves. Colours `--hover-wash` / `--hover-edge` (and the bills paid cards `--paid-wash` / `--paid-edge`), stronger in light mode | `src/styles/theme.css` («The shared hover», «Hover and paid») | — |
| A choice inside a page or form (`Segmented`, `ViewSwitch`, `DensitySwitch` — R65): `--choice-track` (the grey group), `--choice-on` / `--choice-on-edge` (the chosen tint and edge, from the page's `--choice-group`); corners `--radius-choice` / `--radius-choice-item` and `--pad-choice` in shape.css. Their height, and every filter row's: `--control-h` (shape.css, R63). Chips (`YesNoChoice`, the planner's horizon pills, the list's range chips) keep `--segment-item*` / `--color-segment-active*` — change them here, not in a module | `src/styles/theme.css` (top, «Tabs, segments…») | `src/styles/contrast.test.ts` (`text-2`/`text` on `surface`) |
| A money dialog's header band `.tone-head-expense` / `.tone-head-income`, handed out by `moneyToneHead` (rule 15a) | `src/styles/theme.css` («A money dialog's tone goes on its HEADER») | `src/styles/contrast.test.ts` (`text` on «{tone} strong over surface») |
| Font sizes `--fs-caption…--fs-display`, spacing `--space-0…8`, motion `--motion-*` | `src/styles/shape.css` | `src/styles/typeScale.test.ts` (px exceptions listed by name) |
| Corners by KIND (`--radius-card` 16 · `tile` 14 · `button`/`field` 12 · `modal` 20 · `hero` 24 · `icon` 10 · `cell` 8 · `mark` 3 · `menu` · `popover` · `tooltip` · `pill` · `round` · `choice`), one dial `--radius-scale`; elevation `--shadow-sm` (card at rest, none in the dark) · `--shadow-md` (raised) · `--shadow-lg` (dialogs) | `src/styles/shape.css` | `src/styles/radiusTokens.test.ts` |
| Bootstrap wired to tokens; `.row-flash` (+ `.flash-new`; on a table row's cells), `.dialog-flight-*`, `.row-leaving`, `.card-flash` | `src/styles/theme.css` (`@layer theme` for one-class rules) | `src/styles/cssLayers.test.ts` |
| Layer order `app-important, app-base, bootstrap, theme` | top of `src/index.css` | `src/styles/cssLayers.test.ts` |
| Motion: keyframes in one file; reduced motion drops movement, endless loops use `var(--loop-play, running)` | `src/shared/motion/motion.css`, played by each stylesheet | `src/shared/motion/motionInOnePlace.test.ts`, `src/styles/reducedMotion.test.ts` |
| Green buttons, retry messages, page rules a test can see | — | `src/styles/uiConventions.test.ts` |
| Next / Save never grey for a missing answer (R45) — only saving, locked, unchanged, below zero, loading, or a named pick | each form | `src/styles/forwardButtons.test.ts` |

Order: Bootstrap class/variable → CSS module → plain CSS. Inline TSX sizes: `fontSize: "var(--fs-text)"`.
Account card skins (`src/features/accounts/accountTones.ts`) and flags (`src/shared/components/Flags.tsx`,
`GreekFlag`/`BritishFlag`) are the only places with fixed colours.

## Internals (no direct use in a feature)

- `src/shared/components/PageAddProvider.tsx`, `src/shared/components/UpdatePrompt.tsx`,
  `src/shared/hooks/useAppUpdate.ts`, `src/shared/components/modalMotion.ts` (`installModalMotion`) — app shell.
- `src/shared/hooks/useTheme.ts` — theme context (`useTheme`, `THEME_PREFERENCES`); use `ThemeSwitch` in UI.
- `src/shared/hooks/useRowFlash.ts` — under `useSavedFlash`.
- `src/shared/utils/offlinePolicy.ts` — the rule table behind `useOfflineGuard`.
- `src/lib/deltaSync.ts`, `src/lib/localStore.ts`, `src/lib/readMeter.ts`, `src/lib/queryClient.ts` — sync/cache plumbing.

## Known drift — fix, don't copy

Places that do not use the shared piece today. Do not copy them; fix one when you touch it.

1. **Hand-made `btn-group`** — `src/features/categories/CategoryModal.tsx:134`: the scope picker
   («Έξοδο / Έσοδο / Και τα δύο») is a Bootstrap `btn-group` of `color="secondary"` buttons (grey active).
   Should be `Segmented.module.css` (`.group .even`).
2. **Hand-rolled page header** — fixed 2026-11-19: every routed page of the signed-in app now draws the shared
   `PageHeader` card (`AccountsPage`'s own `Header` and `AddHeader` are gone; `TransactionPage` has a real title
   header and no longer keeps an `AddButton` beside the search field). `pageHeader.convention.test.ts` keeps it so.
   Still outside it on purpose: `LegalPage` (a public document, its own reading layout) and the sign-in /
   sign-up pages, which sit outside the app shell.
3. **Hand-rolled confirm dialogs** (no shared confirm; `ConfirmSheet` is the one to reuse/extract):
   `src/features/bills/BillsPage.tsx:1762`, `src/features/accounts/DeleteAccountModal.tsx`,
   `src/features/budget/components/InvestmentsShared.tsx:665` (`DeleteConfirmModal`),
   `src/features/transactions/components/DeleteTransactionModal.tsx`.
4. **Local currency formatting** — fixed 2026-11-16 (the transaction wizards, `ArrivedSheet`,
   `FuelDetailsPanel` now use `format(n, displayCurrency)`). `fuelTypes.ts` `formatUnitPrice` keeps its own
   3-decimal pump price, in the user's currency — legitimately different.
5. **Month ‹ › steppers hand-rolled** — `MonthCalendar.tsx:104` is the reference; the shared `MonthNav` (Business,
    Budgets) is the one to use for a page; copies still at `src/features/transactions/pages/LedgerPage.tsx:207`,
    `src/features/plannerPage/components/PlannerPeriod.tsx` (+ a month and a year to pick),
    `src/features/incomes/components/IncomeCalendar.tsx:135`,
    `src/features/transactions/components/TransactionCalendar.tsx:376`,
    `src/features/analytics/components/CategoryTrendCard.tsx:93`, `src/features/analytics/components/IncomesBillsCard.tsx:49`,
    `src/features/plannerPage/components/LineSpendSheet.tsx:87`, `src/features/calendar/components/MoneyTimeline.tsx:168`.
6. **reactstrap Dropdown** — `src/features/plannerPage/components/PlannerPaydayCard.tsx`
    (`UncontrolledDropdown`); `RowMenu.tsx` explains why Popper misplaces menus in this app.
7. **Switches inside forms** (rule: YES/NO tiles) — `src/features/accounts/ReviewCard.tsx:101` («adjust
    reading» switch on a wizard's review step). Settings toggles (`BillAlertSetting.tsx:131`) and
    `TwoWayCard.tsx:157` are page controls, not forms.
8. **Weekday as `<select>`** — `src/features/bills/AddBillModal.tsx:617` and
    `src/features/incomes/components/IncomeFormModal.tsx:314`: no shared weekday picker (the day-of-month one is
    `DayPicker`); a candidate for `Segmented`.
9. **Inline px/hard values** — `src/features/categories/FuelDetailsPanel.tsx` (`padding: "8px 12px"`) instead of
    `--space-*`.
10. **Footers still laid out by hand** (`ModalFooter` instead of `DialogFooter`) — the questions («Ακύρωση» + the red one:
    `BillsPage`, `InvestmentsShared` `DeleteConfirmModal`, `DeleteTransactionModal`, `ConfirmSheet`, `GoalDeleteModal`,
    `CategoryMergeModal`, `BusinessesTab`, `CategoryManager`, `PayeesTab`, the Settings sheets), and `CheckInModal`,
    `EditReadingModal` (two-row by design), `CustomRangeModal`, `HorizonPicker`, `PlanRowSheet`, `WelcomeTour`. None breaks
    rule 15b; move them to `DialogFooter` when you touch them.
11. **An underline strip as a filter** — `src/features/budget/components/GoalHistory.tsx`
    (`HistoryTabBar`, «Όλες · Καταθέσεις · Αναλήψεις» in a goal's history dialog): inline-styled underline
    buttons, no tab roles. A one-of-many filter, so `Segmented.module.css` (or `ViewSwitch`), not `PageTabs`.
