/** One part of a goal («Σπίτι 150–200» of a ski trip). The goal's target is the parts' `max` added up; see `goalParts`. */
export interface GoalPart {
  id: string;
  label: string;
  min: number;
  max: number;
  /** Said to be paid whole (✓). What was paid is its expenses' (`Transaction.goalPartId`). */
  done?: boolean;
}

/** Where a goal should be by now, and how far from it what it has collected is: above zero ahead, below it behind. */
export interface GoalPlace {
  should: number;
  gap: number;
  collected: number;
}

export interface InvestmentGoal {
  id: string;
  userId: string;
  name: string;
  icon?: string;
  color?: string;
  notes?: string;
  /** What it is for: an expense category, or `PUT_ASIDE` (`goalCategory.ts`). Absent: never asked — an older goal, or an investment. */
  categoryId?: string;
  goalType: InvestmentGoalType;
  targetAmount?: number;
  targetPeriod?: TargetPeriod;
  deadline?: Date;
  /**
   * "YYYY-MM-DD": the day the user means to start putting money in. Nothing is asked of the goal before that month:
   * what is left is spread from then to the deadline, in the Planner and on the goal, which is not behind before it (`goalPlace`).
   */
  planFrom?: string;
  /** What the target is made of, in the order they fill. Absent: one figure. */
  parts?: GoalPart[];
  isActive: boolean;
  isCompleted: boolean;
  completedAt?: Date;
  /** What became of its money (`goalEnd.ts`). Such a goal is completed for good, until it is opened again. */
  ended?: GoalEnd;
  createdAt: Date;
  updatedAt: Date;
}

/** How a goal ended, and the ids of what its ending wrote — what opening it again takes back. */
export interface GoalEnd {
  /** Spent, its money available again, or gone elsewhere (`to`). */
  how: "spent" | "back" | "moved";
  /** "YYYY-MM-DD". */
  on: string;
  /** The user's own money that was in it. */
  saved: number;
  spent: number;
  contributionIds: string[];
  /** The withdrawals' records in Transactions, and the new expenses. */
  transactionIds: string[];
  /** Every expense picked as already written, also one the goal's money did not reach: together they are what was spent. */
  tiedIds?: string[];
  /** Only for "moved". */
  to?: GoalEndTo;
}

/** Where the money of an ended goal went (`goalElsewhere.ts`). */
export interface GoalEndTo {
  kind: "debt" | "bill" | "goal" | "invest";
  /** The debt, the bill, the other goal or the investment. */
  id: string;
  /** Its name then: said even after it is deleted. */
  name: string;
  /** What the goal gave to it; the rest of `saved` is available again. */
  amount: number;
  /** The repayment (`debtPayments`) or the bill's payment (`billPayments`). */
  paymentId?: string;
}

export interface CreateInvestmentGoalDTO {
  name: string;
  icon?: string;
  color?: string;
  notes?: string;
  /** See `InvestmentGoal.categoryId`. */
  categoryId?: string;
  goalType: InvestmentGoalType;
  targetAmount?: number;
  targetPeriod?: TargetPeriod;
  deadline?: Date;
  /** See `InvestmentGoal.planFrom`. */
  planFrom?: string;
  parts?: GoalPart[];
}

export interface UpdateInvestmentGoalDTO {
  name?: string;
  /** `null` takes it off (cleared in the form); absent leaves it as it is. */
  icon?: string | null;
  color?: string | null;
  notes?: string | null;
  /** See `InvestmentGoal.categoryId`. */
  categoryId?: string;
  targetAmount?: number;
  targetPeriod?: TargetPeriod;
  deadline?: Date | null;
  /** See `InvestmentGoal.planFrom`. `null` takes it off. */
  planFrom?: string | null;
  /** `null` takes them off: back to one figure. */
  parts?: GoalPart[] | null;
  isActive?: boolean;
  isCompleted?: boolean;
  completedAt?: Date;
}

export interface InvestmentContribution {
  id: string;
  userId: string;
  goalId: string;
  amount: number;
  contributionType: ContributionType;
  date: Date;
  notes?: string;
  accountId?: string;
  /** See `Transaction.heldBy`. */
  heldBy?: string;
  /** See `CreateInvestmentContributionDTO.coveredBy`. */
  coveredBy?: string;
  debtId?: string;
  /** On a withdrawal that was spent: see `Transaction.paidExpenseId`. */
  paidExpenseId?: string;
  /** On a withdrawal whose expense was given back whole: it counts nowhere (`countedContributions`). */
  refundId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateInvestmentContributionDTO {
  goalId: string;
  amount: number;
  contributionType: ContributionType;
  date: Date;
  notes?: string;
  /**
   * For a savings goal, the bank the money is kept in (its balance does not change); for an investment, the one it left or
   * came back into. Absent for the main account, as on any transaction.
   */
  accountId?: string;
  /** Handed to this person to keep for the goal — see `Transaction.heldBy`. */
  heldBy?: string;
  /**
   * This person paid it for you: it counts toward the goal, but no money of yours moved and it has no mirror in Transactions.
   * The expense and the debt are written beside it (`createCoveredFunding`).
   */
  coveredBy?: string;
  /** The debt to `coveredBy` that came with it. */
  debtId?: string;
}

export interface InvestmentGoalWithStats extends InvestmentGoal {
  totalDeposited: number;
  totalWithdrawn: number;
  /** What is in it now, never below nothing on an investment: deposits less withdrawals, plus `totalGain`. */
  totalSaved: number;
  /** What came out of an investment beyond what was in it. Absent when nothing, and on a savings goal. */
  totalGain?: number;
  percentageReached?: number;
  remaining?: number;
  monthlyRequired?: number;
  yearlyRequired?: number;
  monthsLeft?: number;
  status?: InvestmentGoalStatus;
  /** Only a running goal with a deadline that is not full yet. */
  place?: GoalPlace;
  lastContributionDate?: Date;
  contributionCount: number;
  withdrawalCount: number;
  currentPeriodSaved?: number;
  // ── Carryover fields (recurring goals only) ───────────────────────────────
  arrears?: number; // total unpaid amount accumulated from past periods
  missedMonths?: number; // number of past periods where contribution < target
  periodSurplus?: number; // how much over target was paid in the current period
  periodCredit?: number;
  /** What other people paid toward it: part of `totalSaved` but never in your bank, nor held by anyone (`goalHolding`). Absent when nobody did. */
  covered?: { person: string; amount: number; debtIds: string[] }[];
  totalCovered?: number;
  /**
   * What the goal has already paid of expenses, out of `totalSaved`. Absent when nothing, on a goal that repeats, and on one
   * kept aside for a time of need: there, money taken is money to put back.
   */
  spentSoFar?: number;
}

export type InvestmentGoalType = "targeted" | "open_ended";

export type TargetPeriod = "monthly" | "yearly" | "custom";

export type ContributionType = "deposit" | "withdrawal";

/** `not_started`: nothing is in it, and nothing is late yet. */
export type InvestmentGoalStatus = "not_started" | "on_track" | "behind" | "ahead" | "completed";
