# Decisions — what was chosen, and why

The owner's (Ilias's) product decisions and the reasons behind them, so nobody "fixes"
one by accident. **One entry per topic**: each starts with its key (area, colon, topic: `[goal:done]`) and says
**Decided** · **Why** · **Don't**. A why he did not give is «not recorded», never guessed.

**Keep it updated:** when the owner decides something about how the app counts money, what
it shows or how it is built, change that topic's entry in the same change, dated. A new decision
REPLACES the old one in its place; the replaced text goes, unchanged, to the top of
`docs/archive/DECISIONS_HISTORY-<year>.md`. Only a new topic gets a new entry and key; a key is never
renamed (code and docs point at it). `src/test/decisionKeys.test.ts` holds this. If code and
this file disagree, ask him — one of them is a bug.

## Running the project

- **[work:free-plans] Free plans only** (2026-10-28, standing). Firebase Spark: 50K reads / 20K writes a day for the whole project, no Cloud Functions. Every
  feature says what it costs in reads and writes; reuse loaded queries; per-user settings on the user doc (`useWorkspaceSetting`); never poll. *Why:* real users
  on a free tier; 3 users once burned 12–15K reads/day. **Every choice is made for thousands of users** (owner, 2026-12-28), though there are 10–20 today: a
  cost is worked out per user and day, times thousands. *Don't:* add a collection, a listener or a periodic read without counting it.
- **[data:rules-console] The live security rules are the Firebase console's** (2026-07); the repo holds a copy for their tests alone (`scripts/rules/`, owner,
  2026-12-29, R139). A new collection is dead until he pastes its `match` block. *Don't:* add a `firestore.rules`, or deploy the copy.
- **[work:commits] He commits and pushes; agents never do.** He commits mid-session, so mutation tests run in a throwaway copy, never in the working tree (a
  live mutant was committed once, 2026-09-28).
- **[work:options-first] Visual changes: show 2–3 rendered options first** and let him pick (rejected finished work twice when built from prose; rejected a
  bottom-bar nav built on "I trust you"). "I trust you" covers logic and fixes, not looks. Exceptions only when he describes the change exactly.
- **[work:clean-up] Cleaning up goes with every change, and a test holds it** (owner, 2026-12-26, after a clean-up of 2.700 lines: «για να μην χρειαστεί να
  ξανακάνουμε έτσι τόσο μεγάλο καθάρισμα … να το έχουμε σαν κανόνα»). `unused.test.ts` finds what nothing uses, so no big clean-up is planned again. *Don't:*
  leave «for later» what a change orphaned.
- **[errors:readers] Readers' errors go to the Google Analytics that is already there** (owner, 2026-12-30: no Sentry now, «δεν θέλω κάτι έξτρα ακόμα, ίσως
  μελλοντικά», the choice between the other two left to us). The kind and the place in the code, never the message; only after a yes to cookies. *Why not a
  receiver of our own:* an open address anyone can flood, on Netlify's free plan. *Weak point:* silent for whoever said no. *Don't:* write errors to Firestore.
- **[work:keep-structure] Improve the look he already has** rather than replacing its structure.
- **[publish:green] The site goes up only with every check green** (owner, 2026-12-30, from the technical review, in the order agreed). GitHub moves the branch
  `live` forward once types, build, tests and rules have passed; Netlify publishes that branch. *Why this way:* no key kept anywhere, and a red commit costs no
  deploy of the free plan. *Weak point:* a new version is up a few minutes later. A broken live version: README, «Going back to the previous version».
- **[catch:acts] Every `catch` does something practical** (owner, 2026-12-30: «όσα χρειάζονται, όχι να είναι empty ή να κάνουν κάτι ανούσιο»): tells the reader, tries
  again, puts back what was there, or tells us (`tellFailure`, `reportAppError`). Where nothing is right, a comment says why. `catches.test.ts`.

## Money model

- **[money:withdrawals] Money out of a goal is never income; money out of an investment is** (owner, 2026-12-24: «ναι σε όλα»; past months too). Deposits are
  counted gross. What a goal pays is spending like any other, in its category, and is said beside it («Από στόχους»): net = in − out + what goals paid. Money a
  goal sets free is neither in nor out — it only adds to what is left, and counts in no savings rate (in 1.000, out 500, 2.000 set free: 50%). An expense a goal
  paid takes nothing off its category's limit (Προϋπολογισμοί, Προγραμματισμός). One rule, `shared/utils/moneyModel.ts`. *Don't:* net the deposits as well
  (double count).
- **[money:check-ins] Banks & cash = model A, check-ins** (2026-09-28). A reading compares only the **total** of banks + cash with what the records predict; the
  gap shows live as «χωρίς εγγραφή», and each reading is a balance anchor. Stored on the user doc (`money-accounts`, `balance-check-ins`). *Why:* he forgets to
  log things; a per-account ledger breaks more the more must be logged. *Don't:* rebuild as a ledger. **A record's day moved past a reading and back leaves the
  reading as it was read** (2026-12-28, R121), whichever side it started from; balances typed again forget it.
- **[account:deleted] The records of a deleted card change no other card** (owner, 2026-12-25: «να μην πειράζουν καμία άλλη κάρτα»). They stay in the lists and
  the statistics; no balance, total, reading or spend check counts them; of a transfer, the living card's half still counts. A record that names no card counts
  on the main one. Corrected, such a record keeps its deleted card unless another is chosen, and says «Κάρτα που διαγράφηκε», never the main card's name. Goal
  money kept in it: he is asked goal by goal where it is now, nothing picked — on another card (only what is set aside and free there changes) or «Δεν τα έχω»
  (out of the goal, no expense, no income). The last card there is asks nothing.
- **[account:type] A card is Debit or Credit, not a question about 0** (owner, 2026-12-28): two tiles one under the other, each with one line. Credit goes below
  0 and may have a limit; stored as `belowZero`.
- **[account:free-word] In a goal's deposit no card writes «ελεύθερα»** (owner, 2026-12-30): one line above the cards says what the amounts are.
- **[account:empty] A card or cash with nothing to give is grey where money leaves** (owner, 2026-12-25). Open all the same: a Credit card not at its limit, one
  whose balance was never read, the card a corrected record was paid from. For a forgotten older payment a line under the cards opens the grey ones; the amount
  still refuses a day the last update has not counted. A goal deposit goes by the free money. Money coming in: every one is open.
- **[goal:money-in-banks] Goal money stays in the banks; investment money leaves them.** Goal money can be handed to a person (`heldBy`): it leaves the card, is
  not spending. Never pre-select a card where money leaves one.
- **[income:salary-asked] The «ήρθε ήδη;» bank question is for the salary only** (2026-10-16). Every other income and planner one-off counts on its own day.
- **[income:salary-question] «Είναι ο μισθός σου;» stays on the income form** (owner, 2026-12-30: «asto kala einai»): the category cannot tell it, since many
  file their bonuses under «Μισθός» too. *Don't:* guess it from the category.
- **[planner:his-figures] Forecasts come from his figures, never trailing averages.** He types what he expects; every row has an on/off switch. Facts the app
  holds (bills, goals, incomes) may be read automatically. *Why:* irregular spending; an average can't tell "stopped" from "not today".
- **[planner:limit] A Planner line with categories is a limit** (2026-10-19; the Allocation page merged in, `/allocation` → `/planner`). *Don't:* bring back a
  separate budgeting screen. **What is not spent of it is let go a little every day, by itself** (2026-12-27: «δεν θέλω να έχει interaction ο user»): the rest
  of the month keeps what is left of the limit, never more than its share of the days to come (`keptOfLimit`); past the limit the line falls at once. A limit
  written during a month shares from that day on (R123). **A bill in a limit's category is paid out of the limit** (2026-12-14, R59), before it is paid as
  after, and its money is not let go; bills switched off take nothing. «Προϋπολογισμοί» count a bill once paid. Both pages read the app's one day (`useToday`).
- **[planner:two-pages] The Planner is two pages under one top** (owner, 2026-12-28, R130): the header's tabs «Μπαίνουν / Βγαίνουν» (the amounts and their
  actions) and «Μήνες» (a box a month; a tap opens its moves). On a phone the top is small and «Μεγάλο» opens the four figures, the big chart and «Διάστημα /
  Μήνας»; from a laptop up the whole top stays on the left, the tab's list on the right.
- **[planner:so-far] The month under way says what already came and went, apart from what is still to come** (owner, 2026-12-28, R131). The plan counts from
  today and that money is already in «Λεφτά που έχεις», so it is said beside the month's figures, never added to them (`moneySoFar`, the Overview's own count).
  Not with a figure of your own.
- **[planner:late-bills] An unpaid bill stays in the Planner until it is paid** (owner, 2026-12-28, R122: «συνέχισε» to the proposal): each unpaid period the
  Bills page shows as owed counts here once, held on today, whichever month it is of (`owedNowItems`). The Overview's «ως την πληρωμή» reads the same plan.
- **[planner:owed-back] Planner counts money owed back** on its due date (owed_to_me debts); undated ones are listed, counted nowhere; late ones held on today.
- **[goal:friend-paid] Goal paid by a friend** (2026-10-19): the expense is recorded when the friend pays, with no card moving; a debt to the friend (no money
  moved); the goal reads complete with a debt mark. Repaying is a debt payment (card moves, expense not doubled). Strings «Χρέος · Νίκος» (Greek names don't
  decline).
- **[goal:friend-delete] Deleting a goal someone paid for — two answers per loan** (2026-11-12): «Του τα χρωστάω ακόμα» (debt + expense stay) · «Δεν του χρωστάω
  τίποτα — σβήσ' τα» (debt, expense, deposit and the debt's cash records are deleted; no closed debt is left behind). Nothing pre-picked; the same person twice
  = two questions, with the day. The loans are found by their stored links. A loan already partly repaid can't be erased from here (it would change a card for
  money that really left it): the dialog says to delete the repayments in Debts first.
- **[goal:done] A goal that fills asks what becomes of the money** (2026-12-24, R78). A dialog by itself right after it fills; «όχι ακόμα» leaves a button on
  its card. Spent = ONE row in Transactions, marked as paid from the goal, counted in spending and its category, never in income. The goal stays under
  «Ολοκληρωμένοι», can be opened again, and Delete only deletes. Not worded as a purchase: it may be a trip or anything else. **«Το έχω γράψει ήδη»**: for money
  someone held, or an expense on another card, it asks whose money paid it, unanswered at first; the goal pays on the day of the expense, not the day it is
  closed.
- **[goal:spend-slowly] Collected and spent are two different things** (2026-12-24, R78): a goal's money is spent bit by bit, each payment one ordinary expense
  marked as from the goal, the card showing collected · spent · left. «Τελείωσε» gives the account: what goes over the goal comes off the card as an ordinary
  expense and still shows there; what is left over is available again or goes elsewhere (`[goal:elsewhere]`). An expense deleted while the goal goes on gives
  its money back to it; once closed, it is available. **A part's ✓ writes the expense too** (2026-12-26), in the form of `[goal:expense-form]`, paid beside
  planned. **From the first money on**: «+ Έξοδο» and the ✓ are there before the goal is full, and paying changes neither how far it has come nor what it asks a
  month. A goal «για ώρα ανάγκης» (`"aside"`) is a cushion: never «done», what is taken is missing until put back, and it does not ask by itself.
- **[goal:expense-form] «+ Έξοδο» has two steps, Στοιχεία · Έλεγχος, and a part's ✓ opens the same form** (owner, 2026-12-26: «να υπάρχει preview στο τέλος, άρα
  2 βήματα»; 2026-12-27: «μπερδεύουν λίγο τα λόγια»). It asks whether the expense is in Transactions already (it is picked from the list, those of another part
  with its name beside them, or written now), where it was paid from, when, how much and, for a part, whether that was all of it.
- **[goal:tick-again] A ✓ pressed again asks, it never just goes** (owner, 2026-12-27: «κάτι που θα έπρεπε να έχει question»; «κάνε αυτό που προτείνεις» to Α).
  It shows what was paid and four answers: I wrote something wrong (the expense opens to be corrected), I will pay more for it (only the ✓ goes), it wasn't for
  this (it goes to another part, or none), delete (the money goes back to the goal).
- **[goal:expense-edit] An expense a goal paid can be corrected: amount, day, card, all of it** (owner, 2026-12-26: «κάνω λάθος σε ημερομηνία ή ποσό … στο edit
  δεν μπορώ να τα κάνω»), from Transactions or from the part's ✓. The goal pays it again as corrected, up to what it has; the rest is the card's. Once the goal
  is closed only its words change, until the goal is opened again; what a bill, a debt or the business holds is still changed on its own page.
- **[goal:end-steps] «Τι έγιναν τα λεφτά;» goes in steps, with all the goal gathered first** (owner, 2026-12-26, R112: «να έχει wizard για να ξέρω πόσα έχει
  συνολικά»; «Α» of three drawings): Τι έγιναν · Στοιχεία · Έλεγχος. The first shows what was saved, the total and what is still put aside, with the answers
  under it; the last a sum that adds up and what is written. «Πίσω στα διαθέσιμα» has nothing to fill in, so it goes from the first to the check. Not picked: Β
  no steps, the total always on top; Γ one question a step.
- **[goal:covered] A loan for a goal, paid back, is the user's own money** (owner, 2026-12-26, R113: «αφού το ξεχρέωσα εκείνο δεν θα έπρεπε να λέει κάτι άλλο ή
  τίποτα;»): what a friend paid is said to be theirs only while it is owed, or if they let it go; what was given back reads «Έδωσες για το χρέος του». Words
  only — no figure, card or expense changes.
- **[goal:refund] A goal that did not happen asks what became of what it had paid** (owner, 2026-12-26, «Α» of three drawings): on deleting an open goal and on
  «Δεν έγινε τελικά», one question, nothing picked: «Σου τα επέστρεψαν;» Όχι, χάθηκαν / Ναι, όλα / Μόνο μερικά (there, which and how much of each), and the day.
  What came back leaves Transactions, on the day it was paid too, so that month's spending gets smaller; the card goes up with a line «Επιστροφή χρημάτων» that
  is neither income nor spending. What was lost stays an expense. Closed as «δεν έγινε», the goal has the money again and lets it go with the rest. Not asked: a
  goal already closed, the payments of a bill or a debt (their own pages), what someone else paid (its own question).
- **[goal:elsewhere] A goal's money can go elsewhere** (2026-12-24, his «Β» of the drawings 2026-12-25; built in R78 Δ): to a debt, a bill, another goal or an
  investment, from ONE list of every place it can go, both when the goal is over and for what is left over in «Τελείωσε». To another goal or an investment it is
  neither spending nor income; to a debt or a bill it counts as an ordinary repayment or payment does, marked as from the goal. His «ναι» (2026-12-26): a bill
  dearer than the goal is paid whole and the card asked adds the difference; a goal does not open again when the other goal or the investment has closed or no
  longer holds the money; goal → goal is not a new deposit of the month; the day is always today. How it is written and undone: DATA_FLOW.
- **[goal:parts] Goal parts with ranges** (2026-10-27): target = Σ «έως»; a deposit fills each «από» in order, then up to each «έως»; 👁 on the card.
  Single-amount goals are not migrated.
- **[bill:intervals] Bills with custom intervals** (2026-08-03): `frequency` × `intervalCount` from `anchorDate`; period keys unchanged for interval 1.
- **[debt:pay-many] One payment over many debts to the same person or bank** (R79), on what I owe with no interest: it closes the smallest remaining first and
  the rest goes to the next. Before saving, a tap leaves a debt out and the amount is shared again. In steps with a review.
- **[bill:prepay] A bill can be paid for many periods at once** (R95), next to each other or not: ready lengths plus boxes to tap. One expense, counted whole in
  the month it was paid; each period shows paid with its equal share. If the price rises midway, the paid months stay paid. Not for bills in instalments.
  Changing how often a bill paid ahead comes is allowed, with a warning that those payments will not match.
- **[salary:weekend] An income whose day falls on a weekend may be expected the Friday before** (R29): a choice on the income form, because some are paid on
  weekends too. It counts in the month its own day is in.
- **[date:format] One form of date everywhere, «6 Σεπ 2026» / «6 Sep 2026»** (R27). A list that may reach another year leaves out only this one's
  (`formatDayNear`).
- **[goal:delete-deposit] One deposit can be deleted, from the goal's history, asked first; its amount is not edited** (R43). Tapped, it opens as its own window
  with «Διαγραφή».
- **[goal:months-left] The card counts the months it can still be paid in, this one too, and says so** (2026-12-28): «8 μήνες μαζί με αυτόν»; the list says how
  far the day is, «σε 7 μήνες».
- **[goal:on-track] A goal with a deadline shows a bar with a mark where it should be by now, and how much it is ahead or behind** (R125). Its sign follows the
  same rule (`goalPlace`): level over the months from its start — the month it was made, or its later «from when» — to the deadline's; this month's share has
  until the month's end, so a new goal is not behind. **With nothing in it, it reads «Δεν ξεκίνησε ακόμα»** and is not counted on track (owner, 2026-12-30).
- **[transaction:quick-add] «+» starts with expense or income**, transfer under them. **While a goal or an investment can take money in or out, «ή για» offers
  «Στόχο» / «Επένδυση» below, smaller; one alone takes the row** (owner, 2026-12-30, «Α» of three: «αυτά τα 2 είναι πιο rare»). Then «βάζεις ή βγάζεις» and
  which one are steps 1 and 2 of the wizard its own page opens; opened from that page, the wizard starts where it always did. Ones on pause are not offered, as
  on their page.
- **[category:delete] A category with records asks where they go, all to one, and says how many** (R128): one dialog, with what that does under the choice. Past
  months move with them. With no category of the same sides it is kept.
- **[category:presets] Each user may rename, re-icon or hide the ready categories, for himself only** (R129); the shared documents are never written. From each
  row's ⋮, the hidden ones folded at the end. Hiding one with records asks where they go (`[category:delete]`). «Άλλο έξοδο» and «Άλλο εισόδημα» cannot be
  hidden: the app files there what fits nowhere.
- **[subscriptions:paused] Subscriptions: PAUSED.** Don't build on them until he restarts it.
- **[business:model] Business («Δουλειά»)** (2026-11-12): off by default, turned on in Settings. A day's closing = turnover − expense lines = profit; the profit
  goes **automatically** into personal money as a linked income, a loss writes a personal **expense**. Several businesses per user, each with its own lines,
  **all made by the user from zero — no presets, no auto-created categories**. The closing form asks which business first. Closings in their own collection
  (`businessEntries`), definitions on the user doc. One business picker under the page title («Όλες οι δουλειές ▾»). The personal record carries **no category
  of his**: «Κέρδος · Φαρμακείο» / «Ζημιά · Λαϊκή» with a shop icon, counted as «Δουλειά» in the analytics.
- **[business:find] A business record is found like any other** (2026-11-13, his «SOS»). The category filters offer «🏪 Δουλειά» — and the other categories with
  no document, «Μεταφορά», «Δάνεια», «Τόκοι δανείου» — once some record carries them; the search also matches the category's name in both languages, the
  business's current name and «Κέρδος»/«Ζημιά». *Don't:* add «Δουλειά» to the category pickers of the forms: only the business page writes them.
- **[business:overview] The business overview opens up** (2026-11-13, his description): the «Κλεισίματα» tile lists the month's closings (date, business in
  «Όλες», profit or loss, a loss marked in words); each «Πού πήγαν τα έξοδα» line lists the closings it came from, adding up to the bar. Read-only sheets; each
  row opens the closing's view. «≈ τη μέρα» divides by days, not closings: two businesses closed on one day are one day (owner, 2026-12-28, R39, «ναι διόρθωσε
  και τα 7»); so do the statement's «Ημέρες με κλείσιμο».
- **[business:correction] A corrected closing keeps what was not touched** (owner, 2026-12-28, R39). An amount left as it was stays to the cent in another
  currency too; a line the business has no trace of keeps its amount, as «Γραμμή που δεν υπάρχει πια». A profit turned into a loss is weighed whole on its card:
  the old profit leaves with the loss. A profit only made smaller is not checked. «Επόμενο» stops at the amounts while the card is short. A shop's profits are
  never offered as a salary.
- **[code:write-once] Nothing is written twice** (owner, 2026-12-25: «to not repeat ourselves, αν κάτι υπάρχει να μπει κάπου common και να τραβιέται από εκεί»):
  code, styles, texts and docs — the rule is CLAUDE.md, «Write it once». Until then it covered only what shows on a screen. `writtenOnce.test.ts` refuses a
  copied function or a copied style rule of 6+ lines; the old copies are gone (R88, 2026-12-26).
- **[code:file-size] One file, one subject, 700 lines at most** (owner, 2026-12-30: «clean code … readable files like experts … σαν να πηγαίνουμε σε μια
  βιβλιοθήκη»). A page keeps its state and its order; its parts sit in the feature's `components/`, its figures in their own `.ts`; a long `.ts` that many use stays as a door that only
  passes names on, the code by subject in a folder beside it. `fileSize.test.ts` refuses a longer one.
- **[tests:every-part] Every part has tests, and they are renewed with each change** (owner, 2026-12-24: «σε όλα τα κομμάτια θα πρέπει να έχουμε tests και έναν
  tester να τα ελέγχει και να τα ανανεώνει συνέχεια όταν αλλάζουμε κάτι»). The agent `tester` at the end of a change, `money-tester` for figures;
  `testedParts.test.ts` refuses a new part without a test.

## How it looks

- **[upgrade:buttons-motion] One place for buttons, one for motion, one dial for roundness** (owner, 2026-11-26). `src/shared/buttons/`: every button is an
  INTENT, never a colour (`ActionButton intent="save|edit|cancel|…"`), one component with a size switch, never one per size. `src/shared/motion/`: all keyframes
  and timings; motion is chosen by meaning, so one line changes every delete in the app. **A window that saves flies back into the row it made or changed**
  (R55, «πίσω στη θέση του»), green for new, the brand for a change; a deleted row turns red, slides left and the list closes the gap; for everyone unless
  «Κινούμενα εφέ» is off. Desktop-only hover (`@media (hover:hover)`), never needed to understand a control. `--radius-scale` multiplies every radius; tests
  refuse a raw button, radius or keyframe outside these folders.
- **[upgrade:feedback] Every state answers** (owner, 2026-11-26). A busy button is disabled, shows a spinner and the progressive word («Αποθήκευση…»), its width
  held; one with «runs once» (`useOnceMutation`). A press outside a window that does not close there shakes the whole window (2026-12-29: «να τρέμει όλο το
  modal»), also where the device asks for less motion. A page lights up from half seen in ≈120ms (R56: a longer fade read as lag). New work reuses what the kit
  page and `docs/COMPONENTS.md` list. *Don't:* add a button, spinner, keyframe or colour outside the kit folders.
- **[upgrade:docs-guards] Guards are tests, not more prose** (owner, 2026-11-26): one ACTIVE entry per key, replaced text to the archive, design-lint tests for
  what may drift; the hook that lints each edited file is still to come (ROADMAP R21). What acts on data waits for it: `[actions:wait-for-data]`.
- **[bill:dates] A bill keeps one date, when it falls due** (2026-12-26): not also when it arrives.
- **[bill:clearing] A clearing bill is one payment on the latest month** (owner, 2026-11-26): water left to pile up, then ONE final figure. The whole amount is
  kept on ONE payment on the latest month with the one expense; the other months get a 0-row «καλύφθηκε από το εκκαθαριστικό», left out of averages (the
  clearing counts as its share per month). Chosen over spreading the figure across the months, which would have made every later edit of the expense from
  Transactions re-split it. «Ο λογαριασμός συνεχίζεται;» starts on «Ναι»; «Όχι» stops it from TODAY's month (he paid everything today — not from the bill's next
  period, which read «from January» on 26 November for a two-monthly bill), kept in the history. Its expense's details on Transactions carry one more box,
  «Εκκαθαριστικός λογαριασμός · Κλείνει 4 μήνες: Ιούλ – Οκτ». Deleting the clearing says how many months reopen. *Don't:* spread a clearing over the months, or
  offer it for a bill paid in instalments.
- **[upgrade:docs-cleanup] Every md describes NOW, and each has a ceiling** (owner, 2026-11-26; the ceilings 2026-12-30: «ναι συμφωνώ με το όριο», «ίσως και όλα
  τα md»). Rewritten in place, never a «was/now» note; one rule per topic. A decision takes 10 lines at most, and `docsSize.test.ts` holds every file's size:
  one that reaches it is cleaned, not given more. *Don't:* keep a superseded sentence «for context», or drop a decision that still holds.
- **[upgrade:visual] THE VISUAL UPGRADE** (2026-11-24..26; the kit sheet, `kit.local/index.html`, approved whole 2026-12-20, R20). «Calm, elevated, one hero»:
  soft cards, type discipline, ONE gradient hero card per page at most. In place, on Bootstrap and our tokens — no framework, no start from scratch. Four
  elevations, tokens only: 0 flat, 1 card, 2 raised, 3 overlay; light = a tinted shadow and a hairline, dark = a lighter surface and a hairline. Radii by KIND
  in `shape.css`. Charts: Recharts only, behind our own pieces, because SVG reads our CSS variables. Motion: CSS, `transform`/`opacity` only, no npm package.
  Long lists stay FLAT rows. Phone first; a page is laid out again for a desktop only by its own decision. *Don't:* `backdrop-filter` or blur anywhere (iPhone
  cost, contrast), a second chart library, a gradient on anything but the hero, hover needed to understand something.
- **[account:card-lettering] A bank card's lettering is always light, over a soft dark veil** (2026-11-24): the ink is its own token, NOT `--on-brand`, which
  flips in the dark mode; the finishes keep the colours he chose, and a hairline edge keeps the black card off the dark page. *Don't:* mute a finish to win
  contrast.
- **[wizard:rail] A wizard's steps are a straight rail with the word under every dot** (2026-11-24), at every width: it wraps first, and only when that fails is
  it cut with «…» (accepted), so the reader always sees what is coming.
- **[money:currencies] Euro, dollar, pound and Swiss franc, from one table** (owner, 2026-12-30: «να είναι εύκολο να βάλουμε και άλλα νομίσματα μετά»). An amount is
  never saved without its rate: with none, everything is shown and typed in the account's own currency and a strip says so. A converted amount is stored to the cent.
- **[money:below-zero] No account goes below zero — unless it is a Credit card** (2026-11-24; R16). Every form that takes money OUT checks where the AMOUNT is
  typed, again when the card changes, and **Next does not pass** (R82); a correction is checked for the difference alone. The balance is what the account should
  hold NOW, never its free money; an account never read is not refused on a guess, and a day the last reading has counted is not weighed. A card is refused in
  words that point at updating its balance: **«Πήγαινε στην κάρτα ›» sits inside the message** (R85), asks first («ό,τι έγραψες δεν θα κρατηθεί»), and opens the
  update on that card, with a line for a payment that has already left. **A Credit card** gets a note of where it lands («θα πάει στο −120 €») and is refused
  only past its optional limit. The stored `main` («Κύρια τράπεζα») is no longer asked, only READ for old records with no card. *Don't:* check only at the card
  step.
- **[header:band] The page header is a full-bleed BAND, with the page's tabs at its foot** (2026-11-24, mockup Β over a band with boxed tabs (Α) and a band in
  the shell's colour (Γ)): no card, no radius, no gap above — it runs edge to edge and sits flush under the top bar, and the one row of tabs stands at its foot
  (how they look: `[header:tabs]`). *Don't:* give a page a header card or a second row of tabs.
- **[calendar:leaf] A timeline leaf is name above, figures below** (2026-11-24): nothing wraps mid-word, nothing is cut. **On a phone the state is an icon
  alone** (✓ ◷ ! ⚠), with its word as the accessible name; the word comes back from 576px up. The one exception to «status is an icon AND a word».
- **[calendar:borrowed] Borrowed money does not inflate a day's total** (2026-11-24): a loan's row is neutral with a «δανεικά» mark and the day shows two
  figures, «Δικά σου» and «Μπήκαν δανεικά»; a repayment's principal the same («Βγήκαν δανεικά»). Interest is a real cost and stays in the day's own figure. What
  is borrowed: `isDebtTransfer`, the rule the day's totals use too.
- **[calendar:cell-money] A day's figure in every calendar carries its currency** (owner, 2026-12-30: «να περάσουμε και το νόμισμα … για να ξέρουμε τι είναι
  αυτός ο αριθμός»). On a phone the one-letter sign and thousands as «1,7k€»; the exact amount is in the day's list below.
- **[calendar:names] Each calendar says what is in it** (2026-11-24, Γ): the section stays «Ημερολόγιο», its pages are «Πληρωμές & έσοδα» (`/calendar`, only
  what is planned) and «Ημερολόγιο συναλλαγών» (`/calendar/transactions`, what was really recorded). The same rule gave «Δικαιούχοι» and «Κατηγορίες» their own
  titles once they became two pages.
- **[calendar:one-month] The timeline shows ONE month** (2026-11-24): the «3 μήνες / 6 μήνες / Έτος» choice is gone from both calendars — the month, stepped
  with ‹ ›, is what the page is for.
- **[tree:order] In every tree of days the LAST day is on top** (owner, 2026-12-30, R150: «όλα τα δέντρα ώστε πάνω πάνω να είναι η τελευταία μέρα, όχι η
  πρώτη … θέλουμε consistency»), as «Συναλλαγές» → «Δέντρο»: the timelines of «Έσοδα» and «Ημερολόγιο» too, so the coming days stand above today and the
  month's first day is at the foot. The order lives in `MoneyTree` alone. The bills' «Ο μήνας» (a line with dots, also on the
  Overview) too (owner, same day). «Πίσω στο σήμερα» goes down to the day, only when tapped, and stands in this month too while
  days are above today. *Don't:* order the days oldest first in a page.
- **[window:tone-answer] A dialog's tone follows the answer, and a step back unanswers it** (2026-11-24): the band takes its colour as the kind is tapped; a
  step BACK to that question clears the mark, the colour and the way forward. The value is kept, so tapping the same answer again loses nothing.
- **[window:size] No dialog takes the whole phone screen, and a picker grows with the screen** (2026-11-24): no `fullscreen` (`uiConventions.test.ts`). The
  category grid is 46vh on a phone and 38vh from 576px up — lower on a laptop ON PURPOSE, or the dialog would gain a second scrollbar.
- **[statistics:month-bars] «Πού πήγε ο μήνας» is the income as one bar, shared out, over the categories** (2026-12-26). On top expenses, goals, investments,
  left, as percentages that make 100; when more went out than came in, the whole is what went out and a line says how much more. Under it the categories,
  largest first, bars from one start; one opens its transactions. *Don't:* bring back bars that start in the middle, or a doughnut.
- **[statistics:tabs] Statistics is four tabs: Σύνοψη · Έξοδα · Έσοδα · Ροή** (2026-12-26), one period for all four under the header. «Σύνοψη» opens with a few
  figures. Four charts only: «Πού πήγαν», «Στον χρόνο», «Κάθε κατηγορία χωριστά», «Πού πήγαν τα λεφτά». *Don't:* put everything on one page again.
- **[goal:year] A year filter above the goals, cards and list** (R126), from the deadline (no new field); the ones without one are a choice of their own. The
  PLANNER groups goals under their year.
- **[list:by-month] Goals and debts by month, under their year** (2026-12-29, «Α» of three, over a timeline and month tiles: «ti lista me tous mhnes, vale to
  kai sta xrei»): each year with what is left of it, its months open and shut. Late ones first, those with no date after the months, the reached last. It is how
  the goals' list opens. Debts: «Ανά άτομο · Ανά μήνα» over the two sides, by person first; a loan stands under its last instalment's month, and a side's months
  add up to the same total as its people.
- **[look:colourways] Two colourways only**: blue (default) and black & gold; each light and dark. Normal, not desaturated colours. Never pure white or black
  (warm off-white; dark grey, not near-black).
- **[look:gradients] Gradients run dark top-left → light bottom-right.**
- **[look:corners] A corner goes with the size: 12 on a full-size button or field, 8 on a small one** (owner, 2026-12-30, from three drawings): the pencil and
  the bin of a row look the same, a row of filters is one height with one corner, and a box inside a card is less round than the card. Rejected: Α 12 at every
  size, Γ 12 / 8 / 6 with squarer cards. The names: `ui.md`.
- **[look:red-green] One red #C4302B and one green #12855A in light mode**, everywhere; named AA exceptions to the 8:1 rule in `contrast.test.ts`.
- **[look:type-scale] Type scale B** (`--fs-*`, 2026-11-11); px only for the named exceptions in `typeScale.test.ts`.
- **[header:title-bar] Signed in, the page's title is in the top bar** (owner, 2026-12-15, R72–R73): plain words, no icon, after a dot in the group's colour
  that breathes; the menu's own name for the page, a size smaller on a narrow phone. Below it a slim band: the page's icon (not a button) and its description on
  the left, the tabs and a round «+» on the right (never a pill: it looked like a tab); on a phone only the tabs. The Overview's date and clock are its
  description. **The demo keeps the title in the band**: its top bar has no room.
- **[summary:bills-incomes] «Σύνοψη» in Πάγια and Έσοδα is three answers** (2026-12-14, R57: «θα έπρεπε να είναι πιο συνοπτικά»): what is left this month, next
  month and the average month, the 12 months as columns. One figure per card; the one line under the bar is what is late or the next one. *Don't:* add a card, a
  hint or a second line here — a detail goes to «Όλα».
- **[header:tabs] One tab look on every page: a dark pill that slides** (owner, 2026-12-14, R61): `PageTabs`, a rounded track, the chosen tab under a pill in
  the page's menu-group colour; 32px high, 13px letters (2026-12-15); the words always, an icon where the row has room. Plays for everyone unless «Κινούμενα
  εφέ» is off. **Adding is not a tab**: the band's round «+» (`AddRound`) opens the dialog; `/transactions/new` only redirects there (`?quick=expense`).
  *Don't:* underline or boxed tabs, or a second tab style.
- **[page:same-look] Every page looks like the others** (2026-11-12, MUST): reuse tiles/rows; saves and «Ήρθε»/«Πληρώθηκε» in the brand colour, never green;
  required fields marked (*); never a "didn't load / retry" message — retries are silent; empty state = invitation. See CLAUDE.md and `docs/COMPONENTS.md`.
- **[toast:drop] «Αποθηκεύτηκε» is a drop at the top that opens into a pill and closes again** (owner, 2026-12-30, 2 «Σταγόνα» of ten drawings: «μου αρέσει η
  σταγόνα»). On every screen, filled: green for a save, dark grey with a bin for a delete, **red only for what went wrong** («το κόκκινο θα είναι στα errors»).
  In the middle on a phone, at the right on a computer. It plays where the device asks for less motion too (a small move in one place); «Κινούμενα εφέ: Όχι»
  leaves only a fade. The ten drawings live outside the project, in the owner's own library (skill `ui-gallery`).
- **[keyboard:room] What a search finds shows above the phone's keyboard, from the first letter** (owner, 2026-12-30). The page, the dialogs and the lists end where the
  keyboard starts. **The search stays where it is; covered, it moves only to the keyboard's edge** (owner, 2026-12-30: «κανονικά θα έπρεπε το search να είναι
  στα όρια του keyboard»), and from the first letter up by what two rows of results need. The keyboard gone, the page is back where it was, unless scrolled by hand.
- **[forms:order] WHERE and WHEN before HOW MUCH** (2026-11-12; the day 2026-12-24, R82): the card/cash first, then the day, then the amount, and the review
  lists them so. Why the day: a payment of a day the last balance update has counted takes nothing more from the card, so it must not be refused. Where the day
  sits on the same step as the amount it stays beside it and the check re-runs on either. «Ήρθε» and gap records: account above the amount. Bills and planner
  lines carry no account.
- **[form:yes-no] Yes/no starts on «Ναι»** in a new record (2026-11-12, 2026-11-16); an edit shows what is stored. **Unpicked** only where «Ναι» takes money
  from a card, erases records or takes something from another record: «Πέρασαν λεφτά από κάρτα;», what becomes of a loan when its goal is deleted, a full goal's
  «Το έχεις γράψει ήδη στα έξοδα;», «Είναι ο μισθός;» while another income is the salary, a goal's deposit/withdrawal «use». Not yes/no, unchanged: the
  planner's «Έρχονται ή φεύγουν;», a debt's direction, income «Λήγει;» (starts on Ποτέ), the business picker. «Με τόκο;» starts on no (`[debts:form]`). A «Ναι»
  that reveals a required field must be filled, or answered «Όχι».
- **[cash:look] Cash is a leather wallet with notes in it** (2026-12-25, «Α» of three: wallet, banknote, coins; he did not like the green pocket): the same
  drawing on the Banks page, in every picker and review, and small beside the name in Income.
- **[goal:category] A new goal asks first «Για τι είναι;»: his own expense categories** (2026-12-24, «Α» of two, over a ready list of the app's; built
  2026-12-25): the usual ones for goals first, then all with «Νέα» as their first, and «Απλά στην άκρη» for money with no purpose. The list can be grouped by
  it: there an older one waits under «Χωρίς κατηγορία» with the question on its row. What is spent from a goal is filed there. Investments are not asked. The
  icons keep their own natural colours («τα κανονικά τους χρώματα») — never one tint.
- **[goal:icon] A goal's / investment's icon is one emoji** (2026-11-16), as a category's: typed text is cut to its first character and refused as it is typed.
  An older text icon opens and saves as it is.
- **[save:never-hangs] The screen never hangs** (2026-11-13, SOS: a save hung 15 s on his iPhone though it had gone through). New/edit never wait for the
  server: instant close and toast, a failure said later. Online-only actions wait 7 s at most, then let go with «Συνεχίζει — θα σου πούμε», the record shown as
  pending, the real result as a toast. Every new/edit/delete shows an honest toast, its buttons locked while it runs.
- **[date:happened] What HAPPENED is dated today or earlier** (2026-11-14, MUST): transactions, transfers, goal and investment moves, the day a debt began (even
  when no money moved), repayments, bill payments, «Ήρθε», bank readings, closings. PLANNED may be future: due dates, schedules, deadlines, planner lines,
  pauses. Three layers: the calendar greys future days (`DateField happened`), the form refuses one, the money writers refuse a day after tomorrow
  (`refuseFutureDates`, a day of slack for time zones). A record already stored with a future day opens and saves as it is. *Don't:* relax it for a "happened"
  form, or add `happened` to a planned date.
- **[form:no-change] No change, no Save** (2026-11-13, MUST): an edit form's Save stays disabled until something really changed.
- **[business:pages] «Οι δουλειές μου» is its own sub-page** (2026-11-12, `/business/manage`), the other tabs on the main page; the menu is the way between
  them, for a page never shows two rows of tabs. A business keeps at least one income line (it can be 0 €).
- **[session:sign-out] Signing out lands on the public demo** (2026-11-12): the account's keys leave the device, which is unknown again until the next sign-in.
  A session that ends by itself, and account deletion, end on the sign-in form (a full made-up wallet right after deleting yours would read as «it didn't
  work»). *Don't:* send sign-out back to /login.
- **[names:layout] Payees & categories layout** (2026-11-16; owner, 2026-12-30: «στις κατηγορίες θέλω μία φαρδιά στήλη … δεν χρειάζεται να γράφει έτοιμη … με colored
  και από πάνω να λέμε τι είναι»). **Categories:** three columns by type from 1200px (the column IS the type, no badge); narrower, ONE wide list and the types as
  chips. Name + count, ⋮ for actions. The ready ones wear a coloured left edge, never a
  filled row («όχι να φαίνεται σαν selected», same day); a line on top says so, the word is for screen readers only. **Payees:** compact cards in a grid
  (4 per row on desktop, 2 on phones, 1 under 340px) with chips «Όλοι · Διπλοί», «Πιθανά διπλά» on top. The business's «Μέρες» from `md` up is the same grid.
- **[names:suggested] Every payee ever typed is suggested the next time, by itself** (owner, 2026-12-29: «nai kanto etsi opws to protineis»): from the
  transactions on the device, most used first — nothing is asked and nothing is stored. No mark or filter for it on the page («den katalavainw ti einai stis
  protaseis … megalwnei ton xwro»). A misspelt one goes by «Μετονομασία» or «Ένωση»; only a name no transaction carries can be deleted.
- **[debts:overview] Debts & loans = «Ζυγαριά»** (2026-11-16): PageTabs «Επισκόπηση · Σχέδιο αποπληρωμής · Αρχείο N»; a balance bar (what I owe red, what I am
  owed green, the net), the two sides beside each other on desktop, stacked on phones; each person/loan a compact row with how much is repaid and what is left.
  Settled debts move to **Αρχείο** by themselves — hidden, NOT deleted.
- **[bills:views] The same bills three ways: «Λίστα · Ο μήνας · Η χρονιά»** (2026-11-17). «Η χρονιά» = the twelve months ahead and what each bill costs a year.
  Beside them the shared `DensitySwitch` «Απλό · Κανονικό · Αναλυτικό», remembered per device; views left and density right, both fixed: off «Λίστα» the density
  keeps its room, hidden — he disliked the controls moving.
- **[manage:rows] «Διαχείριση» (Πάγια, Έσοδα): one switch and one ⋮ on each row** (owner, 2026-12-28 — picked Α of two mockups). A tap on the row opens the
  edit; the ⋮ holds «Επεξεργασία» and «Διαγραφή», so a name is read whole on a small phone. Rejected: Β, the buttons under the name.
- **[accounts:card-date] A bank card's date has no weekday: «25 Δεκ»** (owner, 2026-12-28 — picked 1 of two). Rejected: the date always on its own line.
- **[bills:list] Bills are one card per BILL; all its unpaid dates are listed inside** (owner, 2026-11-17: two unpaid periods of the water looked like one). The
  date-led timeline IS the list: head = icon · name · figure; inside, one line per date, led by a pocket-calendar block, with a status icon and its word at the
  right. Paid cards on a very soft green (`--paid-wash`). Sections with totals, earliest date first, two cards side by side where each gets 22rem. Density adds
  only at the card's FOOT: «Κανονικό» «Προηγούμενος» and «Επόμενος», «Αναλυτικό» the figures and the 6-month strip. Its hover became the app's one hover
  (`.hover-card` / `.hover-row`). **Rule:** a late card's lines add up to its figure; a section's total stays current periods only. *Don't:* group by month
  again, or show a late bill by one date.
- **[nav:section-tabs] A section is ONE menu entry; its pages are the header's tabs** (owner, 2026-12-04): Συναλλαγές, Έσοδα, Πάγια, Ημερολόγιο (`SectionTabs`),
  each page still its own address, so «back», bookmarks and links keep working and only the open page loads. What a page shows inside itself (views, density)
  stays BELOW the header. Δουλειά keeps its pages under the menu entry. **Δικαιούχοι and Κατηγορίες are two entries** (2026-12-09), each with the header's «+»
  like every other.
- **[debts:inside] Inside a debt, the amount comes first** (2026-12-24, R77): one hero card says what is left, how much is paid off and when it ends, deep red
  for what you owe, deep green for what you are owed; under it «+ Επιστροφή» and «Ενέργειες», three tiles, the last 3 payments, «Αν δίνεις παραπάνω;», the
  receipt folded. On a PC two columns. A person with several debts: the same hero for all, then each with its own bar and buttons. A repayment is money out, so
  a minus and never green. No density switch here; the bills keep it. A tap on a repayment opens it in a window, not under its row (owner, 2026-12-30).
- **[debts:own-page] A debt person/loan opens as its OWN PAGE** (2026-11-17: he got lost in the dialog), with «‹ Πίσω», «Ενεργά · Εξοφλημένα», «+ Επιστροφή» and
  «Ενέργειες», whose choices open as a STEP inside the same dialog. Prefer a page over a big dialog when a record has its own history and actions.
- **[page:addresses] Opaque ids in addresses** (2026-11-17): a URL that points at a record uses its random Firestore id or a hash, never a name — privacy, not
  access control (that is the security rules). No extra library.
- **[debts:archive-delete] Deleting from the archive keeps the transactions, no choice** (2026-11-17). Closed debts and their repayment records go; their money
  stays in Συναλλαγές, and no balance, total or history changes. The kept records are marked `debtKept`: ordinary and editable, never rewritten by the debt
  sync, still counted as a debt's money. A friend-paid goal: deposit and expense stay, the deposit unlinked. The key in `/debts/person/:key` is a small
  synchronous hash of the name.
- **[debts:open-delete] Deleting an OPEN debt erases its money records too** (2026-11-17; built 2026-11-30, R05), after a red warning with a triangle: one line
  per card or cash, what had come in and what had gone out, apart, and how many records (`debtCash.erasedByAccount`); Delete waits until the records are on the
  device. The text does NOT say «αλλάζουν τα υπόλοιπα»: a record older than a card's latest reading does not move its balance (he approved the wording).
- **[calendar:day-dialog] A day's dialog only shows** (owner, 2026-12-15, R75: «στο modal να μην είναι clickable το εσωτερικό view γιατί θα ανοίγει modal σε
  modal»): in the Calendar, the transactions calendar and the Business calendar, the rows in a day's dialog open nothing. On a phone the day's list sits under
  the month, not in a dialog, so its rows still open their record or page.
- **[ledger:course] «Πού πήγαν» and «Από πού ήρθαν» show how their total got there** (owner, 2026-12-15, R66, with a photo; picked «Α» of three): a small line
  between the heading and its total, climbing to the figure it ends at, red for out and green for in — a day at a time in a month (stopping at today), a month
  at a time in a year. From the records already on the device: no reads.
- **[summary:extremes] The dearest and the cheapest month stand out** (2026-12-15, R74): in Πάγια's «Σύνοψη» the highest column is red and the lowest green, in
  Έσοδα the other way round; said in words under the chart too. Nothing marked when every month is equal.
- **[percent:full] 100% only when it is full** (2026-12-25, he agreed to the proposal, R92): a goal's or a debt's percent is cut, never rounded up — 99.6% reads
  99% everywhere. Shares of a whole (categories, business lines) are still rounded.
- **[bills:first-cycle] Nothing is asked before a bill's first cycle, and an unpaid last part stays owed** (owner, 2026-12-28, R124: «ναι» to both proposals). A
  bill every N periods with «Έναρξη από» ahead reads as one that starts later until then (`chargedFrom`). A year in parts added after some were paid keeps
  asking for the parts due from the month it was added; the ones before it, not recorded, are no debt.
- **[bills:late-count] Late bills are counted in payments** (2026-12-25, he agreed to the proposal, R91): one bill two months late is «2 πληρωμές», in the
  heading as in the note.
- **[tiles:money] Every page's figures sit in ONE tile, `MoneyTile`, and wear their meaning** (2026-12-15, R64; everywhere 2026-12-28, R22): a soft wash of
  green (in) or red (out) with an edge and a small icon top right; the net takes its sign's colour; a figure with no side stays white, and a state (late, below
  zero) colours the figure alone. The Overview's «Μπήκαν / Βγήκαν τον μήνα» is one card with a bar, and stays. Not the filling tiles inside a goal's card, nor
  the bank cards.
- **[filters:height] Every control in a row of filters is one height** (2026-12-15, R63): `--control-h` (shape.css, 38px) for the search, a small select, a
  choice group, a period's ‹ › and a button beside them.
- **[transactions:tabs] «Όλες» and «Βιβλίο» stay as they are** (owner, 2026-12-30, R162: «tipota apo auta kratame pros to parwn auta pou exoume»). Four
  redesigns were shown: a two-sided book, search with a written summary, the month as a chart, one list with a year grid. *Don't:* propose one again unasked.
- **[ledger:kind] The ledger shows one kind at a time** (2026-12-15): «Όλα · Έσοδα · Έξοδα · Μετακινήσεις», single choice, its mark sliding.
- **[choice:group] A choice inside a page or a form is ONE grey group** (owner, 2026-12-15, R65), squarer than the outer tabs (`--radius-choice`), the chosen
  option a soft tint of the page's group colour (`--choice-*`), its words the page's text. **The mark slides** (`ChoiceSlides`); several chosen at once fade
  instead. A two-way owe/lend question keeps its red/green fill. Never a hand-made Bootstrap button group. Range chips and the planner's horizon pills are
  chips, not groups.
- **[window:tone] A money dialog's tone is on its HEADER, never its body** (2026-11-19, rule 15a): red for money out or owed by me, green for money in or owed
  to me; the BODY keeps the ordinary surface, because a red ground swallowed the red and green FIGURES on it. The band is as strong as the ink allows at 8:1
  (`--dialog-tone-wash`), with no secondary text on it. Handed out by `moneyToneHead`. *Don't:* bring back a wash over a dialog's body.
- **[button:actions] A window's buttons do not all look alike** (owner, 2026-12-25, R100: «το μάτι δεν ξέρει πού να πέσει»). The one or two main actions in the
  footer, everything else a row in the window that says what it does. Five rules: one filled button per window, what is pressed most · delete always with its
  word, in the same place, looking the same · «Κλείσιμο» goes where the × is there · no delete in the edit forms, it stays in the window that shows the record ·
  a test catches a window that strays. The how: rule 15b. *Exception:* the Planner's form keeps its delete for figures that have no other window. A form's
  footer: «‹ Πίσω» on one line, the save in the rest, equally tall.
- **[goal:card-buttons] The buttons of a goal's card are told apart by what they do, on one line** (2026-12-26): the deposit filled, «Έξοδο» in the expense
  colour, «Ανάληψη» outlined, an icon on the last two; with all three the deposit is called «Κατάθεση». «Ιστορικό» is in the ⋮ (2026-12-29).
- **[menu:icons] Every choice in a ⋮ menu has an icon, in the whole app** (owner, 2026-12-29). The type asks for it (`RowMenuItem.icon`).
- **[goal:card-gap] A goal without parts says its next step where the others show their parts** (2026-12-29): «Επόμενο βήμα · 62,50 € ως 31 Δεκ», up to the
  plan's figure for this month's end (`goalNextStep`). On its plan, «Λείπουν … ως το τέλος του μήνα» takes the place of the red «μήνες μετά την προθεσμία σου».
  A goal that starts later asks «τον μήνα» from its start, as the Planner does. Under the veil of a pause nothing counts up.
- **[bill:paid-next] A paid bill asks again a week before its next payment** (owner, 2026-12-26, R40): in «Θέλει εσένα» and in the menu's number, as the
  reminder window already did; not one paid every week. On «Πάγια» it stays among the paid ones. The rule: `billAsks`.
- **[bill:grace] A bill whose day has come and that still has grace days waits to be paid, and says until when** (owner, 2026-12-30, R143, Α of three): the card
  keeps its day in amber, «Περιμένει πληρωμή · Έχεις ως 14 Ιαν», the chip «μένουν 15 ημέρες», the window the same words. It counts in the menu's number and in
  «Θέλει εσένα» from the day it falls due until it is paid, never as late. Rejected: Β the last day large, Γ only «Έληξε» and a «Περιθώριο έως» chip.
- **[bill:window] A bill's window is to look at; what can be done to it is a view apart** (owner, 2026-12-30, R144, Α of three: «ένα view και ένα για actions,
  τώρα είναι όλα μαζί»). It shows the figure of its card and until when, this year's squares (every month a payment covers, into the next year when it runs there: R149), the last three payments; nothing there is pressed but «Όλα τα
  χρόνια» and «Όλες». «Ενέργειες» in the footer turns the same window to its actions, ‹ turns it back. **Whatever changes a payment is one view further**
  (R146, Α of two: «με τη δική τους λίστα και τα τετράγωνα μέσα»): «Πληρωμές» among the actions has the squares, pressed to pay or to open, and the rows to
  correct or delete. Rejected: Β a ⋮ in the header, Γ a switch on top; the payments under the actions.
- **[window:views] The windows of a goal and of an income are split the same way** (owner, 2026-12-30, Α of two): the figures and the history to read, one main
  button beside «Ενέργειες», everything else behind it. A goal's «Ανάληψη» is there too, and stays on its card. An income's «Αναίρεση Ήρθε» is one view further, with its
  own list. Rejected: Β three buttons in a goal's foot. A debt has its actions apart already; a transaction, a transfer, a card and a business entry have two
  buttons and stay as they are (`[button:actions]`).
- **[motion:views] A window's other view slides in** (owner, 2026-12-30, R145: «όχι στεγνά να ανοίγει κάτι και να κλείνει»): further in from the right, back
  from the left, as the steps of a form; a fade where the device asks for less motion. `SteadyScreens` in every window that has views.
- **[layout:wide-screens] Big screens get columns, not a narrower page** (owner, 2026-12-26, R69: «Στήλες»). Picked Α of two: cards and rows in 2–3 columns, the
  search about 320px, filters at their own width, the phone untouched. Rejected: Β the whole page narrower, in the middle. The how: `ui.md`.
- **[investment:gain] What comes out of an investment beyond what was in it is gain** (owner, 2026-12-26, R42): what is in it never goes below 0, and the next
  deposit counts whole (1.000 in, 1.200 out, 300 in: 300 in it, 200 gain). Its history shows the gain. Incomes do not change: the whole withdrawal was income
  already. The how: `docs/DATA_FLOW.md`.
- **[transactions:details] A transaction's details say each thing once** (2026-12-24): the dialog's title is the kind, in its colour; name, category and amount
  on top, the day the first box; one coloured line to what it is tied to, which opens it; boxes only for the rest; at the foot what the same name adds up to
  that year, when there is more than one. The wizards' review step is the same piece.
- **[window:offcanvas] No offcanvas panels** (owner, 2026-12-26, R115: «όχι, δεν μου άρεσαν»; he had asked where they would help). Shown and not picked: a
  record's details beside the list (from below on a phone), the phone's filters in a sheet, the calendar's day beside the month. Why: not recorded.
- **[window:back] «Ακύρωση» goes back to the window it was opened from** (owner, 2026-12-26, R108: «με την ακύρωση θα έπρεπε να συνεχίζει στο προηγούμενο modal,
  όχι να κλείσουν και τα 2 … να το λύσουμε γενικά»). Cancel and × alike, one window at a time; saved or deleted, none comes back; opened from the page itself,
  it closes to the page. `useWayBack`, on every page whose windows open one from another.
- **[form:check] «Έλεγχος», the last step of every form, says the important first** (2026-12-25): the record and its main figure on top, with a short line
  saying what the figure is; on an edit «Τι αλλάζει», only what differs; then a few grouped rows, a tap goes back to the step; what was left empty is one
  sentence. An answer that matters even as «Όχι» stays a row; sums, «Τι θα γίνει» and warnings stay. The transactions keep their own (`[transactions:details]`),
  under the same top. `FormCheck`.
- **[debts:form] Debt form** (2026-11-19): «Πήγε σε στόχο;» — only «Ναι» reveals the goal picker, nothing pre-picked because it links money. «Με τόκο;» ALWAYS
  starts on «Απλό χρέος». Opened from a person's page, the PERSON is locked; only which way it goes is asked.
- **[form:wizard] Forms are wizards** with a review step; Save only on review; no delete in them (`[button:actions]`); no close on backdrop. Yes/no inside a
  step = two choice tiles, not a switch.
- **[tabs:first] A page entered again opens on its first tab** (owner, 2026-12-30: «όταν αλλάζω tab και ξαναγυρνάω θέλω να είναι στο αρχικό tab»). The open tab
  lives in the address only: a refresh, «back» and a link that names a tab still land on it. How a list is shown (list or calendar, density) stays remembered.
- **[page:views] In-page views use `ViewSwitch`**; full-width segmented tabs only at page level. Card titles `.stat-head`. **Never truncate** a name or a
  deadline. No tabs inside sheets.
- **[overview:view-only] The Overview is view-only**: no buttons or modals there; rows link to their page, a goal to its moves there. The one window is
  «Επιλογή»'s months: it chooses what is shown and changes nothing.
- **[overview:made-of] «Περιουσία» keeps its lines** («Από τι αποτελείται»; owner, 2026-12-28, R34, «συμφωνώ» to keeping them): they add up to «Καθαρή θέση»,
  and «Σύνοψη» does not show them.
- **[overview:wide] On a computer (from 1200px) «Σύνοψη» is two columns** (owner, 2026-12-28, R24: Α of three, «αλλά θα ήθελα από εκεί να βλέπω και σε όλες τις
  κάρτες μου και μετρητά πόσα λεφτά έχω απευθείας, όπως το έχουμε τώρα»). Left: the money card with every bank and the cash, what wants doing, the goals. Right:
  in, out and net position, «Βγαίνεις ως τον μισθό», where the money went. The small tiles stay for narrower screens, which did not change. Rejected: Β today's
  page with a «Εκκρεμή» column, Γ no tabs, everything on one page.
- **[start:outline] The app's outline shows at once, and only the reader's language is downloaded** (owner, 2026-12-29, R132 step 1, after the Lighthouse
  measurement: «ναι ξεκίνα με το άμεσο περίγραμμα και τη μία γλώσσα»). In place of the blank screen: the frame of the page asked for, in the device's theme,
  colourway and group colour, or the sign-in form's; the page then lands on the same spots. The other language comes when it is asked for, the other pages after
  the first has opened. How: ARCHITECTURE, «Boot» and «i18n».
- **[page:skeleton] The skeleton shows at most 8 seconds** (2026-11-16, `SKELETON_MAX_MS`): he saw pages keep it for ever. Then the page's natural state: the
  true empty state when there is genuinely nothing, whatever is cached, or — never answered and nothing cached — the page's frame and add with a quiet line
  (`PageWaiting`), never error/retry words, never an empty state that isn't true. Retries go on silently.
- **[header:tabs-narrow] 320px: page tabs scroll sideways** rather than wrap (2026-11-12, "leave it").
- **[search:rule] Every search finds the same way** (2026-11-30): one rule, `shared/utils/search.ts` — case, accents and spaces aside, and a name written in the
  other alphabet («sklav» → «Σκλαβενίτης») — and one box, `SearchInput`. Greeklish is heard only ACROSS alphabets, so «shell» does not find «Shelter» (an
  agent's call, not the owner's).
- **[input:decimal] «3,44» and «3.44» both work in every number box** (2026-11-30, SOS from a friend's iPhone): a text box with the decimal keypad
  (`DecimalInput`), never the browser's number box. An invalid amount shows only the red frame and the line under it, no «!» inside: it squeezed the figure out
  of sight.
- **[input:narrow-rows] A row too narrow for its amounts gives them their own line** (2026-11-30, R04): a goal's parts are the name on the whole first line,
  «Από · Έως» under it; a payment's correction is the day, then the amount with ✓ / ✕.
- **[wizard:progress] The steps show the way walked, and every move is animated** (2026-12-20, R60): a step passed is a soft dot with ✓, the current one full
  with a halo; the line fills going forward and empties going back. Every wizard, through `WizardSteps`.
- **[wizard:height] A form's window only grows** (2026-12-25, R104): its title and steps stay where they opened; the buttons go down smoothly when a step needs
  the room and never come back up while it is open. A small step after a big one has empty room: accepted. `WizardSteps` (`useSteadyWindow`), or `SteadyScreens`
  where there is no rail.
- **[form:next-always] «Επόμενο» / «Αποθήκευση» always shown and pressable** (2026-11-30): pressed with something missing, the form marks the field red and says
  what it needs. Hidden, the reader does not know there is a next step; grey, he does not know what is missing. Exception: a single-pick step keeps Next grey
  until picked.
- **[form:amount-left] An amount that will not do is said when its field is left** (R22, 2026-12-28; the approved motion notes of 2026-12-20): not while it is
  typed, not only at «Next». Left empty, it waits for «Next». `MoneyInput`'s `wrong`; `MoneyInput.test.tsx` refuses a form without it.
- **[form:tap-moves-on] Transactions move on with the tap; every other form waits for Next** (2026-12-02: «γιατί είναι γρήγορα transactions»): tapping the kind,
  the category or the card goes to the next step. Going Back still unanswers the step.
- **[input:phone-16px] Fields are 16px on phones, so iOS never zooms in** (2026-12-02): touch screens only (`hover: none` + `pointer: coarse`); desktop keeps
  13–14px. Pinch-zoom stays allowed, for those who need it.
- **[planner:month-table] The planner's «Όλο το διάστημα» has no «Ανά μήνα» table** (2026-12-07, R08): on a phone it cut the balance column.
- **[planner:period-words] «Όλο το διάστημα» says each figure once, in few words** (owner, 2026-12-30: «έχει υπερβολικά πολλά λόγια»): a coloured box with
  whether the money lasts (from which day, how low), the subtraction with its result as the one large figure, a row a month (end, in, out). No explaining
  sentences, no split by kind (it is on «Μπαίνουν / Βγαίνουν»), no net a month. Emphasis: size for the answer, bold for days and amounts, green / red for in /
  out. *Don't:* underline, which here means a link. **The days of «Τι μένει, μέρα με μέρα» are boxes of one height**, whatever is in them.
- **[bills:per-month] A bill's own «/μήνα» is what it costs when charged; a spread figure says «μ.ό.»** (2026-12-07, R09). Monthly → its charge; less often → «≈
  X/μήνα αναλογία». Any figure that is a year ÷ 12 with months off in it is written «μ.ό. X / μήνα». The numbers themselves did not change.
- **[budgets:page] «Προϋπολογισμοί» is its own page, on the planner's limit lines** (2026-12-07): one month stepped with ‹ ›, its total on top, one card per
  limit; tapping one opens its months. The SAME lines as the planner, no second store; «+» opens the planner's line form.
- **[day:zones] A day written in Greece is that day anywhere** (owner, 2026-12-29: «ναι, φτιάξε το έτσι»). A day is stored as midnight where it was written, so
  in Rome, London or New York each one read as the day before. The app knows a Greek midnight (and UTC midnight, older records) and shows the day that was
  meant; nothing stored changes, no read is added, and on a device in Greece nothing moves. Known limit, told to the owner: what is written further east (Dubai,
  Sydney) reads a day early in Greece. Not done: converting old records, a separate day field, a zone per account.
- **[sync:plan] First the sync's faults, then a cheaper weekly check** (owner, 2026-12-28, after two analysts he asked for argued it out: «ναι προχώρα με τον
  συγχρονισμό»). The weekly whole read stays for 3–4 weeks while it records what it corrects, beside a trial `count()`; if the count finds the same, it takes
  the weekly place and a whole read comes every 60 days. Steps: ROADMAP R35.
- **[sync:two-devices] Two devices on one list: three steps, the read before a save first** (owner, 2026-12-29: agreed to the three steps in that order; why:
  not recorded). 1, built: a changed list is made again on the account's own copy before it is sent. 2, built (2026-12-30): with no connection the change waits on
  the device and goes alone when there is one; a reading marks the cards nobody read, and a record written offline keeps the time it was
  written (owner, 2026-12-30: «nai sumfwnw kai sta duo»). 3, built (2026-12-30): back in the app, what the other device changed is
  asked for, never under a half-filled form. How it works: `docs/DATA_FLOW.md`.
- **[accounts:fresh] The balance update and a new card work on fresh figures** (owner, 2026-12-29: «nai sumfwnw kai sta duo»): both ask what another device
  wrote as they open. A figure that changes meanwhile is shown and said («Μόλις ενημερώθηκε, ήταν …»); what was typed is never touched.
- **[data:download] «Κατέβασμα των δεδομένων μου»: one Excel with everything, a sheet for each thing** (owner, 2026-12-30, R148: «τον απλό χρήστη δεν τον
  νοιάζει, δεν ξέρει τι είναι το json»): one row in Ρυθμίσεις → Δεδομένα, and in the dialogs that clear the data or delete the account. Names in place of
  ids, the app's own totals, amounts as stored. Left out: what the app keeps for itself (alerts, answers given, sync). Loading a file back in is another
  decision, not taken.
- **[reset:ties] «Χρέη» and «Δουλειά» are two choices of their own in «Καθαρισμός δεδομένων»** (owner, 2026-12-28: «ναι πρόσθεσε Χρέη και Δουλειά»). While one
  of the two, or the transactions, stays, what they moved on the cards stays too, and the row says so: cleared without the transactions, their money is an
  ordinary record (as a debt deleted from «Αρχείο»); the transactions cleared without them, their movements stay, with the expense a friend paid for a goal.
  «Δουλειά» shows only to who has one.
- **[budgets:clear] Clearing «Προϋπολογισμοί» in Settings takes the limits off both pages** (owner, 2026-12-28: «κάνε αυτό που προτείνεις»): the planner's lines
  with categories go, the rest of the plan stays, and the switch says so.
- **[hero:pages] The page's one big card wears the page's own colour** (owner, 2026-12-28, R22: «το χρώμα της σελίδας», Α of three). Purple on «Τράπεζες &
  μετρητά», gold-brown on «Στόχοι» → «Επισκόπηση», blue on the Overview's «Λεφτά που έχεις», day and night; a debt keeps its red or green. On the banks the big
  figure is what can be spent, the one the Overview shows; the sum of the banks and what is in goals stand under it. On the goals it is what was put in, with
  what is left at the end of its bar, in place of two tiles. Rejected: Β blue on every page, Γ white cards as they were. The other pages have none: no single
  figure is what they are about.
- **[charts:look] Every chart has one look** (owner, 2026-12-28, R22: «to A»). A soft colour under the chart's ONE main line and a dot on today; full columns,
  rounded at their end; the same axis (short exact amounts: «2,55k €»), dashed guides and card under the pointer everywhere, the Overview's cash flow too.
  Several lines of equal weight get no colour under them. Rejected: Β the last amount written on the chart. The pieces: `src/shared/charts/` (COMPONENTS).
- **[motion:changes] What changes on screen moves to its new state** (owner, 2026-12-26, R48). **Figures:** only the digits that changed turn over
  (`RollingFigure`). **A press:** 0.95 on every button, 0.98 on a card. **‹ ›**, a wizard's steps and a page's tabs come in from the side you go to
  (`StepSlide`). **Sorted or filtered** rows slide to their places (`RowsShift`). **A refused «Next» or «Save»:** EVERY wrong field shakes at EVERY press and
  says what it needs; the first has the focus (`wrongField.ts`, one file for every form). The shake plays where the device asks for less motion too, as the
  owner's PC does; of the rest only a fade stays there; «Κινούμενα εφέ: Όχι» stops them all. No motion blur, no npm package. *Don't:* roll the figures of a list
  of records.
- **[motion:arrival] On every page the figures count up and the charts are drawn** (owner, 2026-12-26, R118: «να είναι common παντού»): once, as each is first
  seen (0,9 s), and each tab and view the first time it is opened (2026-12-28); gone back to, a tab is whole at once until the page is left, and so is the month
  a ‹ › brings. One place turns it on, `PageArrival` in `MainLayout`, so a new page has it by itself. It plays where the device asks for less motion too;
  «Κινούμενα εφέ: Όχι» stops it. Still: a list's rows, a form, a sentence, a table, a tooltip. A goal card's tanks move only with a save.
- **[motion:welcome-bar] The welcome screen's bar slides even when the system asks for less motion** (2026-12-07, R11): the second named exception beside the
  goal tanks' wave — slower (2,4 s), sideways only, stopped by «Κινούμενα εφέ: Όχι».
- **[form:limit-categories] A limit's categories are a step of their own** (2026-12-08): 1 Πότε · 2 Τι (name, amount) · 3 Κατηγορίες · 4 Έλεγχος (`EntryEditor`,
  the Planner and Budgets). Optional (none = a plain monthly amount, said on the check); no such step for money coming in. The transaction form's category
  cards, several at once with ✓, search on top; another limit's categories last, faded and dashed with its name.
- **[picker:frequent-categories] The categories you pick most come first** (2026-12-07): «Συχνές», a line «Όλες · Α–Ω», the rest — none twice. The last 3
  months, at least 2 uses, 6 at most, expenses and incomes apart, from the device's transactions (no read), counting records written by hand only. Searching:
  one list, those first. Every single-category picker (`CategoryPicker`).
- **[text:placeholder] A field's example text is plainly fainter than what is typed** (2026-12-08, R50): its own colour `--placeholder`, ≈5:1, a named exception
  to the 8:1 rule, in every theme.
- **[fab:asks] The floating «+» asks what to add on a page with its own new** (2026-12-07): a small menu over it, «Τι θες να προσθέσεις;», the page's new first,
  then «Νέα συναλλαγή»; the «+» turns to ✕; ✕, Escape, a tap outside or another page close it. Elsewhere it opens a new transaction at once. The header's «+» is
  unchanged.
- **[button:add-icon] The header's «+» wears its page's icon** (2026-12-08, R18): the menu's own, from `PAGE_ICONS`, with a small «+» badge on its corner; the
  same icon on the page's line in the floating «+»'s menu. The floating «+» itself stays a bare «+».
- **[statement:page] The statement is a page, its period a run of months in one year** (2026-11-24, 2026-12-08), «‹ Πίσω» to Ρυθμίσεις → Δεδομένα: the year with
  ‹ ›, twelve months in a grid — first tap starts the run, second ends it, «Όλο το έτος» takes all; months still to come can't be tapped. The address holds
  months only (`/statement?from=2026-01&to=2026-04`). **A business statement too** (2026-12-11): the tab «Δουλειά» (`/statement/business`), only with «Δουλειά»
  on, one business or all. It adds no personal figure: the personal one keeps «🏪 Δουλειά» as the days' net.
- **[actions:wait-for-data] Nothing that acts on the account's data opens before that data has come** (owner, 2026-12-08, R51): every «+», the app icon's
  shortcut, the account menu with Settings and signing out, resetting data and deleting the account stay shut, «Φορτώνουν τα δεδομένα σου…», until the records,
  categories and user document have answered. Navigation, light/dark and language stay open.
- **[planner:when-step] A line's «when» asks every-year months without a year** (2026-12-09): «Έναν μήνα» · «Κάθε μήνα» · «Έναν μήνα κάθε χρόνο» · «Κάποιους
  μήνες». In the last, «Επαναλαμβάνεται κάθε χρόνο;» comes FIRST: «Ναι» → twelve months without a year, each tapped on or off (`MonthPicks`); «Όχι» → «από /
  έως» with their year. A yearly repeat ends with a YEAR or «Ποτέ» («σταματά μετά το 2030»). An «έως» never offers a month or day before its «από», in every
  from–to pair. How it is stored: `[months:picked]`.
- **[months:picked] «Some months» are picked one by one, beside what is stored** (owner, 2026-12-20, R76): a planner line's «Κάποιους μήνες · κάθε χρόνο» and a
  bill's or an income's pause «κάθε χρόνο» store `months` (0–11) beside `from`. Nothing saved is converted: a stored run reads as before, shows its months
  picked, and is written the new way only when they are changed. A pause's «Από» stays: before it nothing is paused, so a pause set today never wipes months
  that were owed.
- **[nav:group-colours] The menu's four groups each have a colour** (owner, 2026-12-09: «επειδή είναι πολλά tabs χάνομαι»): Πού είσαι blue, Καθημερινά green,
  Σχέδιο amber, Τι έχεις & τι χρωστάς pink (by day a true violet). Which page is in which: `PAGE_GROUPS` (pageIcons.ts); a page in none (Settings), and «Πού
  είσαι», wear the colourway's own shell. **The page's «+» wears it** (2026-12-10): the header's a soft tint, the floating one filled. **So does the whole
  shell** — sidebar, top bar, footer — in ONE solid colour, a little deeper at night; its lettering is held to AA there, its icons to 3:1. The menu's icons are
  dark on a tile of their group's colour (R58, icon ≥ 8:1). Going to another group, the colour spreads as a ring from the tap, 650ms, for everyone: only colour
  changes. All of it held by `contrast.test.ts`.
- **[budgets:not-this-month] Limits that do not run in the month shown are listed, grey** (2026-12-09): «Δεν μετράνε αυτόν τον μήνα», dashed rows, each
  «έρχεται» or «τελείωσε», when it runs and its amount, and a ⋮ «Επεξεργασία / Διαγραφή». They count in none of the month's figures.

## Demo backlog

Moved to `docs/ROADMAP.md`, section 9 (2026-11-28) — the demo pass stays ALWAYS the last task.

