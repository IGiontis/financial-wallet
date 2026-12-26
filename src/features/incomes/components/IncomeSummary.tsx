import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { PageSummary, type SummaryLine } from "../../../shared/components/PageSummary";
import { incomeMonthItems, isSettled, needsYou, type Income, type IncomeMonthAhead, type IncomeStatus, type MonthSummary } from "../incomesUtils";
import type { IncomeFormats } from "../incomeText";
import { IncomeMonthSheet } from "./IncomeMonthSheet";
import { round2 } from "../../../shared/utils/rounding";

/**
 * «Έσοδα» → «Σύνοψη» (R57), the same three answers as «Πάγια»: what is still to come this month, next
 * month, a usual month, the year ahead. The line under the bar is what is late or waits for an answer —
 * from any month — or else the next income of this month.
 */
export function IncomeSummary({
  summary,
  statuses,
  incomes,
  transactions,
  ahead,
  formatCurrency,
  f,
  now,
  onOpenMonth,
  onOpenIncome,
}: {
  summary: MonthSummary;
  statuses: IncomeStatus[];
  incomes: Income[];
  transactions: Transaction[];
  ahead: IncomeMonthAhead[];
  formatCurrency: (n: number) => string;
  f: IncomeFormats;
  now: Date;
  /** «Εισπράξεις»: this month's incomes, one by one. */
  onOpenMonth: () => void;
  onOpenIncome: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<number | null>(null);
  const about = (on: boolean) => (on ? "≈ " : "");
  const name = (id: string) => incomes.find((i) => i.id === id)?.name ?? "—";

  // What has not come: late, waiting for the bank question, or still on its way.
  const left = round2(summary.missing + summary.asking);
  const allIn = left <= 0;
  const waiting = statuses.filter(needsYou).sort((a, b) => a.date.getTime() - b.date.getTime());
  const next = summary.items.find((item) => !isSettled(item));
  const yearTotal = round2(ahead.reduce((sum, month) => sum + month.total, 0));
  const yearApprox = ahead.some((month) => month.approximate);

  const oneLine = (item: IncomeStatus, text: string, late: boolean): SummaryLine => ({
    text,
    amount: `${about(item.approximate)}${formatCurrency(item.expected)}`,
    late,
    onOpen: () => onOpenIncome(item.incomeId),
  });
  const line: SummaryLine | undefined =
    waiting.length > 1
      ? {
          text: t("incomes.summary.lateMany", { count: waiting.length }),
          amount: `${about(waiting.some((item) => item.approximate))}${formatCurrency(round2(waiting.reduce((sum, item) => sum + item.expected, 0)))}`,
          late: true,
          onOpen: onOpenMonth,
        }
      : waiting.length === 1
        ? oneLine(waiting[0], t(waiting[0].state === "ask" ? "incomes.summary.ask" : "incomes.summary.lateOne", { name: name(waiting[0].incomeId) }), waiting[0].state === "late")
        : next
          ? oneLine(next, next.undated ? t("incomes.summary.nextUndated", { name: name(next.incomeId) }) : t("incomes.summary.next", { name: name(next.incomeId), date: f.dayMonthShort.format(next.expectedDate) }), false)
          : undefined;

  const openMonth = open !== null ? ahead[open] : undefined;

  return (
    <>
      <PageSummary
        month={{
          title: summary.count === 0 ? t("incomes.summary.none") : allIn ? t("incomes.summary.allIn") : t("incomes.summary.left"),
          name: f.monthName(now),
          amount: allIn ? formatCurrency(summary.arrived) : `${about(summary.approximate)}${formatCurrency(left)}`,
          of: allIn ? undefined : t("incomes.month.ofTotal", { total: `${about(summary.approximate)}${formatCurrency(summary.total)}` }),
          tone: allIn ? "income" : "goal",
          donePct: summary.total > 0 ? (summary.arrived / summary.total) * 100 : 0,
          barLabel: t("incomes.month.barLabel", { arrived: formatCurrency(summary.arrived), total: formatCurrency(summary.total) }),
          onOpen: onOpenMonth,
          openLabel: t("incomes.pageRecord"),
          line,
        }}
        tiles={[
          { label: f.monthName(ahead[1].start), value: `${about(ahead[1].approximate)}${formatCurrency(ahead[1].total)}`, onOpen: () => setOpen(1) },
          { label: t("incomes.summary.average"), value: `${about(yearApprox)}${formatCurrency(yearTotal / ahead.length)}` },
        ]}
        ahead={{
          title: t("incomes.ahead.title"),
          total: `${about(yearApprox)}${formatCurrency(yearTotal)}`,
          months: ahead.map((month) => ({ start: month.start, total: month.total, title: `${f.monthName(month.start)} — ${about(month.approximate)}${formatCurrency(month.total)}` })),
          formatCurrency,
          onOpen: setOpen,
          // Money in: the biggest month green, the smallest red (R74).
          marks: { high: { tone: "income", word: t("incomes.summary.highest") }, low: { tone: "expense", word: t("incomes.summary.lowest") } },
        }}
      />

      {openMonth && (
        <IncomeMonthSheet month={openMonth.start} items={incomeMonthItems(incomes, transactions, openMonth.start)} formatCurrency={formatCurrency} f={f} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

export default IncomeSummary;
