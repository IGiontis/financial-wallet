# Αποφάσεις που αντικαταστάθηκαν — 2026

Όταν μια νέα απόφαση αντικαθιστά μια παλιά στο `docs/DECISIONS.md`, το παλιό κείμενο έρχεται εδώ
αυτούσιο, με το κλειδί του θέματος και την ημερομηνία που αντικαταστάθηκε. Τα πιο νέα πάνω.
Οι agents ΔΕΝ διαβάζουν αυτό το αρχείο ολόκληρο, μόνο το ψάχνουν όταν ο Ηλίας ρωτήσει για το παρελθόν.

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
