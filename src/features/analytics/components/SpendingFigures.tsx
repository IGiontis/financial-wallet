import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { dateFormat, formatDay } from "../../../shared/utils/dates";
import { categorySplit, compareWithPrevious, computeStats, spanInDays } from "../../transactions/transactionInsights";
import type { SpendingDays } from "../analyticsUtils";
import { ChartCard } from "./ChartCard";
import { signedPercent, weekdayNames } from "../../../shared/charts/chartTheme";
import { FigureRows } from "./FigureRows";

type Format = (n: number) => string;

/** «At a glance»: a day on average, the dearest day, and the weekday and the category that took the most. */
export function SpendingAtAGlance({ transactions, from, now, days, nameFor, formatCurrency }: { transactions: Transaction[]; from: Date | null; now: Date; days: SpendingDays; nameFor: (categoryId: string) => string; formatCurrency: Format }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const perDay = useMemo(() => computeStats(transactions, "expense", spanInDays(from, now, transactions)).perDay, [transactions, from, now]);
  const top = useMemo(() => categorySplit(transactions, "expense")[0], [transactions]);
  const { dearest, busiest } = days;

  return (
    <ChartCard auto zoomable={false} title={t("analytics.glance.title")} empty={dearest ? undefined : t("analytics.noData")}>
      {dearest && busiest && top && (
        <FigureRows
          rows={[
            { key: "perDay", label: t("transactions.perDay"), value: formatCurrency(perDay), note: t("transactions.onAverage") },
            { key: "dearest", label: t("analytics.glance.dearestDay"), value: formatDay(dearest.date, lang), note: formatCurrency(dearest.amount) },
            { key: "weekday", label: t("analytics.glance.weekday"), value: weekdayNames(lang, "long")[busiest.weekday], note: formatCurrency(busiest.amount) },
            { key: "category", label: t("analytics.glance.category"), value: nameFor(top.categoryId), note: `${formatCurrency(top.amount)} · ${Math.round(top.percentage)}%` },
          ]}
        />
      )}
    </ChartCard>
  );
}

/** The payments themselves: the largest, the usual one, and the total against the stretch before. */
export function SpendingPayments({ transactions, allTransactions, from, now, formatCurrency }: { transactions: Transaction[]; allTransactions: Transaction[]; from: Date | null; now: Date; formatCurrency: Format }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const stats = useMemo(() => computeStats(transactions, "expense", 1), [transactions]);
  const before = useMemo(() => (from ? compareWithPrevious(allTransactions, "expense", from, now, stats.total) : undefined), [allTransactions, from, now, stats.total]);

  return (
    <ChartCard auto zoomable={false} title={t("analytics.payments.title")} empty={stats.largest ? undefined : t("analytics.noData")}>
      {stats.largest && (
        <FigureRows
          rows={[
            {
              key: "largest",
              label: t("transactions.largest"),
              value: formatCurrency(stats.largest.amount),
              note: [stats.largest.description, dateFormat("dayShort", lang).format(stats.largest.date)].filter(Boolean).join(" · "),
            },
            { key: "typical", label: t("transactions.typical"), value: formatCurrency(stats.median), note: t("transactions.medianPayment") },
            before?.percentage === undefined
              ? { key: "before", label: t("transactions.vsPrevious"), value: "—", note: t("transactions.noPriorData") }
              : {
                  key: "before",
                  label: t("transactions.vsPrevious"),
                  value: signedPercent(before.percentage),
                  note: t(before.difference >= 0 ? "transactions.moreThanBefore" : "transactions.lessThanBefore", { amount: formatCurrency(Math.abs(before.difference)) }),
                  // Spending more is the bad way.
                  tone: before.difference === 0 ? undefined : before.difference > 0 ? "bad" : "good",
                },
          ]}
        />
      )}
    </ChartCard>
  );
}
