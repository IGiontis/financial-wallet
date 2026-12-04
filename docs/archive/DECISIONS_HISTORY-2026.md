# Αποφάσεις που αντικαταστάθηκαν — 2026

Όταν μια νέα απόφαση αντικαθιστά μια παλιά στο `docs/DECISIONS.md`, το παλιό κείμενο έρχεται εδώ
αυτούσιο, με το κλειδί του θέματος και την ημερομηνία που αντικαταστάθηκε. Τα πιο νέα πάνω.
Οι agents ΔΕΝ διαβάζουν αυτό το αρχείο ολόκληρο, μόνο το ψάχνουν όταν ο Ηλίας ρωτήσει για το παρελθόν.

## [nav:section-tabs] — αντικαταστάθηκαν 2026-12-04

- **At most ONE row of tabs/selectors-of-pages per page; section sub-pages only via the sidebar** (2026-11-17, owner): Bills' «Σύνοψη · Πληρωμές · Διαχείριση · Όλα» and Incomes' «Σύνοψη · Εισπράξεις · Διαχείριση · Όλα» link tabs removed — tabs over tabs over selectors left the inner views (view switch, density) no room. The sub-pages are the sidebar's children, as «Δουλειά» already did; the counts («Πληρωμές», «Εισπράξεις») stay on the sidebar. *Don't:* put a row of link tabs back over a page that has its own views.
- **Sub-pages are child routes in the sidebar**, not inner tabs (e.g. Transactions →
  «Ημερολόγιο συναλλαγών», 2026-11-12).
