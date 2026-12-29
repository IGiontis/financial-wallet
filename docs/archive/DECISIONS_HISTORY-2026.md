# Αποφάσεις που αντικαταστάθηκαν — 2026

Όταν μια νέα απόφαση αντικαθιστά μια παλιά στο `docs/DECISIONS.md`, το παλιό κείμενο έρχεται εδώ
αυτούσιο, με το κλειδί του θέματος και την ημερομηνία που αντικαταστάθηκε. Τα πιο νέα πάνω.
Οι agents ΔΕΝ διαβάζουν αυτό το αρχείο ολόκληρο, μόνο το ψάχνουν όταν ο Ηλίας ρωτήσει για το παρελθόν.

## [names:layout] — το φίλτρο «Στις προτάσεις», αντικαταστάθηκε 2026-12-29 από [names:suggested]

- **Payees = option Α** — compact cards in a grid (4 per row desktop, 2 on phones) with filter chips «Όλοι · Στις προτάσεις · Διπλοί».

## [goal:card-buttons] — το «Ιστορικό» ήταν τέταρτο κουμπί, αντικαταστάθηκε 2026-12-29

- **[goal:card-buttons] The buttons of a goal's card are told apart by what they do** (owner, 2026-12-26: «τα 3 κουμπιά έχουν
  ίδιο ακριβώς στυλ που δεν είναι σωστό»). Picked Α of three: the deposit filled, «Έξοδο» in the expense colour, «Ανάληψη» outlined,
  «Ιστορικό» a dashed outline (the same day, instead of a word with no box: «να μην είναι έτσι στεγνό»); an icon on the last three.
  The dashed look is the kit's own (`dashed`), for wherever it is needed. Rejected: Β the expense in the page's colour, Γ two buttons and the history as an icon on top.

## Κάρτα κάτω από το 0 — η ερώτηση με «Ναι/Όχι», αντικαταστάθηκε 2026-12-28 από το `[account:type]`

- **A card answered «Μπορεί να πάει κάτω από το 0;» = «Ναι»** (asked on the card form in place of «κύρια τράπεζα;», banks only, unanswered = «Όχι»).

## [motion:arrival] — μετρούσαν μόνο στο πρώτο tab, όσο άνοιγε η σελίδα, αντικαταστάθηκε 2026-12-28

- **[motion:arrival] On every page the figures count up and the charts are drawn** (owner, 2026-12-26, R118: «να είναι common παντού σε όλη την εφαρμογή …
  όπου έχουμε κάρτες μπήκαν / βγήκαν, και στις μελλοντικές»; first asked for the Overview and Statistics, R117). Once, as each is first seen: from zero to its
  value, a bar from its foot or its left end, a line and a ring from their start (0,9 s). One place turns it on, `PageArrival` round the pages in
  `MainLayout`, so a new page has it by itself. **Only as the page opens** (owner, 2026-12-27: «μόνο το initial θα έπρεπε να κάνει count up, όχι συνέχεια»): another tab or view
  of it is whole at once, the first one too when gone back to; so is the month a ‹ › brings, and a change moves as everywhere ([motion:changes]). It plays where the
  device asks for less motion too (the owner's PC does); «Κινούμενα εφέ: Όχι» stops it. Still: the rows of a list of records, a form, a sentence, a table,
  a tooltip, what follows the finger. The tanks of a goal's card move only with a save.

## [planner:limit] — το όριο έμενε κρατημένο όλο ως το τέλος του μήνα, αντικαταστάθηκε 2026-12-27

- **[planner:limit] Allocation merged into the Planner** (2026-10-19, option B). A Planner line with categories
  is a **limit**: rest of the month = max(limit − spent − its bills still to pay, 0). `/allocation` → `/planner`.
  *Don't:* bring back a separate budgeting screen. **A bill in a limit's category is paid out of the limit** (owner,
  2026-12-14, R59: «συμφωνώ» to Α of three): every month the limit and its bills cost the more of the two, before
  the bill is paid as after — it used to cost limit + bill until paid, and the chart jumped up on payment. Bills
  switched off take nothing from it. «Προϋπολογισμοί» are unchanged (a paid bill is spending there, as before); the
  limit's window in the Planner says what of it waits for bills. Under the limit the chart rises when the month turns
  (until then the whole limit stays set aside); past it, it falls at once. Rejected: Β limits leave bills out, Γ a
  note only. Both pages read the app's one day (`useToday`), so «~€/μέρα» and the plan move on at midnight.

## [motion:changes] — «όχι μέτρημα στην άφιξη της σελίδας», αντικαταστάθηκε 2026-12-26 από το `[motion:arrival]`

- *Don't:* roll the figures of a list's rows, or count up on the page's arrival.

## [bills:list], [bills:views] — τέσσερις εγγραφές έγιναν δύο (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)· οι κάρτες ανά μήνα αντικαταστάθηκαν 2026-11-17, η γραμμή «last paid» 2026-11-19 από τα δύο κουτάκια

- **Bills list = direction 2 «Ταινία ημερομηνιών»** (2026-11-16, three interactive mockups): each bill led by its DAY (a small pocket-calendar block, red when late), grouped by month, name + amount; a shared density switch «Απλό · Κανονικό · Πλήρες» (remembered per device): Απλό = day, name, amount; Κανονικό = + tags (late, cadence, range) and last payment; Πλήρες = + facts (last · each time · next) and the 6-month strip. Calm, airy, not stacked. Desktop: two months side by side. He confirmed: «στα πάγια διάλεξα το χρονολόγιο» — the date-led timeline IS the bills list. Planned with it unless he objects: views 7 → 4 (Λίστα/Χρονολόγιο with density · Ο μήνας · Η χρονιά), one line per payment on phones.
  *Built 2026-11-17:* the list strip with density (the shared `DensitySwitch`, so its third word is «Αναλυτικό», not «Πλήρες» — one word on every page); views 7 → 3 (he dropped «Χρονολόγιο» the same day): «Λίστα · Ο μήνας · Η χρονιά» («Η χρονιά» = the twelve months ahead + what each bill costs a year, so neither old view is lost); a remembered old view opens the one that took it in, the timeline/tree the list. Views left and density right on one row from 992px, both fixed: off «Λίστα» the density keeps its room, hidden — he disliked the controls moving. The bill sheet: «Πληρώθηκε» in its foot, the other actions as rows (`[button:actions]`). The figures are the ones the old list showed (the month grouping is gone — see the next entry).
- **2026-11-17: bills are one card per BILL; all unpaid dates listed inside** (owner — he had two unpaid periods of the water bill, every 2 months, and saw one row led by one day with the total; nothing said there were two). Month cards turned inside out: a card per bill, its head = icon · name · figure, the same at every density; inside, one line per date led by the same pocket-calendar day block (red past its deadline) and what it is — «Απλήρωτος · 38,60 €» (one line per unpaid period), «Πληρώθηκε · …», «Επόμενος · ~…», «Ξεκινά», «Σταμάτησε», «Συνεχίζει», «Τελευταία πληρωμή»; at each line's right a status icon with its label (✓ green paid · «!» amber due and still in time · ⚠ red late — the chips' tones, never colour alone). Paid cards on a very soft green ground with a thin green edge (`--paid-wash`/`--paid-edge`, stronger in light mode). Section titles in the app's section-title size (`--stat-label-size`). Cards sit in the sections with their totals, earliest date first, two side by side where each gets 22rem. Density adds only to a band at the card's FOOT, under the dated lines: Απλό = head + dated lines; Κανονικό = + chips/cadence/range/last paid; Αναλυτικό = + the three figures and the 6-month strip. Hover/focus = a calm brand wash + brand edge, visibly unlike the card in both themes — he liked it, and it became the app's ONE hover for every clickable card/row (`.hover-card` / `.hover-row`, `--hover-wash` / `--hover-edge`; COMPONENTS «Colours, type, spacing»). **Rule:** a late card's lines add up to its figure (what it owes now); a section's total stays current periods only, so it can be less than its cards added up when a bill is behind. *Don't:* group by month again, or show a late bill by one date.
- **Bills list, refined (2026-11-17):** keep the date-strip look he liked, but ONE CARD PER BILL: header = bill name + total; inside, one row per date/period led by the day block, with a short status text instead of the name («Απλήρωτος · 38,60 €», «Πληρώθηκε · 81,70 €», «Επόμενος …»). A bill with 2 unpaid periods shows both rows. Density word: «Αναλυτικό» (shared with Debts).
- **Bills «Κανονικό» (2026-11-19, he confirmed the mockup):** header as now; middle = the unpaid periods (or the current one when paid) with their day blocks, as now; FOOTER = two boxes side by side, each with a day block — «Προηγούμενος» (date the last bill was paid + amount, green block) and «Επόμενος» (next due date + amount, dashed empty block). «Απλό» has no footer; «Αναλυτικό» adds the three figures and the 6-month strip below. Coloured dots: a general idea for elsewhere.

## [header:band] — η κάρτα αντικαταστάθηκε 2026-11-24 από την μπάρα άκρη σε άκρη (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- **Page header = option Α, a card** (2026-11-19, mockups): one shared PageHeader on every page — a soft card (cards' surface + edge) holding «+» left, title, subtitle, right-side actions, and the page's tabs/selectors INSIDE the same card.
- Replaces the header card of 2026-11-19.

## [page:same-look] — μέρος του αντικαταστάθηκε 2026-11-24 (`[header:band]`) και 2026-12-15 (`[header:title-bar]`) (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- `AddHeader` with the square «+» left;
  page tabs straight under the header;

## [header:title-bar] — η πρώτη μορφή, αντικαταστάθηκε την ίδια μέρα, 2026-12-15 (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- Built first as «Α» of three (tabs left, the square «+» right,
  no description) and changed the same day: «δεν μου αρέσει δεξιά το πεταμένο κουμπί … μια ελαφριά περιγραφή αριστερά
  και δεξιά να είναι πάντα τα tabs».

## [header:tabs], [nav:section-tabs] — το «Νέα» ως καρτέλα, αντικαταστάθηκε 2026-12-15 (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- «Νέα» was first a filled pill apart from the tabs (R62, «Α»), then —
- Συναλλαγές («Νέα · Όλες · Βιβλίο
  κινήσεων»)

## [choice:group] — αντικαταστάθηκε 2026-12-15 (R65: όχι πια στο χρώμα της μάρκας)· το «ποτέ δικό σου Bootstrap group» μένει στην εγγραφή (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- **Choices inside forms use the shared segmented control** (2026-11-12), the chosen one in
  the brand colour — never a hand-made grey Bootstrap button group.
- Replaces «an option not chosen sits on the cards' white»
  (2026-11-19).

## [forms:order], [form:yes-no], [save:never-hangs] — μοιράστηκε στις τρεις· το «an action waits for its answer» για νέα/επεξεργασία αντικαταστάθηκε 2026-11-13 (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- **Forms and actions (2026-11-12, MUST):** the card/cash/account is chosen BEFORE the amount,
  everywhere; a yes/no choice starts on «Ναι» (never pre-pick something that takes money from
  a card); every new/edit/delete shows a toast; an action waits for its answer — buttons
  locked while it runs (he could press «delete goal» twice and saw an error for an action that
  had gone through), honest success/failure.

## [form:no-change] — μέρος του αντικαταστάθηκε 2026-11-30 από το `[form:next-always]` (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- every edit form's Save stays disabled until something really changed; new-record forms until the required answers are there.

## [form:yes-no] — μέρος του αντικαταστάθηκε 2026-12-08 (R16: η ερώτηση έφυγε, `[money:below-zero]`) (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- *Left unpicked:* «Είναι ο κύριος
  λογαριασμός;» on a new card (Ναι moves every record without a card onto it — money between cards);

## [debts:overview], [page:views] — το παράθυρο του χρέους αντικαταστάθηκε 2026-11-17 από δική του σελίδα (`[debts:own-page]`) (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- **Debts & loans redesign = option Β «Ζυγαριά»** (2026-11-16, mockups; logic unchanged): AddHeader, PageTabs «Επισκόπηση · Σχέδιο αποπληρωμής · Αρχείο N»; a balance bar (owed by me red vs owed to me green, net figure); the two sides side by side on desktop, stacked on phones; each person/loan a compact row with initials, a mini «how much is repaid» bar and the amount left; the «which loan first» card moves to the «Σχέδιο αποπληρωμής» tab. **Archive**: settled debts move there automatically — hidden, NOT deleted; full detail only when opened (supersedes most of #90). Person/loan sheet: **Προβολή** (amount, progress, history) + «+ Επιστροφή»; everything else under **«Ενέργειες»** opened as a STEP inside the same dialog (no modal on modal).
- No tabs inside sheets (the debt sheet is
  a "receipt").

## [debts:form] — σημείωση που δεν ισχύει πια (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- (Decided 2026-11-19, but the code still started on «Ναι» until 2026-11-26, when he found it again.)

## [business:pages] — μέρος του αντικαταστάθηκε 2026-12-04 (`[nav:section-tabs]`: οι σελίδες των Παγίων έγιναν καρτέλες) (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- **Business: «Οι δουλειές μου» is its own sub-page** in the menu (like Πάγια's pages), the
  other tabs on the main page;

## [goal:year] — δύο εγγραφές έγιναν μία (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- **Goals carry their year as a chip, with a year filter above the list** (2026-11-24, Α over
  sections per year): one list stays one list; the Planner groups by year on its own.
- **Goals by year** (2026-11-19): a goal's year comes from its deadline (chip «Στόχος 2028», no new field; an optional year only for goals without a deadline); Goals page gets a year filter; the PLANNER groups goals under their year (sub-groups 2026 · 2027 · 2028 …).

## [category:presets] — δύο εγγραφές έγιναν μία (μεταφέρθηκε εδώ 2026-12-26, R21 βήμα 7)

- **Default categories: per-user overrides, shared defaults untouched** (2026-11-19, proposed + agreed): each user may rename, re-icon or hide a built-in category; stored on his user doc (0 reads); hiding one with records asks where to move them. The shared default docs are NOT edited (he dropped the «Ψώνια» icon change — users change icons themselves).

## [upgrade:docs-guards] — το σχέδιο έγινε 2026-12-26 (R21 βήμα 7)

- this file (444 lines, 22 «Don't»s) is migrated to that shape in P1.

## [button:actions] — αντικαταστάθηκε 2026-12-25 (R100: το «Διαγραφή» φεύγει από τις φόρμες, οι ενέργειες γίνονται γραμμές)

- **Delete is kept apart in every footer** (2026-11-19, corrected 2026-11-23): the footer has three slots —
  the bin far LEFT, a thin vertical rule with air on either side, then Back / Cancel; the RIGHT holds only
  the forward actions (Next / Save / Confirm). The rule belongs to the left group and sits BETWEEN its two
  buttons, never floating in the empty space between the slots, and it is drawn only when there are two
  buttons to keep apart. *Why:* the bin was pressed instead of «Πίσω», which stood flush against it.
  One shared piece does it (`DialogFooter`), not a `justify-content-between` per dialog. *Don't:* move
  Back/Cancel over to the Save side — that was a first reading of the rule and he corrected it.
- (Bills list, built 2026-11-17) The bill sheet: «Προβολή» with «Πληρώθηκε» (primary) and «Ενέργειες» as a step in the same dialog
  (edit, pause, «τα έχω πληρώσει», undo the payment, delete far left).

## [money:below-zero] — αντικαταστάθηκε 2026-12-25 (R85: το κουμπί πάει στη σελίδα της κάρτας)

- **[money:below-zero] No account goes below zero — unless it is a card marked as able to** (2026-11-24, after he
  found a 3,00 € cash balance taken to −0,50 € with no check; sharpened the same day to «ούτε οι κάρτες»; the card
  exception chosen 2026-12-08, R16, «Β» of three): every form that takes money OUT checks where the AMOUNT is typed
  (the card is chosen first), re-running when either changes. Cash is refused when it is not in the pocket; a card,
  in words that point at updating its balance. The balance used is what the account should hold NOW, never its free
  money; an account the last reading never read is never refused on a guess. **Next does not pass either**, and
  corrections are checked too, for the difference alone (R82, 2026-12-24: «πρέπει πρώτα να πάει να το ενημερώσει και
  μετά να τον αφήσουμε να προχωρήσει»); a day the last reading has already counted is not weighed. **«Ενημέρωση υπολοίπου» sits beside the message** («Α» of two,
  2026-12-24): a step over the same dialog, nothing typed is lost; it asks what the bank shows and whether the money has
  already left — if so the reading written holds it too, so it is not taken off twice. Not on the correction of a transfer, nor
  of a payment moved to another card: updating one side would freeze the other (the message sends to the page). **A card answered «Μπορεί να πάει κάτω
  από το 0;» = «Ναι»** (asked on the card form in place of «κύρια τράπεζα;», banks only, unanswered = «Όχι») is not
  refused: a note says where it lands («θα πάει στο −120 €»), and with its optional limit (e.g. 1.500) it is refused
  only past −1.500. Rejected: Α a plain yes/no with no limit, Γ yes with no note at all. **«Κύρια τράπεζα»** is no
  longer asked or badged (owner, 2026-11-23); the stored `main` is still READ for old records with no card — no
  migration. *Don't:* check only at the card step, or refuse when the balance is unknown.

## [forms:order] — αντικαταστάθηκε 2026-12-24 (R82)

- **WHERE before HOW MUCH, built everywhere (2026-11-16).** Every form with both a card/cash/account
  and an amount asks the card first, and its review lists the card before the amount: transactions
  (new/edit/page: type → category → card → details; review card on top), transfers (from → to →
  amount), goal/investment deposits and withdrawals (use → card/who → amount → when), «Πληρώθηκε»
  and settling overdue (card → amount → when), «Ήρθε» (account above the amount), repayments and their
  corrections (did money move / card → amount → when), new/edit debt (who → money: did it move, which
  card, how much → interest → dates), gap records (a move's other account above the amount), business
  closing (day → «Πού» → incomes → expenses; before the amounts the card is asked for the profit — or
  the loss — and is required while there is one to pick), incomes (the account on the amount step,
  above the amount; the last step is now «Ως πότε»). Bills and planner lines carry no account.
  Validation, «no change, no Save» and run-once are unchanged; only the order of the checks follows
  the steps. A deposit's «not enough free money on this card» is now said on the amount step.

## [money:withdrawals] — αντικαταστάθηκε 2026-12-24 (R78 Α)

- **Withdrawals count as income; deposits are counted gross** (2026-08-03). A deposit to a goal
  or investment leaves the spendable pool, a withdrawal comes back — `overviewUtils.ts`.
  *Don't:* net deposits *and* count withdrawals as income (double count).

## Η σελίδα ενός χρέους — μέρος της αντικαταστάθηκε 2026-12-24 (R77)

- density «Απλό · Κανονικό · Αναλυτικό» (shared DensitySwitch, reused by Bills)

## [planner:when-step] — μέρος του αντικαταστάθηκε 2026-12-20 (R76)

- «Ναι» → twelve months without a year (`MonthRunGrid`, two taps, may run over the new year) … Stored as before
  (first run's months with their year, `until` = the last run's end), so nothing saved changes.

## [choice:group] — αντικαταστάθηκε 2026-12-15 (R65)

- **An option not chosen sits on the cards' white** (2026-11-19, rule 11): every tab, segment, view and
  density option that is NOT selected takes `--surface` — the cards' near-white in daylight, the dark grey in
  the dark — never the page ground; the chosen one keeps the brand. One pair of tokens does it
  (`--segment-item` in theme.css), so PageTabs, the segmented control, ViewSwitch and DensitySwitch change
  together, on a page and inside a dialog alike. *Why:* a beige chip among white cards read as a different
  kind of thing — the same complaint he made about the unselected yes/no tile. *Don't:* give one control a
  resting ground of its own.

## [planner:limit] — αντικαταστάθηκε 2026-12-14 (R59)

- **Allocation merged into the Planner** (2026-10-19, option B). A Planner line with categories
  is a **limit**: rest of the month = max(limit − spent, 0). `/allocation` → `/planner`.
  *Don't:* bring back a separate budgeting screen.

## [nav:group-colours] — τα εικονίδια του μενού, αντικαταστάθηκε 2026-12-14 (R58)

- each page's icon on a tint of its group's colour. The menu's icon chips sit on a dark veil under their tint, so they
  show on any group colour (on the purple one the bare tint vanished).

## [nav:section-tabs] — αντικαταστάθηκαν 2026-12-04

- **At most ONE row of tabs/selectors-of-pages per page; section sub-pages only via the sidebar** (2026-11-17, owner): Bills' «Σύνοψη · Πληρωμές · Διαχείριση · Όλα» and Incomes' «Σύνοψη · Εισπράξεις · Διαχείριση · Όλα» link tabs removed — tabs over tabs over selectors left the inner views (view switch, density) no room. The sub-pages are the sidebar's children, as «Δουλειά» already did; the counts («Πληρωμές», «Εισπράξεις») stay on the sidebar. *Don't:* put a row of link tabs back over a page that has its own views.
- **Sub-pages are child routes in the sidebar**, not inner tabs (e.g. Transactions →
  «Ημερολόγιο συναλλαγών», 2026-11-12).

<!-- replaced 2026-12-08 by R16 (a card may go below zero) -->
- **No account goes below zero** (2026-11-24, after he found a 3,00 € cash balance taken to
  −0,50 € by a new transaction with no check at all; sharpened the same day to «ούτε οι κάρτες
  να μπορούν να πάνε κάτω από το 0», which overruled the first answer of «cash refused, card
  warned»): every form that takes money OUT refuses to save when the account cannot carry it,
  and says so where the AMOUNT is typed — the card is chosen first («WHERE before HOW MUCH»),
  so that is where the two meet; it re-runs when either changes. The words differ by kind:
  cash that is not in the pocket cannot be spent, while a card more often means our balance is
  behind, so there the message points at updating the card's balance. The balance used is what
  the account should hold NOW (reading + records since), never its free money — cash set aside
  for a goal is still cash. An account the last reading never read is never refused on a guess.
  Applies to every money-out form, not only the one he found. **Still to come:** a card marked
  as an overdraft or credit card, which MAY go below zero — he wants that designed when the
  «κύρια τράπεζα» question leaves the account form. *Don't:* check only at the card step, or
  refuse when the balance is unknown.

- 2026-12-14 — replaced in «Timing scale»: «route 300–450». The page entrance was 220ms from nothing (fade up from 0.5rem above); the owner picked «Β» — ≈120ms from half seen (R56).

- 2026-12-14 — replaced by `[header:tabs]` (R61). Since 2026-11-24 («option Β») the header's tabs were an underline row on
  the band's bottom edge (the chosen one 700, in the brand, over a 2px brand line); before that:
  - **One tab look on every page: boxes** (2026-11-12, mockup Γ over underline and
    underline-with-icons): `PageTabs`, the Overview's boxed segmented look, no icons, for page
    tabs and section sub-pages alike (Overview, Settings, Goals, Investments, Bills, Incomes,
    Names, Business). Never two rows: they scroll sideways when tight. *Don't:* bring back
    underline tabs or a second tab style.

- 2026-12-26 — replaced in `[motion:arrival]` (R118, every page): **[motion:arrival] On the Overview and Statistics the figures count up and the charts are drawn** (owner, 2026-12-26, R117 —
  «όλοι οι αριθμοί να γίνονται με count up … τα γραφήματα να μην είναι fixed, να ξεκινάνε οι γραμμές και να φτάνουν στο τέλος τους»).
  Once, as each is first seen: from zero to its value, a bar from its foot or its left end, a line from its start (`Arrival`,
  0,9 s). A change afterwards moves as everywhere ([motion:changes]). It plays where the device asks for less motion too (the
  owner's PC does); «Κινούμενα εφέ: Όχι» stops it. A figure inside a sentence, a table or a tooltip stands still.
  *Don't:* put it on other pages.

- 2026-12-26 — replaced in `[statistics:month-bars]`: **[statistics:month-bars] «Πού πήγε ο μήνας» is bars in a row** (2026-11-24, Α over a doughnut): category, bar,
  amount — the same reading on a phone and on a desktop. A category's row opens its transactions. Since then it was drawn as steps, from the income down to what was left.
