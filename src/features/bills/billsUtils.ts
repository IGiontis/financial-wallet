// What a bill owes, when and for which months: the one door to `logic/`, a file per question. Each imports only the ones before it:
// periods, then instalments and pauses, then payments, then the rest.

export { getIntervalCount, periodMonths, getPeriodStart, shiftPeriodStart, getPeriodKey, getCurrentPeriodKey, getPeriodDueDate, getNextDueDate, getGraceDays, isHardDeadline, getDeadline, billBorn, periodRan } from "./logic/periods";
export { getInstallmentCount, getInstallmentInterval, installmentIntervalOptions, paymentInstallment, installmentAmount, installmentDueDates, paidInstallments, isPeriodSettled } from "./logic/instalments";
export { yearlyPauseMonths, startsLater, isPausedOn, firstUnpausedDue, chargedShare, type PauseStretch, currentPause, isStoppedNow } from "./logic/pauses";
export { averagePaidAmount, paidAmountRange, perPeriodShare, periodPaidAmount, mainPayment, billHistory, paymentToUndo, unpaidParts, paidThisPeriod, type PeriodOption, getPeriodOptions, paidRun, monthlyEquivalent, expectedAmount } from "./logic/payments";
export { computeBillStatus } from "./logic/status";
export { MAX_ARREARS_LOOKBACK, arrears, type BillOverdue, billOverdue, amountOwedNow, owedNowItems, amountDueNext, restingNow, outstandingTotal } from "./logic/overdue";
export { type BillGroup, daysUntilDue, getBillGroup, earliestDeadline, daysUntilDeadline, isInGracePeriod, type BillUrgency, URGENT_DAYS, billUrgency, billAsks, billsNeedingAttention, type GroupedBills, groupBills, overdueBills } from "./logic/urgency";
export { type CashCheckpoint, cashRunway } from "./logic/runway";
export { type PeriodTotals, type MonthForecastItem, type MonthForecast, monthForecast, periodTotals, totalsAreApproximate, type SalaryShare, salaryShare, type MonthAhead, YEAR_AHEAD_MONTHS, yearAhead, type CategoryCost, yearlyBreakdown } from "./logic/forecast";
export { getFrequencyLabel, type CadenceTone, cadenceTone, groupByCadence } from "./logic/cadence";
export { type MonthChipStatus, type MonthChip, supportsMonthStrip, billMonthStrip, type MonthCellStatus, type MonthInstallment, type MonthCell, billCoverageYears, billCoverage, coverageForMonths } from "./logic/coverage";
export { type ClearablePeriod, clearablePeriods } from "./logic/clearable";
