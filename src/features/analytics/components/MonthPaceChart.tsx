import { useId } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDrawnChart } from "../../../shared/motion/onArrival";
import { useTranslation } from "react-i18next";
import type { PacePoint } from "../analyticsUtils";
import { CURSOR_LINE, GUIDE_LINES, PERIOD_AXIS, moneyAxis, signedWith } from "../../../shared/charts/chartTheme";
import { FadeFill } from "../../../shared/charts/FadeFill";
import { TooltipRow, TooltipShell, TooltipTotal } from "../../../shared/charts/TooltipShell";

function PaceTooltip({ active, payload, label, formatCurrency }: { active?: boolean; payload?: { payload?: PacePoint }[]; label?: number; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  const gap = point.current !== null && point.previous !== null ? point.current - point.previous : undefined;

  return (
    <TooltipShell title={t("analytics.pace.day", { day: label ?? point.day })}>
      <TooltipRow color="var(--color-expense)" label={t("analytics.pace.thisMonth")} value={point.current === null ? "—" : formatCurrency(point.current)} />
      <TooltipRow color="var(--color-text-secondary)" label={t("analytics.pace.lastMonth")} value={point.previous === null ? "—" : formatCurrency(point.previous)} />
      {gap !== undefined && <TooltipTotal label={t("analytics.pace.difference")} value={signedWith(formatCurrency)(gap)} />}
    </TooltipShell>
  );
}

/** Both months as running totals on one day-of-month axis. This month's line stops at today: carried flat it would read as a spending freeze. */
export default function MonthPaceChart({ data, formatCurrency }: { data: PacePoint[]; formatCurrency: (n: number) => string }) {
  const [box, arriving] = useDrawnChart();
  // `useId` gives «:r1:», which an SVG url() reference does not survive.
  const under = `pace-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const today = data.findLastIndex((point) => point.current !== null);
  const dot = ({ cx, cy, index }: { cx?: number; cy?: number; index?: number }) =>
    index === today && cx !== undefined && cy !== undefined ? <circle key={index} cx={cx} cy={cy} r={4.5} fill="var(--color-expense)" stroke="var(--color-surface)" strokeWidth={2} /> : <g key={index} />;
  return (
    <ResponsiveContainer ref={box} width="100%" height="100%" debounce={200}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <FadeFill id={under} color="var(--color-expense)" />
        </defs>
        <CartesianGrid {...GUIDE_LINES} />
        <XAxis dataKey="day" {...PERIOD_AXIS} minTickGap={18} />
        <YAxis {...moneyAxis(formatCurrency)} />
        <Tooltip content={<PaceTooltip formatCurrency={formatCurrency} />} cursor={CURSOR_LINE} />
        <Line type="monotone" dataKey="previous" stroke="var(--color-text-secondary)" strokeWidth={1.75} strokeDasharray="4 3" dot={false} connectNulls={false} {...arriving} />
        <Area type="monotone" dataKey="current" stroke="var(--color-expense)" strokeWidth={2.5} fill={`url(#${under})`} fillOpacity={1} dot={dot} activeDot={{ r: 4 }} connectNulls={false} {...arriving} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
