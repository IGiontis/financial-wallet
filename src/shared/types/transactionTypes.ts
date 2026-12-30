export interface Transaction {
  id: string;
  userId: string;
  amount: number;
  type: TransactionType;
  categoryId: string;
  date: Date;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  notes?: string;
  metadata?: FuelMetadata;
  recurringTransactionId?: string;
  billId?: string; // set when this expense was logged by paying a recurring bill
  /** Logged with «Ήρθε» on the Incomes page, the mirror of `billId`: the record is the proof, so deleting it takes the «Ήρθε» back everywhere. */
  incomeId?: string;
  /**
   * The day that income was expected, "YYYY-MM-DD". Ties the record to one occurrence (`income:{id}:{incomeDue}`): an October
   * salary paid on 28 September counts for October.
   */
  incomeDue?: string;
  /**
   * Already inside the bank reading taken on its own day («Ήταν ήδη στην τράπεζα;»). The record is written after the reading,
   * so without this it would be counted on top of a balance that already holds it. See `isAfterReading`.
   */
  inReading?: boolean;
  /** Which of the Banks & cash accounts it came out of or went into. Optional — see `AccountPicker`. */
  accountId?: string;
  /**
   * Written by a loan, not typed: the money a debt moved through a card. Kept in step with the debt by `syncDebtCash`; changed
   * and deleted on «Χρέη & δάνεια», never here.
   */
  debtId?: string;
  /** The repayment it is part of, for "principal" and "interest". */
  debtPaymentId?: string;
  /**
   * "loan": the money borrowed or lent; "principal": the part of a repayment that came off the debt — both a transfer, not
   * income or spending. "interest": what was paid for the loan, which is spending (on money lent, income). See `isDebtTransfer`.
   */
  debtPart?: DebtCashPart;
  /**
   * Its debt was deleted and the money kept: not locked to a debt (`recordLock`), never rewritten or removed by the debt sync
   * (`debtCashDrift`), and still counted as a debt's money (`debtId`, `debtPart` stay), so no total moves.
   */
  debtKept?: boolean;
  /**
   * One half of a move between two of your own accounts: the "out" half an expense on the one it left, the "in" half an income
   * on the one it reached, both under one id. Neither is income or spending (`isMoneyMove`). Changed and deleted as a pair.
   */
  transferId?: string;
  transferPart?: "out" | "in";
  /**
   * Money paid for a goal that did not happen, and given back (`goalRefund.ts`): "out" the day it was paid, "in" the day it
   * came back. It changes only what the card held in between (`isMoneyMove`), and only the card's own list shows it. The
   * goal's records of the same money carry it too.
   */
  refundId?: string;
  refundPart?: "out" | "in";

  // ── Investment transaction flags ──────────────────────────────────────────
  isInvestmentTransaction?: boolean;
  goalId?: string;
  isGoalTransaction?: boolean;
  goalName?: string;
  contributionType?: "deposit" | "withdrawal";
  /**
   * A goal's money handed to someone to keep: gone from your banks (its card goes down) but still the goal's, not spent.
   * Absent: it sits in your own bank, set aside. See `goalHeldDelta`.
   */
  heldBy?: string;
  /** On a goal's withdrawal that was spent: the expense it paid; the lists show the expense alone (`oneRowPerMove`). Absent: the money is free again. */
  paidExpenseId?: string;
  /**
   * On an expense a goal paid: which goal (its name kept for after it is deleted) and how much of the amount (`goalPaid`). The
   * goal's withdrawal names this expense back through `paidExpenseId`.
   */
  fromGoalId?: string;
  fromGoalName?: string;
  fromGoalAmount?: number;
  /** Which of that goal's parts it paid (`GoalPart.id`). */
  goalPartId?: string;
  /** On this device only, never stored: the four fields above were worked out as the record was read (`pairOldGoalSpends`). */
  tiedOnRead?: true;
  /**
   * Written by a «Κλείσιμο ημέρας»: the day's profit coming into a card (an income), or its loss covered from one (an
   * expense). The closing (`BusinessEntry`) names it back through `linkedTransactionId`; the two are written, changed and
   * deleted together, from the «Δουλειά» page only. Its `categoryId` is `BUSINESS_CATEGORY_ID`.
   */
  businessEntryId?: string;
  /** The business that closing belongs to — how deleting a business finds its records. */
  businessId?: string;
}

export interface CreateTransactionDTO {
  amount: number;
  type: TransactionType;
  categoryId: string;
  date: Date;
  description: string;
  notes?: string;
  isInvestmentTransaction?: boolean;
  metadata?: FuelMetadata;
  goalId?: string;
  goalName?: string;
  isGoalTransaction?: boolean;
  contributionType?: "deposit" | "withdrawal";
  billId?: string;
  /** See `Transaction.incomeId`, `incomeDue` and `inReading`. */
  incomeId?: string;
  incomeDue?: string;
  inReading?: boolean;
  accountId?: string;
  /** See `Transaction.heldBy`. */
  heldBy?: string;
  /** See `Transaction.paidExpenseId` and `fromGoalId`. */
  paidExpenseId?: string;
  fromGoalId?: string;
  fromGoalName?: string;
  fromGoalAmount?: number;
  goalPartId?: string;
  /** See `Transaction.debtId`, `debtPaymentId` and `debtPart`. */
  debtId?: string;
  debtPaymentId?: string;
  debtPart?: DebtCashPart;
  /** See `Transaction.businessEntryId` and `businessId`. */
  businessEntryId?: string;
  businessId?: string;
  /** See `Transaction.refundId`. */
  refundId?: string;
  refundPart?: "out" | "in";
}

export interface UpdateTransactionDTO {
  amount?: number;
  type?: TransactionType;
  categoryId?: string;
  date?: Date;
  description?: string;
  /** `null` takes it off (cleared in the form); absent leaves it as it is. */
  notes?: string | null;
  /** Always spoken for by the edit form: absent takes the fuel details off. */
  metadata?: FuelMetadata;
  /** `null` takes it off; absent leaves it as it is. */
  accountId?: string | null;
}

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  icon?: string;
  color?: string;
  isDefault: boolean;
  /** A ready one this user renamed or gave another icon: what it was. Never stored on it (`categoryPresets`). */
  seed?: { name: string; icon?: string };
  /** A ready one this user hid: offered in no form. */
  hidden?: boolean;
  userId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCategoryDTO {
  name: string;
  type: TransactionType;
  icon?: string;
  color?: string;
}

export interface UpdateCategoryDTO {
  name?: string;
  /** `null` takes it off. */
  icon?: string | null;
  color?: string | null;
}

export type FuelType = "petrol" | "diesel" | "lpg" | "cng" | "electric";

export interface FuelMetadata {
  fuelType: FuelType;
  pricePerUnit: number;
  quantity: number;
  totalCost: number;
  odometer?: number;
  place?: string;
}

export type TransactionType = "income" | "expense" | "investment";

export interface DateRange {
  startDate: Date;
  endDate: Date;
}

export interface ChartDataPoint {
  label: string;
  value: number;
  color?: string;
}

/** Which part of a debt's money a transaction is — see `Transaction.debtPart`. */
export type DebtCashPart = "loan" | "principal" | "interest";
