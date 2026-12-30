---
paths:
  - "src/**/*.tsx"
  - "src/**/*.css"
  - "src/i18n/**"
---

# UI rules — every screen

Find the piece you need in `docs/COMPONENTS.md` before writing any UI. If nothing fits, ask,
then add the new piece there in the same change. The owner's reasons: `docs/DECISIONS.md`.

## Every page looks like the others — MUST, not taste

The owner judges a new page by putting it next to the existing ones. Before writing a page,
open Goals (`GoalsWorkbench`) and Debts/Bills in the demo and copy their anatomy; before
calling it done, screenshot it beside them (320px and 1366px, light and dark, Greek) and fix
every difference you can see.

1. `PageShell` → the header: **`PageHeader`**, a full-bleed BAND — the square «+»
   (`AddButton`, icon only) pinned LEFT, then the `h1.h5` title and the one-line subtitle,
   actions right. **Signed in, the title is drawn in the top bar** (R72, owner's «Α», 2026-12-15 — plain words
   after a «live» dot, no icon, no pill) and **the band is a slim one** (R73): the page's icon (a mark, not a button) and its short
   description left; right, the tabs and then the page's add as a round «+» (`AddRound`, its words on hover) — never a pill beside the tabs.
   On a phone only the tabs (the floating «+» adds); a page without tabs has no band there. Titles in the bar are
   the menu's names («Επισκόπηση», «Προγραμματισμός»). The demo keeps the full band with its title. A page never draws a title of its own in the bar — `PageHeader` does it. Never a text button («+ Κάτι») above or below the title, and never a gap,
   a radius or a card edge around the band (rule 8).
2. **Page tabs are a dark PILL on a rounded track, at the band's foot** (owner's «Α», 2026-12-14, R61 —
   «pills tabs στα header με σκούρο χρώμα το active και animation») — `PageTabs` inside `PageHeader`, the
   ONE tab look on every page (state tabs or child-route links): the pill is the page's menu-group colour
   with near-white words, the same by day and by night, and slides from tab to tab, from page to page too.
   **The words always show**; every tab has an `icon`, drawn only where the whole row fits with them
   (measured). One row: it tightens, then scrolls sideways on the narrowest phone, never wraps, never cuts a
   word. So keep a tab's word short. Slim: 32px tabs, 13px words (owner, 2026-12-15: «υπερβολικά ογκώδη»).
   Adding is never a tab: it is the band's round «+» (`AddRound`), which opens the page's dialog. Never below
   tiles or a month bar. Overview
   first. Anything that belongs to one tab (tiles, month ‹ ›, charts) lives inside that tab's
   panel. The open tab is kept in the address (`?tab=`). **A section is ONE menu entry and its
   pages are the header's tabs** (owner, 2026-12-04): Συναλλαγές, Έσοδα, Πάγια, Ημερολόγιο use
   `SectionTabs` (link tabs, each page its own address, counts on the tab). The header holds
   that ONE row; what a page shows inside itself (views, «Απλό · Κανονικό · Αναλυτικό») goes
   below the header, in the page — never a second row in the band.
3. Tiles, cards, rows, chips: reuse an existing page's components/classes (`MoneyTile` for a figure, `.stat-head`, `RowMenu`, `InfoLegend`) — no new look for the same
   thing. **Clickable cards/rows use the shared hover** (owner, 2026-11-17): `composes: hover-card` /
   `hover-row from global` (theme.css) — calm brand wash (+ edge on a card), the same on keyboard focus;
   never an ad-hoc `:hover` background or border of a page's own.
4. Buttons: only `ActionButton` (`src/shared/buttons`, R21.2), by what the button DOES (`intent`), never a colour:
   every save / submit / confirm and «Ήρθε» / «Πληρώθηκε» is the filled brand, never green; cancel/back outlined;
   delete is `DeleteButton`, never one of a page's own (`buttonsFromKit.test.ts`); at most ONE filled button per window (15b). A choice
   between options uses the shared segmented control or choice tiles — never a hand-made
   Bootstrap `btn-group`.
5. Required fields show the shared required mark (`RequiredMark`); optional ones don't.
6. **Never show a "didn't load / try again" message.** Failed loads retry silently
   (`installQueryAutoRetry`); the skeleton shows 8 s at most (`usePageLoad`, `SKELETON_MAX_MS`),
   then the page's frame and add with `PageWaiting`; never an empty state that isn't true. The
   user should never have to retry anything. **Nothing that acts on the account's data is pressable
   before that data has come** (owner, 2026-12-08, R51): `useDataReady()` — the floating «+», every
   page's «+» (`PageHeader` does it), the account menu (Settings, signing out), resetting data,
   deleting the account — shut with «Φορτώνουν τα δεδομένα σου…». A new action reads it too.
7. Empty state = an invitation with the page's add, not an apology.
8. **The page header is the shared BAND** (owner, 2026-11-24, «option Β» — «να πιάνει από άκρη
   σε άκρη, κολλημένο με το από πάνω»; it was a soft card from 2026-11-19): one `PageHeader` on
   the page's `--surface`, flush against the top bar — no radius, no shadow, no margin above it —
   running the full width of the content area (edge to edge on a phone, and from the sidebar to
   the right edge on a desktop), with «+» left, title, one-line subtitle, actions right and the
   page's ONE row of tabs/selectors at its foot (rule 2). Its one hairline is its
   bottom edge; below it the page keeps its normal padding. Not sticky. The notch is the top
   bar's business — a page never re-adds `env(safe-area-inset-top)`. Never a header of a page's
   own. (The one form page, «Νέο κλείσιμο», is `PageShell.form-page`: the
   shell there IS a rounded surface card, so the band keeps to its gutter instead of bleeding
   past its corners — `PageShell.module.css`.)
9. **A record with its own history and actions opens as a PAGE**, not a big dialog (owner,
   2026-11-17 — debts person/loan): title «Section › Name», «‹ Πίσω», its tabs; actions open as a
   step, never a dialog on a dialog.
10. **Dense lists offer «Απλό · Κανονικό · Αναλυτικό»** with the shared `DensitySwitch`/`useDensity`
    (remembered per device). The record's header never changes with density; extra detail goes in
    the card's foot.
11. **A choice inside a page or a form is ONE grey group** (owner's «Γ», 2026-12-15, R65): `Segmented`,
    `ViewSwitch`, `DensitySwitch` — squarer than the header's round tabs, the chosen option a soft tint of the
    page's group colour with an edge, and **it slides** to the new option (`ChoiceSlides`, automatic). Every new
    choice uses these pieces — never a group of its own — and every change of what is chosen moves, never jumps.
12. **Card titles read as titles**: larger than body text (`.stat-head` / the stat label size), never
    a small bold line (owner, 2026-11-19).
13. **Charts carry their scale**: amounts on an axis with dashed horizontal guide lines running across
    the whole chart, like the cash-flow chart, so a value reads at a glance (owner, 2026-11-19): `GUIDE_LINES` (`chartTheme.test.ts`).
14. **Status is an icon + a word, never colour alone**: ✓ paid/done (green), «!» due but in time
    (amber), ⚠ late (red), each with an accessible label (owner, 2026-11-17).
15a. **A dialog's money tone goes on its HEADER, not its body** (owner, 2026-11-19): a dialog about money owed / going out tints its header red, money coming in / owed to me green (the tone tokens); the body stays the normal surface so red and green figures inside stay readable. A goal's or an investment's own move wears its own tone (`moneyToneHead("goal" | "invest")`), a loan's money none. Everywhere — debts, transactions, transfers, goals.
15c. **Every wizard review number has explanatory text under it** — MUST, for every existing and future wizard (owner, 2026-11-19): a figure alone is never enough; one short line under it says what it is/how it's made up. The last step of every form is `FormCheck` ([form:check]): the important first, on an edit only what changes, what was left empty in one sentence.
15d. **Where money is taken FROM an account, one with nothing to give is grey and cannot be pressed** — current and future forms: `AccountPicker` does it, a screen that draws its own cards uses `useEmptyCards` + `EmptyCardsLine`. The exceptions: DECISIONS `[account:empty]`.
15b. **A window's buttons** (owner, 2026-12-25, `windowButtons.test.ts`), all in `DialogFooter`:
   - **A form or wizard**: `back` left, the forward button right. **No delete in it**; the test lists the exceptions, each with why.
   - **A window that SHOWS a record**: the one or two things pressed most in the footer (`main`), ONE of them filled; everything else
     a row of an `ActionList` in the body — icon, word, a line saying what it does — delete last (`<DeleteButton row />`).
     With only delete and ONE more: no list, `remove` left, the other right. A bill's window turns to its list («Ενέργειες», [bill:window]).
   - **Delete always has its word** in a window; `iconOnly` is for a row of a dense list. **No «Κλείσιμο»** where the header has its ×.
   - **Cancel or × in a window opened from another brings that one back** ([window:back]); done, all close: `useWayBack`. A page that swaps one
     window for another without it is a bug.
   - Buttons of one footer are equally tall; Back / Cancel never wrap, Save takes the room left (hand them over bare, no `<div>`).
15. **View-only vs actions**: a page or tab that only shows (e.g. a month overview) has no edit
    actions; actions live where the records are managed (owner, 2026-11-19).
16. **Ένας τίτλος διαλόγου, ένα μέγεθος: ο τίτλος μπαίνει στο `ModalHeader` χωρίς δικό του
    font-size** (owner, 2026-11-23 — «στον προγραμματισμό ο τίτλος του modal δεν είναι ίδιος με
    τους άλλους»). Half the dialogs wrapped their title in a `--fs-lead` span, 14px against the
    `.modal-title`'s own 20px. A wrapper `<span>` may still carry flex, a gap, an icon or
    `textTransform` — never a size. A second line UNDER the title may be smaller (a subtitle).
    Long titles wrap, never cut (`.modal-title` is `overflow-wrap: anywhere`, theme.css).
    `uiConventions.test.ts` fails on an inline `fontSize` in a header's opening tag or first line.

17. **A wizard shows every step's WORD, at every width** — MUST, for every wizard that exists
    and every one built later (owner, 2026-11-24): `WizardSteps`, the straight rail, the number
    in the dot and the name under it; a step passed turns ✓ and the line fills — forward and back
    both move, never jump (R60, owner's «Β», 2026-12-20). On a phone with 4+ steps the dots shrink to make room and
    a word that still does not fit is cut with «…» (the button keeps it whole for a screen
    reader); never hide the words for a «Βήμα 2/5 · …» line. The reader must see the whole path
    before starting.
18. **A dialog never takes the whole phone screen** (owner, 2026-11-24): no `fullscreen` on a
    form dialog — `centered scrollable`, like every other one. **With steps it keeps its top and only grows** ([wizard:height];
    `WizardSteps` does it): never a height or a position of a wizard's own.
19. **A picker inside a dialog takes its height from the SCREEN**, not from a fixed number
    (owner, 2026-11-24): `max-height: min(52vh, …)` and it scrolls inside itself, so a phone
    shows several rows of categories/cards instead of two. Same for every future picker.

20. **An answer counts only while it is marked on screen** (owner, 2026-11-24): a step the
    reader goes BACK to is being asked again — its tiles show nothing picked, the dialog's tone
    band loses its colour, the title goes back to the neutral one, and Next does not pass until
    the question is answered again, even with the same answer. The stored VALUE is kept, so
    tapping the same answer loses nothing that was filled in after it. Applies to every wizard
    that asks the kind/direction inside itself (`AddTransactionModal`, planner `EntryEditor`).

21. **A page or section name says what is IN it** (owner, 2026-11-24): «Ημερολόγιο» under
    «Ημερολόγιο» told the reader nothing. A parent entry may stay general; every page under it,
    and every page's own `PageHeader` title, names what that page lists — «Πληρωμές & έσοδα»,
    «Ημερολόγιο συναλλαγών», «Δικαιούχοι», «Κατηγορίες».
22. **No account goes below zero, and it is checked where the AMOUNT is typed** — MUST, every
    form that takes money out, corrections too (owner, 2026-11-24): `useSpendCheck` + `SpendNote`, Next and Save
    refused while it is short, in the kind's own words (cash is not in the pocket; a card's balance may
    just be behind). The card and the day come first, so the check belongs on the amount step and must
    re-run when any of them changes — never only on the card step. Pass it the `day` (one the last reading has counted is
    not weighed) and, on a correction, the record it `replaces` (only the difference is asked). `SpendNote` brings the way to the card's page with it (`SpendRefusal`; give it `onLeave`, the dialog's close). An account whose balance is
    unknown is never refused on a guess. **Except a card marked «can go below 0»** (R16, owner's «Β»,
    2026-12-08 — a credit card or overdraft, asked on the card form, banks only): it is told where it
    lands (`below`, a plain note, saved) and refused only past its optional limit. Unanswered = «Όχι».
23. **A page shows ONE period, stepped with ‹ ›** (owner, 2026-11-24): no «3 μήνες / 6 μήνες /
    Έτος» rails that only make a longer scroll. Where a longer view is genuinely wanted, ask
    him first.

**These rules are the default for everything built from now on**, not a list of past fixes
(owner, 2026-11-24): a new wizard, quick action, «+», dialog, header, list card or calendar
copies them without being told, and the choices he made from mockups (docs/DECISIONS.md, «How
it looks») are part of that default — they are not one-off fixes to those screens.

`src/styles/uiConventions.test.ts` enforces what a test can see; the rest is checked by the
side-by-side screenshots.

## Forms and records

- **Add / record / edit forms are wizards**: numbered steps (`WizardSteps`), a final review
  step that shows every figure, Save only on review, no delete (15b), `{...FORM_MODAL}` (no
  close on backdrop). **A tap CHOOSES, Next MOVES ON** — no choice turns the page by itself
  (owner, 2026-11-27) — **except the transaction forms** (`AddTransactionModal`,
  `EditTransactionModal`): there a tap on the kind, the category or the card moves on at once,
  because a transaction is entered fast (owner, 2026-12-02: «είναι γρήγορα transactions»).
  **Next / Save are always there and pressable** (owner, 2026-11-30): pressed with something missing, they
  refuse AND say what — the field turns red with a line under it naming what it needs, and shakes; the first has the focus (`ActionButton` does the last two). `FormFeedback` shows only right after the input itself: under a field that wraps its own (`DateField`, `PayeeInput`) the line needs `d-block`, and it is always this one, never a line of the form's own look: that would not shake (`wrongFieldSaysWhy.test.ts`). Never hidden,
  never grey with nothing to say why. One exception: a step that is a single pick (Έξοδο / Έσοδο, a
  category) keeps Next grey until something is picked — there, what is missing is plain to see. Grey is
  allowed only for a reason on screen: saving, offline-locked, nothing changed, the card would go below zero,
  still loading (`src/styles/forwardButtons.test.ts` reads every primary/submit button; a real new pick is
  named there with its reason). A yes/no question inside a step is two choice tiles (`MoneyMovedPicker`,
  `YesNoChoice`); picking «Ναι» reveals what it needs in the same step. No switches.
- **Order inside a form: WHERE and WHEN before HOW MUCH** — the card / cash / account first, then the day, then
  the amount (R82, 2026-12-24); a day on the amount's own step sits beside it.
- **A yes/no choice starts on «Ναι»** (picked by default) — except a choice that would take
  money from a card or erase records: never pre-pick a card or an answer that moves money out
  (the inventory: `docs/DECISIONS.md` «Yes/no starts on «Ναι»»).
- **Dates: what HAPPENED is today or earlier** — MUST (owner, 2026-11-14): transactions (new,
  edit, quick add), transfers, goal/investment deposits and withdrawals, «πλήρωσε για μένα»,
  the day a debt began, repayments, forgiveness, bill payments («Πληρώθηκε», settling overdue,
  payment corrections), «Ήρθε» and its corrections, bank readings and gap records, business
  closings, a goal's close/spent day. Their `DateField` carries `happened` (future days greyed,
  from `useToday`) AND the form checks the value (`happenedDayError` / `isFutureDay`,
  `shared/utils/dates.ts`, message `validation.notInFuture`); the money writers refuse it too
  (`refuseFutureDates`). PLANNED dates may be in the future: bill due/start/anchor, income
  schedules, goal deadline and planFrom, debt due date, planner lines/occurrences, pauses,
  «from month». A record already stored with a future day still opens and saves: only a day
  that is CHANGED must be today or earlier, and an unchanged day is not sent again. A new
  `<DateField>` must be sorted into one kind in `dateFieldKinds.test.ts`.
- **No prefilled text**: fields start empty with a placeholder only; an edit shows the stored
  values; a fallback name, if needed, is applied at save and shown in the review. Controls
  inside a form rest on the inputs' `--surface`, never a beige page tone.
- **Every change that reaches Firestore is confirmed**: a delete dialog (`DeleteButton`), a
  before → after summary for edits, the wizard's review for new records. Bulk or cascading
  deletes say what else goes with them and how many.
- **Addresses carry no personal data** — MUST: a URL holds only page names, tabs and OPAQUE ids (Firestore document ids, or a hash of a name for things with no document, e.g. a debt person). Never a name, amount, email or description in a path or query: page views go to Analytics and links end up in history and screenshots.
- **Viewing a record** opens a read-only view first; editing is a step from there.
- **Every new / edit / delete shows a toast** when it is done — MUST, no exceptions (a delete
  says what went, e.g. «Ο στόχος διαγράφηκε», through `toastDeleted`). Toasts per `src/lib/toastDefaults.ts`.
- **No change, no Save** — MUST: an edit form's Save stays disabled (with a short «Δεν άλλαξε
  τίποτα» hint) until a value really differs from what is stored — compared after trimming
  and normalising (numbers as numbers, dates as days), and going back to the original value
  disables it again. A new-record form can't be saved until its required answers are given.
  Nothing reaches Firestore for a save that changes nothing.
- **An action runs once, and the screen never hangs** — MUST (refined 2026-11-13 after a save
  hung 15 s on his iPhone with no toast):
  - **New / edit = never wait for the server.** The record goes on screen at once (optimistic
    cache patch), the dialog closes, the success toast shows; the write lands in the
    background. A later refusal → error toast + the screen put back (`saveWithoutWaiting`).
  - **Online-only actions (deletes, bulk)** lock their controls while they run, but **7 s at
    most**: then the dialog lets go with «Συνεχίζει — θα σου πούμε μόλις γίνει», the record
    stays marked as pending (its row/actions disabled, everywhere it shows, Overview included),
    and the real result arrives as a toast later.
  - Nothing runs twice (`useOnceMutation`/`useRunOnce`); success only when it really happened;
    never an error toast for something that went through.
- **Every successful submit answers** through `src/shared/feedback/saveFeedback.ts` (reference:
  `AddTransactionModal`): `celebrateSave({ kind: "new" | "edit", collection, id, milestone })` in the form after
  the save; `useSavedFlash(collection, ids)` + `className={flashClass(row.id)}` on the list (every row, so it can be
  found). **A dialog goes back to its place** (owner's «Α», 2026-12-14, R55): it flies into the row it made or
  changed, which lights; after a delete it fades and the row turns red and slides away while the list closes the
  gap (`answerOrLetGo` does it; a delete that does not wait calls `sendOff` first). Same in every dialog and list,
  never one of its own.
  `milestone: true` only for a goal reached or a debt paid off. Toasts per
  `src/lib/toastDefaults.ts`.
- **Names** users type are trimmed and compared ignoring case, accents and extra spaces; a
  near-duplicate (or the same word in Greeklish) is offered (`NameCheck`), never silently made.
- **The floating «+»** on a page with its own add (`usePageAdd`) asks first — a small menu over it, «Τι θες να
  προσθέσεις;»: the page's new, then «Νέα συναλλαγή» (owner's «Α», 2026-12-08); elsewhere it opens a new transaction.
  The square «+» in the page's header opens the page's own add directly.
- In-page views: `ViewSwitch`. Section titles `.stat-head`. Legends behind ⓘ (`InfoLegend`).
  Row actions `RowMenu`. Lists of names `ManageList`. Long lists in pages (`useLoadMore`).

## Styling

- Bootstrap classes and variables first → a CSS module only for what Bootstrap can't do →
  plain CSS last.
- **Bootstrap sits in `@layer bootstrap`** (top of index.css): any app rule beats it — never
  double a class to win. theme.css's one-class rules on Bootstrap pieces are in `@layer theme`.
  An app `!important` goes inside `@layer app-important { … }` (`cssLayers.test.ts`).
- **Colours only from `src/styles/tokens.css`**, as roles (`--surface`, `--text`, `--brand`,
  `--income`, `--expense-text` …), never hex. Changing the brand colour must be a one-line
  change there. Tone colours through `toneChip` and the tone scale in index.css.
- **On a phone every typed field is 16px** (`--fs-body`, index.css, touch screens only; owner,
  2026-12-02): iOS zooms into any field under 16px on a tap. Never block pinch-zoom in the viewport
  tag instead, and never give a field a smaller size that beats this rule.
- **Font sizes only from the `--fs-*` tokens** in `src/styles/shape.css` (caption 11 / small 12 /
  text 13 / lead 14 / body 16 / figure 18 / title 20 / display 24; inline TSX
  `fontSize: "var(--fs-text)"`). px only for the exceptions named in `typeScale.test.ts`.
  `shape.css` also holds radius, spacing, shadows and motion.
- **A row of filters is one height** — `--control-h` (shape.css, R63, owner 2026-12-15: «ίδιο ύψος τα search με τα
  υπόλοιπα»): `SearchInput`, a small select, a choice group (`Segmented`/`ViewSwitch`, items = it less the group's
  padding), the ‹ › of a period, a button beside them. Never a px height of a control's own in a filter row.
- **Nothing stretched across a wide screen** (R69, owner 2026-12-26: «Στήλες»): rows and cards go side by side with `WideColumns.module.css`
  (`columns`) — two on a laptop, three on a large screen; a page's search stops at 20rem (`SearchInput` without `block`), filters keep their own
  width, a month's ‹ › stay by its name, and a figure sits beside its word, not at the far end of the page. A phone changes in nothing.
  Look at 1366 and 1920. `wideScreens.test.ts`.
- **Every corner names its KIND** (R21.1, the kit sheet approved 2026-12-20): `var(--radius-card)` (16) · `tile` (14) ·
  `button` / `field` (12) · `modal` (20) · `hero` (24) · `menu` · `popover` · `tooltip` · `icon` (10) · `cell` (8: a day or
  month in a grid) · `mark` (3: bars, fills, swatches) · `pill` / `chip` / `progress` · `round` · `choice` / `choice-item` — never
  a size and never a px/rem, in CSS and in inline styles alike. Something inside something rounded takes the outer's corner
  less the room between: `calc(var(--radius-card) - 6px)` (R70). `--radius-scale` in `shape.css` is the one dial for the
  whole app. `radiusTokens.test.ts` holds it.
- **Elevation is four levels** (R21.1): 0 flat (page, list rows) · 1 a card at rest `--shadow-sm` · 2 raised (hover, menus)
  `--shadow-md` · 3 dialogs `--shadow-lg`. By day a shadow AND the hairline; in the dark none at rest (`--shadow-sm` is
  `none` there) — the lighter surface does it.
- Never pure white or pure black. Decorative gradients run dark top-left → light bottom-right.
- Text pairs ≥ 8:1 (`contrast.test.ts`); the red #C4302B and green #12855A in light mode are the
  named AA exceptions, and so is the shell's lettering on a menu group's colour (owner's «Ζωντανό», 2026-12-10).
  One red and one green, everywhere. A field's example text is `--placeholder` (≥ 4.5:1,
  plainly fainter than what is typed — owner's «Α», 2026-12-08): every placeholder, never `--text-2` or an opacity.
- Money figures through the shared currency formatter; they never wrap; signs − out / + in.
  **A date is «6 Σεπ 2026» / "6 Sep 2026"**, «6 Σεπ» where the year is plain, through the shared formatters in
  `shared/utils/dates.ts` (`formatDay`, `formatDayShort`, `formatMonthYear` …) — never one of a screen's own.
  Never a typed «€» (the user's money may be $ or £): an input suffix is `currencySymbol` /
  `useCurrencyConverter().symbol`, a figure in a string is `{{amount}}` (`currency.test.ts`).
  **Every amount field is `MoneyInput`** (`docs/COMPONENTS.md`): the sign in a grey cell at the END of
  the field, in the currency the figure is typed in — never «(EUR)» in a label, never a form's own
  currency `InputGroupText` (owner, 2026-11-26).
  **A number with decimals is typed into `DecimalInput`** (inside `MoneyInput` already): «3,44» and «3.44»
  both work, on every phone, and with no digit yet the form holds nothing, never NaN — never `type="number"` for decimals (iOS refuses the comma; owner, 2026-11-30).
  **Every search is `SearchInput` + `matchesQuery`** (`shared/utils/search.ts`): accents, case and
  Greeklish never matter, the same in every box (owner, 2026-11-30).
  Long words in labels wrap. Never truncate a name or a deadline (`narrowScreens.test.ts`).
- **What changes moves** ([motion:changes]): a total or a tile in `RollingFigure`, what a ‹ › steps in `StepSlide` (`WizardSteps` and `PageTabs` do it for a wizard's steps and a page's tabs), a list sorted or
  filtered in `RowsShift`. **On every page it also arrives**, once for each tab, the first time it is opened ([motion:arrival]): every new figure of a card, a tile or a heading goes in `RollingFigure`, a Recharts chart takes
  `useDrawnChart`, a bar of our own `useGrow` (`arrives.test.ts`). The press of a button or a card is theme.css's — never a `:active` scale of a component's own.
- Reduced motion drops movement, not fades (the shell's colour ring is a colour change, not movement, and plays for
  everyone — owner, 2026-12-10; the exceptions: the goal tanks' wave, the welcome bar, the arrival of figures and charts, a wrong field's shake and that of a window that does not close,
  `reducedMotion.test.ts`). Every endless animation declares
  `animation-play-state: var(--loop-play, running)` (Settings → «Κινούμενα εφέ»).
- Every string in Greek AND English (`src/i18n/locales`); add keys without reordering the
  files; check both at 320–1366px.
