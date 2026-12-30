// Money lent and borrowed between people, kept apart from transactions: borrowed money is not income and repaying it is not
// spending, and either would wreck the averages. The Planner reads what you owe, because it has to be found from somewhere.

/** Which way the money went. Never inferred from a sign — see `debtsUtils`. */
export type DebtDirection = "owed_by_me" | "owed_to_me";

/**
 * Whether the rate can move. Absent means fixed. A floating loan follows an index (Euribor, the ECB's rate) plus a margin
 * fixed for its life; the index is re-read every one, three or six months, so figures derived from it are true only today.
 */
export type DebtRateType = "fixed" | "floating";

/** What was still owed, let go of on a day, and why. The debt stays, with its history. No money moves: nothing was paid or received. */
export interface DebtForgiveness {
  date: Date;
  /** What was still owed when it was forgiven. */
  amount: number;
  note?: string;
  /** Called off, not forgiven: what it paid for was cancelled and the money went back to the lender. Settled the same way; said «Ακυρώθηκε». */
  refund?: boolean;
}

export interface Debt {
  id: string;
  userId: string;
  /** Who it is with. Also the grouping key on the list. */
  person: string;
  direction: DebtDirection;
  /** "Δανεικά για ενοίκιο" — optional, since most loans are just money. */
  label?: string;
  /** What was originally handed over, in base currency. */
  amount: number;
  /** When it happened. */
  date: Date;
  /** When it is meant to come back. Most loans between friends have none. */
  dueDate?: Date;
  /**
   * Annual interest, as a percentage; its presence is what makes a debt a loan. With a rate the balance grows between
   * payments and the monthly cost is the bank's instalment, not the balance divided by the months left.
   */
  interestRate?: number;
  /** How many monthly payments the loan runs for. Meaningless without a rate. */
  termMonths?: number;
  /**
   * Months at the start that carry no interest («άτοκες δόσεις»): the rate applies only to what is still owed once they run
   * out. Covering the whole term makes it interest-free.
   */
  interestFreeMonths?: number;
  /** Fixed for the whole term, or an index that moves. Absent means fixed. */
  rateType?: DebtRateType;
  /** The index a floating loan follows, as last recorded, and the bank's spread over it. `interestRate` stays the all-in rate the two add up to. */
  baseRate?: number;
  margin?: number;
  /** When the index was last entered. A floating rate read a year ago is a guess. */
  rateReviewedAt?: Date;
  notes?: string;
  /**
   * Where the money went or came from: a card, cash, or "" for no particular one (the main account). Its presence is what
   * makes a debt move money; an older one without it moves nothing.
   */
  accountId?: string;
  /** The goal this debt paid for a part of, if it did — see `InvestmentContribution.coveredBy`. */
  forGoalId?: string;
  /** The expense written with this debt when someone paid part of a goal (`createCoveredFunding`), so calling it off can take it back. */
  coveredExpenseId?: string;
  /** Let go of — see `DebtForgiveness`. Nothing is owed from its date on. */
  forgiven?: DebtForgiveness;
  /** Written from a bank reading on the reading's own day; its money carries it — see `Transaction.inReading`. */
  inReading?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** One movement against a debt — a repayment, whole or partial. */
export interface DebtPayment {
  id: string;
  userId: string;
  debtId: string;
  amount: number;
  date: Date;
  /** The card or cash it moved through — see `Debt.accountId`. Absent on older repayments. */
  accountId?: string;
  /** Why, or how, in the user's words: «τα έδωσε στο χέρι». Read back in the history. */
  notes?: string;
  /** Paid with a goal's money: which goal, and how much of it. Its money in Transactions carries it (`debtCashRecords`). */
  fromGoalId?: string;
  fromGoalName?: string;
  fromGoalAmount?: number;
  createdAt: Date;
  /** Written from a bank reading on the reading's own day; its money carries it — see `Transaction.inReading`. */
  inReading?: boolean;
}

export interface CreateDebtDTO {
  person: string;
  direction: DebtDirection;
  label?: string;
  amount: number;
  date: Date;
  dueDate?: Date;
  /** Annual percentage. Its presence is what makes this a loan rather than an IOU. */
  interestRate?: number;
  termMonths?: number;
  interestFreeMonths?: number;
  rateType?: DebtRateType;
  baseRate?: number;
  margin?: number;
  rateReviewedAt?: Date;
  notes?: string;
  /** See `Debt.accountId`. */
  accountId?: string;
  /** See `Debt.forGoalId`. */
  forGoalId?: string;
}

export interface UpdateDebtDTO {
  person?: string;
  direction?: DebtDirection;
  /** `null` takes it off. */
  label?: string | null;
  amount?: number;
  interestRate?: number;
  termMonths?: number;
  interestFreeMonths?: number;
  rateType?: DebtRateType;
  baseRate?: number;
  margin?: number;
  rateReviewedAt?: Date;
  date?: Date;
  dueDate?: Date | null;
  /** `null` takes it off. */
  notes?: string | null;
  /** See `Debt.forgiven`. `null` takes the forgiveness back. */
  forgiven?: DebtForgiveness | null;
}

export interface CreateDebtPaymentDTO {
  debtId: string;
  amount: number;
  date: Date;
  /** The card or cash it was paid from or into; "" for the main account. Absent: moves nothing. */
  accountId?: string;
  /** See `DebtPayment.notes`. */
  notes?: string;
  /** See `DebtPayment.fromGoalId`. */
  fromGoalId?: string;
  fromGoalName?: string;
  fromGoalAmount?: number;
}

export interface DebtWithStatus extends Debt {
  /** Every repayment against it, newest first. */
  payments: DebtPayment[];
  /** Total repaid so far. */
  paid: number;
  /** What is still open. Never negative — an overpayment settles, it does not reverse. */
  remaining: number;
  isSettled: boolean;
}

/** One person's whole position, which is what the list actually shows. */
export interface DebtPerson {
  person: string;
  /** Still open, in each direction. */
  owedByMe: number;
  owedToMe: number;
  /** owedToMe − owedByMe. Positive means you are up with this person. */
  net: number;
  openCount: number;
  debts: DebtWithStatus[];
}
