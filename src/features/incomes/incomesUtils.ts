// The incomes' figures: the one door to `logic/`. What an income is (`shape`), when it comes (`occurrences`), what it brings (`amounts`),
// whether it has come (`arrived`), and what the month, the year and the form read from them.

export { INCOMES_KEY, DECLINED_SALARY_KEY, INCOME_KINDS, type IncomeKind, INCOME_FREQUENCIES, type IncomeFrequency, KIND_ICON, type Income, MAX_EVERY, everyOf, isActiveIncome, cleanIncome, cleanIncomes, upsertIncome, newIncomeId, WEEKEND_DAYS, incomeIcon } from "./logic/shape";
export { type IncomeOccurrence, incomeOccurrenceKey, incomeStart, incomeEnd, incomeOccurrences, ownDay, nextIncomeOccurrence, incomeStartsLater, incomeEndsOn } from "./logic/occurrences";
export { VARIABLE_MEAN_COUNT, type IncomeArrival, incomeArrivals, type ExpectedAmount, expectedAmount, salaryIncome, incomeInMonth, monthlyEquivalent } from "./logic/amounts";
export { EARLY_LABEL_DAYS, type IncomeState, type IncomeStatus, isSettled, needsYou, type IncomeContext, createIncomeResolver, resolveIncomes, incomeWindow, lateCount, type ArrivalUndo, undoableArrivals, type ArrivalInput, arrivalTransaction, bankAnswerDate, isOnReadingDay } from "./logic/arrived";
export { type SegmentState, type MonthSegment, type MonthSummary, monthSummary, type RowSection, type IncomeRow, incomeRows, type HistoryChip, incomeHistory } from "./logic/month";
export { type IncomeYearRow, type IncomeYear, incomeYear, type IncomeMonthAhead, type IncomeMonthItem, incomeMonthItems, incomeMonthsAhead } from "./logic/year";
export { suggestIncomeCategory, kindForCategory } from "./logic/categories";
export { type SalarySuggestion, salarySignature, salarySuggestion } from "./logic/suggestSalary";
