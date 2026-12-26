import { useTranslation } from "react-i18next";
import type { BillWithStatus } from "../../shared/types/IndexTypes";
import { PageSummary, type SummaryLine } from "../../shared/components/PageSummary";
import { formatDayShort, formatMonthName } from "../../shared/utils/dates";
import { periodTotals, type MonthAhead, type MonthForecast } from "./billsUtils";
import { round2 } from "../../shared/utils/rounding";

/**
 * «Πάγια» → «Σύνοψη» (R57): what is left to pay this month, next month, a usual month, the year ahead.
 * The line under the bar is what is late — from any month, so a debt of last month is never out of
 * sight — or else the next bill of this month.
 */
export default function BillSummary({
  thisMonth,
  nextMonth,
  ahead,
  late,
  formatCurrency,
  onOpenMonth,
  onOpenLate,
  onOpenBill,
}: {
  thisMonth: MonthForecast;
  nextMonth: MonthForecast;
  ahead: MonthAhead[];
  late: { bills: BillWithStatus[]; total: number };
  formatCurrency: (n: number) => string;
  /** Opens a month's breakdown: 0 is this month. */
  onOpenMonth: (offset: number) => void;
  onOpenLate: () => void;
  onOpenBill: (bill: BillWithStatus) => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  const totals = periodTotals(thisMonth);
  const settled = totals.due <= 0;
  const next = thisMonth.items.find((item) => !item.isPaid);
  const yearTotal = round2(ahead.reduce((sum, month) => sum + month.total, 0));
  // A variable bill is an estimate in every month ahead of this one.
  const about = (on: boolean) => (on ? "≈ " : "");
  const approximate = nextMonth.variableCount > 0;

  const line: SummaryLine | undefined =
    late.bills.length > 0
      ? {
          text: late.bills.length === 1 ? t("bills.summary.lateOne", { name: late.bills[0].name }) : t("bills.summary.lateMany", { count: late.bills.length }),
          amount: formatCurrency(late.total),
          late: true,
          onOpen: onOpenLate,
        }
      : next
        ? { text: t("bills.summary.next", { name: next.bill.name, date: formatDayShort(next.date, language) }), amount: `${about(next.isVariable)}${formatCurrency(next.amount)}`, onOpen: () => onOpenBill(next.bill) }
        : undefined;

  return (
    <PageSummary
      month={{
        title: totals.totalCount === 0 ? t("bills.summary.none") : settled ? t("bills.summary.settled") : t("bills.summary.left"),
        name: formatMonthName(thisMonth.monthStart, language),
        amount: formatCurrency(settled ? totals.paid : totals.due),
        of: settled ? undefined : t("bills.ofTotal", { total: formatCurrency(totals.total) }),
        tone: settled ? "income" : "expense",
        donePct: totals.paidPct,
        barLabel: t("bills.summary.bar", { paid: formatCurrency(totals.paid), total: formatCurrency(totals.total) }),
        onOpen: () => onOpenMonth(0),
        openLabel: t("bills.seeBreakdown"),
        line,
      }}
      tiles={[
        { label: formatMonthName(nextMonth.monthStart, language), value: `${about(approximate)}${formatCurrency(nextMonth.total)}`, onOpen: () => onOpenMonth(1) },
        { label: t("bills.summary.average"), value: `${about(approximate)}${formatCurrency(yearTotal / ahead.length)}` },
      ]}
      ahead={{
        title: t("bills.yearAheadTitle"),
        total: formatCurrency(yearTotal),
        months: ahead.map((month) => ({ start: month.start, total: month.total, title: `${formatMonthName(month.start, language)} — ${formatCurrency(month.total)}` })),
        formatCurrency,
        onOpen: onOpenMonth,
        // Bills cost: the dearest month red, the cheapest green (R74).
        marks: { high: { tone: "expense", word: t("bills.summary.highest") }, low: { tone: "income", word: t("bills.summary.lowest") } },
      }}
    />
  );
}
