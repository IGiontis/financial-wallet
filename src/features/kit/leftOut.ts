/** Pieces of `docs/COMPONENTS.md` this page does not draw, and why. `kitShowsAll.test.ts` holds the list to the shared folders. */
export const LEFT_OUT: Record<string, string> = {
  "shared/components/DataReadyProvider.tsx": "Δεν ζωγραφίζει τίποτα: λέει πότε ήρθαν τα στοιχεία του λογαριασμού.",
  "shared/components/PageAddProvider.tsx": "Δεν ζωγραφίζει τίποτα: λέει στο «+» τι προσθέτει η σελίδα.",
  "shared/components/TopbarTitle.tsx": "Ζει στην πάνω μπάρα, που θέλει σύνδεση.",
  "shared/components/ThemeSwitch.tsx": "Αλλάζει το θέμα που έχει σωσμένο η συσκευή.",
  "shared/components/OfflineBanner.tsx": "Βγαίνει μόνο χωρίς σύνδεση ή χωρίς ισοτιμία, κάτω κάτω στην εφαρμογή.",
  "shared/components/UpdatePrompt.tsx": "Βγαίνει μόνο όταν περιμένει νέα έκδοση, και πιάνει όλη την εφαρμογή.",
  "shared/motion/PageArrival.tsx": "Δεν ζωγραφίζει τίποτα: λέει αν η σελίδα ανοίγει τώρα, για να μετρήσουν τα ποσά της.",
  "shared/motion/StandStill.tsx": "Δεν ζωγραφίζει τίποτα: κρατά ακίνητα τα ποσά κάτω από ένα πέπλο.",
  "features/accounts/AccountPicker.tsx": "Θέλει τους λογαριασμούς του χρήστη· η κάρτα του (BankCard) είναι στις «Κάρτες».",
  "features/categories/CategoryPicker.tsx": "Θέλει τις κατηγορίες του χρήστη.",
  "features/transactions/components/PayeeInput.tsx": "Θέλει τους δικαιούχους του χρήστη.",
  "features/calendar/components/MonthCalendar.tsx": "Το περιεχόμενο κάθε μέρας το δίνει η σελίδα που το δείχνει.",
};
