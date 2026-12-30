/** An income line («Ταμείο») or an expense line («Εμπορεύματα») of a business. Closings name it by `id`, so a rename writes to none of them. */
export interface BusinessLine {
  id: string;
  name: string;
  /** Taken off the business while closings still name it: not offered in a new closing, but kept so those still say what it was. */
  removed?: boolean;
}

/** A business of the user's, on the user document (workspace key `businesses`), so reading or renaming one costs nothing per closing. */
export interface Business {
  id: string;
  name: string;
  incomeLines: BusinessLine[];
  expenseLines: BusinessLine[];
}

/** One income of a day's closing: which income line, how much (> 0, base currency). */
export interface BusinessIncome {
  lineId: string;
  amount: number;
}

/** One expense of a day's closing: an expense line of the business (`lineId`), or a one-off «άλλο έξοδο» with its own `name`. */
export interface BusinessExpense {
  lineId?: string;
  name?: string;
  /** Positive, in the base currency. */
  amount: number;
  note?: string;
}

/**
 * One «κλείσιμο ημέρας» (collection `businessEntries`). Profit = Σ incomes − Σ expenses, and it reaches the user's own money
 * as ONE linked transaction (`linkedTransactionId` ↔ `Transaction.businessEntryId`), written, changed and deleted with the
 * closing. Nothing else of the business reaches the personal totals.
 */
export interface BusinessEntry {
  id: string;
  userId: string;
  /** The `Business` (on the user document) this closing belongs to. */
  businessId: string;
  date: Date;
  /** Only lines with an amount (> 0); ≤ 30. */
  incomes: BusinessIncome[];
  /** Only lines with an amount (> 0); ≤ 30. */
  expenses: BusinessExpense[];
  /** The distinct line ids the closing names, incomes and expenses (≤ 60). */
  lineIds?: string[];
  notes?: string;
  /** The personal record of the day's profit or loss; absent when it came to 0. */
  linkedTransactionId?: string;
  /** The card or cash the profit went into (or the loss came out of). */
  accountId?: string;
  createdAt: Date;
  updatedAt: Date;
}

/** What the closing form writes; the data layer adds `userId`, `lineIds` and the timestamps. */
export type BusinessEntryInput = Pick<BusinessEntry, "businessId" | "date" | "incomes" | "expenses" | "notes" | "accountId">;
