import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDrawnChart } from "../../../shared/motion/onArrival";
import { useTranslation } from "react-i18next";
import { COLUMN, CURSOR_FILL, GUIDE_LINES, PERIOD_AXIS, moneyAxis, signedWith } from "../../../shared/charts/chartTheme";
import { TooltipRow, TooltipShell } from "../../../shared/charts/TooltipShell";

export interface IncomeMonth {
  label: string;
  income: number;
  /** The month still under way: drawn faint, and not set against the average. */
  running?: boolean;
}

function IncomeTooltip({ active, payload, average, formatCurrency }: { active?: boolean; payload?: { payload?: IncomeMonth }[]; average?: number; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  const gap = average === undefined || row.running ? undefined : row.income - average;

  return (
    <TooltipShell title={row.label}>
      <TooltipRow color="var(--color-income)" label={t("analytics.income.thatMonth")} value={formatCurrency(row.income)} />
      <TooltipRow
        color="var(--color-text-secondary)"
        label={t("analytics.income.vsAverage")}
        value={gap === undefined ? (row.running ? t("analytics.ledger.running") : "—") : signedWith(formatCurrency)(gap)}
      />
    </TooltipShell>
  );
}

/** What arrived each month against the average of the window's finished months; the month under way is drawn faint, not counted. */
export default function IncomeMonthsChart({ data, average, fixed, formatCurrency }: { data: IncomeMonth[]; average?: number; /** The month's stable income, from the Incomes page: a dashed green line. */ fixed?: number; formatCurrency: (n: number) => string }) {
  const [box, arriving] = useDrawnChart();
  return (
    <ResponsiveContainer ref={box} width="100%" height="100%" debounce={200}>
      <BarChart data={data} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid {...GUIDE_LINES} />
        <XAxis dataKey="label" {...PERIOD_AXIS} minTickGap={12} />
        <YAxis {...moneyAxis(formatCurrency)} />
        <Tooltip content={<IncomeTooltip average={average} formatCurrency={formatCurrency} />} cursor={CURSOR_FILL} />
        <Bar dataKey="income" fill="var(--color-income)" {...COLUMN} {...arriving}>
          {data.map((row) => (
            <Cell key={row.label} fillOpacity={row.running ? 0.4 : 1} />
          ))}
        </Bar>
        {/* Drawn after the bars so it reads on top of them — it is the thing
            each bar is being compared against, not another series. */}
        {average !== undefined && <ReferenceLine y={average} stroke="var(--color-text-primary)" strokeDasharray="4 3" strokeWidth={1.5} />}
        {fixed !== undefined && fixed > 0 && <ReferenceLine y={fixed} stroke="var(--color-income)" strokeDasharray="1 3" strokeWidth={2} ifOverflow="extendDomain" />}
      </BarChart>
    </ResponsiveContainer>
  );
}
