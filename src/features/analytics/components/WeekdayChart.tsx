import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDrawnChart } from "../../../shared/motion/onArrival";
import { useTranslation } from "react-i18next";
import { AXIS_TICK, CURSOR_FILL, GUIDE_LINES, moneyAxis, weekdayNames } from "./chartTheme";
import { TooltipRow, TooltipShell } from "./TooltipShell";

interface Point {
  day: string;
  amount: number;
  share: number;
  peak: boolean;
}

function WeekdayTooltip({ active, payload, formatCurrency }: { active?: boolean; payload?: { payload?: Point }[]; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  return (
    <TooltipShell title={point.day}>
      <TooltipRow color="var(--color-expense)" label={t("analytics.flow.expenses")} value={formatCurrency(point.amount)} />
      <TooltipRow label={t("analytics.weekday.share")} value={`${Math.round(point.share)}%`} />
    </TooltipShell>
  );
}

/** Spending per weekday. No Y axis: the euros are in the tooltip, and the seven bars need the width in half a card. */
export default function WeekdayChart({ totals, formatCurrency, locale }: { totals: number[]; formatCurrency: (n: number) => string; locale: string }) {
  const [box, arriving] = useDrawnChart();
  const data = useMemo<Point[]>(() => {
    const names = weekdayNames(locale);
    const sum = totals.reduce((s, v) => s + v, 0);
    const max = Math.max(...totals, 0);
    return totals.map((amount, i) => ({
      day: names[i],
      amount,
      share: sum > 0 ? (amount / sum) * 100 : 0,
      peak: amount > 0 && amount === max,
    }));
  }, [totals, locale]);

  return (
    <ResponsiveContainer ref={box} width="100%" height="100%" debounce={200}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid {...GUIDE_LINES} />
        <XAxis dataKey="day" tick={AXIS_TICK} axisLine={false} tickLine={false} dy={4} interval={0} />
        <YAxis {...moneyAxis(formatCurrency)} />
        <Tooltip content={<WeekdayTooltip formatCurrency={formatCurrency} />} cursor={CURSOR_FILL} />
        <Bar dataKey="amount" radius={[3, 3, 0, 0]} {...arriving}>
          {data.map((point) => (
            // The heaviest day carries full strength so it reads at a glance;
            // the rest stay muted rather than competing with it.
            <Cell key={point.day} fill="var(--color-expense)" fillOpacity={point.peak ? 0.9 : 0.35} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
