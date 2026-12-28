import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { stepTakes, type MonthPace, type WaterfallStep } from "../analyticsUtils";
import type { Payee } from "../../transactions/transactionInsights";
import { ChartDetails, DetailsTable, type DetailsColumn } from "./DetailsTable";
import { amountWith, signedWith, weekdayNames } from "../../../shared/charts/chartTheme";
import MonthShares from "./MonthShares";
import WeekdayChart from "./WeekdayChart";
import MonthPaceChart from "./MonthPaceChart";
import IncomeMonthsChart from "./IncomeMonthsChart";
import PayeeBars from "./PayeeBars";
import { round2 } from "../../../shared/utils/rounding";

// The sheet behind each card on the analytics page. Month tables list the newest month first, as the transactions
// do; the charts read left to right.

type Format = (n: number) => string;

const sum = <R,>(rows: R[], pick: (row: R) => number) => round2(rows.reduce((s, row) => s + pick(row), 0));
const newestFirst = <R,>(rows: R[]) => [...rows].reverse();

function usePercent() {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const f = new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 1 });
    return (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : `${f.format(n)}%`);
  }, [i18n.resolvedLanguage]);
}

// ── Where the month went ─────────────────────────────────────────────────────

export function WaterfallDetails({ steps, nameFor, iconFor, formatCurrency }: { steps: WaterfallStep[]; nameFor: (id: string) => string; iconFor: (id: string) => string; formatCurrency: Format }) {
  const { t } = useTranslation();
  const percent = usePercent();
  const income = steps.find((s) => s.kind === "income")?.amount ?? 0;
  const columns: DetailsColumn<WaterfallStep>[] = [
    { key: "name", label: t("analytics.details.step"), cell: (r) => nameFor(r.id) },
    {
      key: "amount",
      label: t("analytics.details.amount"),
      numeric: true,
      tone: (r) => (r.kind === "result" ? r.amount : undefined),
      cell: (r) => `${stepTakes(r) || r.amount < 0 ? "−" : "+"}${formatCurrency(Math.abs(r.amount))}`,
    },
    { key: "share", label: t("analytics.details.ofIncome"), numeric: true, cell: (r) => (income > 0 ? percent((Math.abs(r.amount) / income) * 100) : "—") },
    { key: "left", label: t("analytics.waterfall.left"), numeric: true, secondary: true, cell: (r) => (stepTakes(r) ? amountWith(formatCurrency)(r.balance) : "") },
  ];
  return (
    <ChartDetails
      note={t("analytics.waterfall.hint")}
      extra={<MonthShares steps={steps} nameFor={nameFor} iconFor={iconFor} formatCurrency={formatCurrency} />}
      tableTitle={t("analytics.details.table")}
      table={<DetailsTable rows={steps} rowKey={(r) => r.id} columns={columns} />}
    />
  );
}

// ── Day of the week ──────────────────────────────────────────────────────────

export function WeekdayDetails({ totals, locale, formatCurrency }: { totals: number[]; locale: string; formatCurrency: Format }) {
  const { t } = useTranslation();
  const percent = usePercent();
  const names = weekdayNames(locale);
  const all = sum(totals, (n) => n);
  const rows = totals.map((amount, i) => ({ day: names[i], amount }));
  const columns: DetailsColumn<(typeof rows)[number]>[] = [
    { key: "day", label: t("analytics.details.weekday"), cell: (r) => r.day },
    { key: "amount", label: t("analytics.flow.expenses"), numeric: true, cell: (r) => formatCurrency(r.amount), foot: formatCurrency(all) },
    { key: "share", label: t("analytics.weekday.share"), numeric: true, cell: (r) => (all > 0 ? percent((r.amount / all) * 100) : "—") },
  ];
  return (
    <ChartDetails
      note={t("analytics.weekday.hint")}
      chart={<WeekdayChart totals={totals} formatCurrency={formatCurrency} locale={locale} />}
      tableTitle={t("analytics.details.table")}
      table={<DetailsTable rows={rows} rowKey={(r) => r.day} columns={columns} footLabel={t("common.total")} />}
    />
  );
}

// ── The month's pace ─────────────────────────────────────────────────────────

export function PaceDetails({ pace, legend, formatCurrency }: { pace: MonthPace; legend: ReactNode; formatCurrency: Format }) {
  const { t } = useTranslation();
  const signed = signedWith(formatCurrency);
  // The days so far: after today this month has nothing to compare.
  const days = newestFirst(pace.points.filter((p) => p.current !== null));
  const columns: DetailsColumn<(typeof days)[number]>[] = [
    { key: "day", label: t("analytics.details.day"), cell: (r) => r.day },
    { key: "current", label: t("analytics.pace.thisMonth"), numeric: true, cell: (r) => formatCurrency(r.current ?? 0) },
    { key: "previous", label: t("analytics.pace.lastMonth"), numeric: true, cell: (r) => (r.previous === null ? "—" : formatCurrency(r.previous)) },
    {
      key: "gap",
      label: t("analytics.pace.difference"),
      numeric: true,
      tone: (r) => (r.previous === null ? undefined : -((r.current ?? 0) - r.previous)),
      cell: (r) => (r.previous === null ? "—" : signed(round2((r.current ?? 0) - r.previous))),
    },
  ];
  return (
    <ChartDetails
      note={t("analytics.pace.hint")}
      chart={<MonthPaceChart data={pace.points} formatCurrency={formatCurrency} />}
      legend={legend}
      extra={<p className="small text-body-secondary mb-0">{t("analytics.details.lastMonthTotal", { amount: formatCurrency(pace.previousTotal) })}</p>}
      tableTitle={t("analytics.details.table")}
      table={<DetailsTable rows={days} rowKey={(r) => String(r.day)} columns={columns} />}
    />
  );
}

// ── How steady the income is ─────────────────────────────────────────────────

export function IncomeMonthsDetails({
  data,
  average,
  note,
  legend,
  formatCurrency,
}: {
  data: { label: string; income: number; running?: boolean }[];
  /** Per finished month; undefined while the only month is the running one. */
  average?: number;
  note: string;
  legend: ReactNode;
  formatCurrency: Format;
}) {
  const { t } = useTranslation();
  const signed = signedWith(formatCurrency);
  // The month under way is not set against the average it is not part of.
  const gap = (r: (typeof data)[number]) => (average === undefined || r.running ? undefined : round2(r.income - average));
  const columns: DetailsColumn<(typeof data)[number]>[] = [
    { key: "month", label: t("analytics.details.month"), cell: (r) => (r.running ? `${r.label} · ${t("analytics.ledger.running")}` : r.label) },
    { key: "income", label: t("analytics.flow.income"), numeric: true, cell: (r) => formatCurrency(r.income), foot: average === undefined ? "—" : formatCurrency(average) },
    {
      key: "gap",
      label: t("analytics.income.vsAverage"),
      numeric: true,
      tone: gap,
      cell: (r) => {
        const g = gap(r);
        return g === undefined ? "—" : signed(g);
      },
    },
  ];
  return (
    <ChartDetails
      note={
        <>
          {note} {t("analytics.income.averageFinished")}
        </>
      }
      chart={<IncomeMonthsChart data={data} average={average} formatCurrency={formatCurrency} />}
      legend={legend}
      tableTitle={t("analytics.details.table")}
      table={<DetailsTable rows={newestFirst(data)} rowKey={(r) => r.label} columns={columns} footLabel={t("analytics.income.average")} />}
    />
  );
}

// ── Where the income comes from ──────────────────────────────────────────────

export function IncomeSourcesDetails({ rows, total, noteFor, formatCurrency }: { rows: Payee[]; total: number; noteFor: (row: Payee) => string; formatCurrency: Format }) {
  const { t } = useTranslation();
  const percent = usePercent();
  const columns: DetailsColumn<Payee>[] = [
    { key: "name", label: t("analytics.details.source"), cell: (r) => r.name },
    { key: "count", label: t("analytics.details.count"), numeric: true, cell: (r) => r.count, foot: rows.reduce((s, r) => s + r.count, 0) },
    { key: "amount", label: t("analytics.details.amount"), numeric: true, cell: (r) => formatCurrency(r.amount), foot: formatCurrency(sum(rows, (r) => r.amount)) },
    { key: "share", label: t("analytics.details.share"), numeric: true, cell: (r) => (total > 0 ? percent((r.amount / total) * 100) : "—") },
  ];
  return (
    <ChartDetails
      note={t("analytics.income.sourcesHint")}
      extra={<PayeeBars rows={rows} tone="income" noteFor={noteFor} formatCurrency={formatCurrency} />}
      tableTitle={t("analytics.details.table")}
      table={<DetailsTable rows={rows} rowKey={(r) => r.name} columns={columns} footLabel={t("common.total")} />}
    />
  );
}
