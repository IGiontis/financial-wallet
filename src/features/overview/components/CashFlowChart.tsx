import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "react-i18next";
import { COLUMN, CURSOR_FILL, GUIDE_LINES, PERIOD_AXIS, moneyAxis, signedWith } from "../../../shared/charts/chartTheme";
import { TooltipRow, TooltipShell, TooltipTotal } from "../../../shared/charts/TooltipShell";
import { useDrawnChart } from "../../../shared/motion/onArrival";
import { leftOf, type ChartDataPoint } from "../overviewUtils";
import { SERIES, cssVar } from "./cashFlowSeries";

/** What each bar is, in the order it is drawn, and the money out of goals, which has no bar of its own. */
const ROWS = [...SERIES, { key: "fromGoals", token: "--color-goal", labelKey: "overview.fromGoals" }] as const;

function CashFlowTooltip({ active, payload, formatCurrency }: { active?: boolean; payload?: { payload?: ChartDataPoint }[]; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <TooltipShell title={point.label}>
      {ROWS.filter((r) => r.key === "income" || r.key === "expenses" || point[r.key] > 0).map((r) => (
        <TooltipRow key={r.key} color={cssVar(r.token)} label={t(r.labelKey)} value={formatCurrency(point[r.key])} />
      ))}
      <TooltipTotal label={t("overview.moneyLeft")} value={signedWith(formatCurrency)(leftOf(point))} />
    </TooltipShell>
  );
}

interface CashFlowChartProps {
  data: ChartDataPoint[];
  formatCurrency: (n: number) => string;
  /**
   * The FIXED part of a month as two dashed lines: what Incomes brings in and what Bills asks. Only for bars that are
   * months: a week's bars would sit far below a month's bills.
   */
  fixed?: { income: number; bills: number };
}

export default function CashFlowChart({ data, formatCurrency, fixed }: CashFlowChartProps) {
  const [box, arriving] = useDrawnChart();
  return (
    <ResponsiveContainer ref={box} width="100%" height={280} debounce={200}>
      <BarChart data={data} margin={{ top: 5, right: 8, left: 0, bottom: 0 }} barGap={1} barCategoryGap="14%">
        <CartesianGrid {...GUIDE_LINES} />
        <XAxis dataKey="label" {...PERIOD_AXIS} />
        <YAxis {...moneyAxis(formatCurrency)} />
        <Tooltip content={<CashFlowTooltip formatCurrency={formatCurrency} />} cursor={CURSOR_FILL} />
        {SERIES.map((s) => (
          <Bar key={s.key} dataKey={s.key} fill={cssVar(s.token)} {...COLUMN} maxBarSize={28} {...arriving} />
        ))}
        {/* After the bars, so they read on top: what each bar is measured against. */}
        {fixed && fixed.income > 0 && <ReferenceLine y={fixed.income} stroke="var(--color-income)" strokeDasharray="5 4" strokeWidth={1.5} ifOverflow="extendDomain" />}
        {fixed && fixed.bills > 0 && <ReferenceLine y={fixed.bills} stroke="var(--color-expense)" strokeDasharray="5 4" strokeWidth={1.5} ifOverflow="extendDomain" />}
      </BarChart>
    </ResponsiveContainer>
  );
}
