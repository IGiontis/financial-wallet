export type BillFrequency = "weekly" | "monthly" | "yearly";

/** A stretch of months when a bill is not charged. It may come back (`to`), and may come back every year (`yearly`). */
export interface BillPause {
  /** First month not charged, "YYYY-MM". */
  from: string;
  /** Last month not charged, inclusive. Absent: it does not come back. */
  to?: string;
  /** Off over the same months every year, beginning with `from`. Needs `to` or `months`. */
  yearly?: boolean;
  /**
   * Yearly only: the months off, 0–11, picked one by one; they need not touch. When present, `to` is not read; a pause stored
   * without it keeps its `from`–`to`.
   */
  months?: number[];
}

export interface Bill {
  id: string;
  userId: string;
  name: string;
  /** In base currency. For a variable bill (`isVariableAmount`) an *estimate* for forecasting; the real figure is on each payment. */
  amount: number;
  /** Electricity, water… — the charge differs every period, so ask when paying. */
  isVariableAmount?: boolean;
  categoryId: string; // expense category this is logged under when paid
  frequency: BillFrequency;
  /** Repeat every N periods of `frequency`, 1 by default (monthly with 3 = quarterly). Anchored to `anchorDate`, or `createdAt` for older bills. */
  intervalCount?: number;
  /** Start of the very first period — anchors every later period bucket. */
  anchorDate?: Date;
  dueDay?: number; // monthly/yearly: day of month (1–31); weekly: weekday (0=Sun … 6=Sat)
  dueMonth?: number; // yearly only: month (0–11)
  /** Days after `dueDay` the bill can still be paid without consequence. 0 or undefined means a hard deadline. */
  graceDays?: number;
  /**
   * Split each period's total into this many payments. 1 or undefined means the whole thing at once. `amount` stays the total
   * for the period; only what is handed over on the day is divided.
   */
  installmentCount?: number;
  /** Months between instalments: 1 = monthly, 3 = quarterly, 6 = twice a year. */
  installmentIntervalMonths?: number;
  notes?: string;
  icon?: string;
  color?: string;
  isActive: boolean;
  /** When it is not charged. See `BillPause`. */
  pause?: BillPause;
  /** "YYYY-MM": the first month it is charged; nothing before it is owed. Absent: charged from when it was added. See `isPausedOn`. */
  startsOn?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateBillDTO {
  name: string;
  amount: number;
  isVariableAmount?: boolean;
  categoryId: string;
  frequency: BillFrequency;
  intervalCount?: number;
  anchorDate?: Date;
  dueDay?: number;
  /** `null` from an edit that left yearly — see `updateBill`. */
  dueMonth?: number | null;
  graceDays?: number;
  /** `null` from an edit that cleared it — see `updateBill`. */
  notes?: string | null;
  icon?: string;
  color?: string;
  installmentCount?: number;
  installmentIntervalMonths?: number;
  /** `null` from an edit that switched the pause off — see `updateBill`. */
  pause?: BillPause | null;
  /** See `Bill.startsOn`. `null` from an edit that cleared it. */
  startsOn?: string | null;
  /** Switched off: kept, counted nowhere. On unless said. */
  isActive?: boolean;
}

export interface UpdateBillDTO {
  name?: string;
  amount?: number;
  isVariableAmount?: boolean;
  categoryId?: string;
  frequency?: BillFrequency;
  intervalCount?: number;
  installmentCount?: number;
  installmentIntervalMonths?: number;
  anchorDate?: Date;
  dueDay?: number;
  /** `null` clears it: the bill is not yearly. */
  dueMonth?: number | null;
  graceDays?: number;
  /** `null` clears it. */
  notes?: string | null;
  icon?: string | null;
  color?: string | null;
  isActive?: boolean;
  /** `null` clears it. */
  pause?: BillPause | null;
  /** See `Bill.startsOn`. `null` clears it. */
  startsOn?: string | null;
}

export interface BillPayment {
  id: string;
  userId: string;
  billId: string;
  periodKey: string; // "2026-07" (monthly), "2026-W30" (weekly), "2026" (yearly)
  /** Which instalment of the period this settles, 0-based. Absent means the only one. */
  installmentIndex?: number;
  amount: number;
  paidDate: Date;
  transactionId?: string; // the mirrored expense transaction
  /**
   * A CLEARING bill («εκκαθαριστικός»): this payment settled several periods with one figure. It carries the whole amount and
   * the one expense; these are the ids of the other periods' rows, each with `coveredBy` set and an amount of 0. Deleting this
   * payment takes them with it.
   */
  covers?: string[];
  /**
   * Settled by a clearing bill: the id of that payment. Amount 0 and no expense, as the money left once, in the clearing. It
   * keeps the period settled and is left out of averages (`averagePaidAmount`).
   */
  coveredBy?: string;
  /**
   * Many periods paid at once (`[bill:prepay]`), not a clearing: kept the same way (`covers` / `coveredBy`), but every period
   * counts its own share of the amount (`periodPaidAmount`). On the payment and on each covered row.
   */
  together?: boolean;
  createdAt: Date;
}

export interface CreateBillPaymentDTO {
  billId: string;
  periodKey: string;
  installmentIndex?: number;
  amount: number;
  paidDate: Date;
  transactionId?: string;
  covers?: string[];
  coveredBy?: string;
  together?: boolean;
}

export interface BillWithStatus extends Bill {
  /** Average of recent real payments — the useful figure for variable bills. */
  averagePaidAmount?: number;
  /** Cheapest/dearest of those same payments, for "usually €80–122". */
  paidAmountRange?: { min: number; max: number };
  currentPeriodKey: string;
  isPaidThisPeriod: boolean;
  /** How many consecutive *future* periods are already paid, after the current one. */
  paidAheadCount: number;
  /** Last day of the last period of that run — «Πληρωμένο ως Δεκ 2027». Only when something ahead is paid. */
  paidThrough?: Date;
  payment?: BillPayment; // the payment record for the current period, if paid
  payments: BillPayment[]; // all payments for this bill, newest first (history)
  /** Instalments the period is split into. 1 for an ordinary bill. */
  installmentTotal: number;
  /** How many of them are settled for the current period. */
  installmentsPaid: number;
  /** Which one comes next, 0-based. Absent once the period is fully settled. */
  nextInstallmentIndex?: number;
  /** Still owed on the current period, across every instalment left in it. */
  outstandingAmount: number;
  lastPaidDate?: Date;
  nextDueDate?: Date;
  /** Last day the money must actually be there — `nextDueDate` plus any grace. */
  deadline?: Date;
  monthlyEquivalent: number; // normalized cost per month, for the overview total
}
