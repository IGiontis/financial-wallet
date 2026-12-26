import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, ReferenceLine } from "recharts";
import { useDrawnChart } from "../../../shared/motion/onArrival";
import { useTranslation } from "react-i18next";
import { leftOf, type ChartDataPoint } from "../overviewUtils";
import { GUIDE_LINES } from "../../analytics/components/chartTheme";
import { SERIES, cssVar } from "./cashFlowSeries";

// ─── Rounded bar shape ────────────────────────────────────────────────────────

interface BarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
}

function RoundedBar({ x = 0, y = 0, width = 0, height = 0, fill }: BarShapeProps) {
  if (height <= 0 || width <= 0) return null;
  const r = Math.min(5, width / 2);
  return (
    <path
      d={`M${x + r},${y} h${width - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${height - r} h${-width} v${-(height - r)} a${r},${r} 0 0 1 ${r},${-r}z`}
      fill={fill}
    />
  );
}

// ─── Tooltip ──────────────────────────────────────────────────────────────────

interface TooltipEntry {
  dataKey: string;
  value: number;
  payload?: ChartDataPoint;
}

// At module level, not inside the chart's render: recharts clones the element and injects `active`/`payload`/`label`, so
// what the tooltip needs from the parent travels as a normal prop.
function CashFlowTooltip({
  active,
  payload,
  label,
  formatCurrency,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
  formatCurrency: (n: number) => string;
}) {
  const { t } = useTranslation();

  if (!active || !payload?.length) return null;

  const valueOf = (key: string) => payload.find((p) => p.dataKey === key)?.value ?? 0;
  const income = valueOf("income");
  const expenses = valueOf("expenses");
  const investments = valueOf("investments");
  const goals = valueOf("goals");
  // Not a bar of its own: read off the point the bars are drawn from.
  const fromGoals = payload[0]?.payload?.fromGoals ?? 0;
  const moneyLeft = leftOf({ income, expenses, investments, goals, fromGoals });

  const rows = [
    { labelKey: "overview.income", value: income, token: "--color-income", always: true },
    { labelKey: "overview.expenses", value: expenses, token: "--color-expense", always: true },
    { labelKey: "overview.invested", value: investments, token: "--color-invest", always: false },
    { labelKey: "overview.goals", value: goals, token: "--color-goal", always: false },
    { labelKey: "overview.fromGoals", value: fromGoals, token: "--color-goal", always: false },
  ];

  return (
    <div
      style={{
        background: "var(--color-tooltip-bg)",
        color: "var(--color-tooltip-text)",
        borderRadius: "var(--radius-tooltip)",
        padding: "var(--space-3) var(--space-4)",
        minWidth: 190,
        boxShadow: "var(--shadow-lg)",
      }}
    >
      <p className="text-uppercase fw-semibold mb-2" style={{ fontSize: "var(--fs-caption)", opacity: 0.6, letterSpacing: "0.08em" }}>
        {label}
      </p>

      {rows
        .filter((r) => r.always || r.value > 0)
        .map((r) => (
          <div key={r.labelKey} className="d-flex justify-content-between align-items-center mb-1" style={{ gap: 16 }}>
            <span className="d-flex align-items-center" style={{ fontSize: "var(--fs-text)", opacity: 0.75, gap: 7 }}>
              <span style={{ width: 8, height: 8, borderRadius: "var(--radius-mark)", background: cssVar(r.token), display: "inline-block" }} />
              {t(r.labelKey)}
            </span>
            <span className="fw-semibold" style={{ fontSize: "var(--fs-text)", color: cssVar(r.token) }}>
              {formatCurrency(r.value)}
            </span>
          </div>
        ))}

      <div className="d-flex justify-content-between pt-2 mt-1" style={{ borderTop: "1px solid color-mix(in srgb, var(--color-tooltip-text) 15%, transparent)", gap: 16 }}>
        <span style={{ fontSize: "var(--fs-text)", opacity: 0.75 }}>{t("overview.moneyLeft")}</span>
        <span className="fw-bold" style={{ fontSize: "var(--fs-text)", color: moneyLeft >= 0 ? "var(--color-income)" : "var(--color-expense)" }}>
          {moneyLeft >= 0 ? "+" : ""}
          {formatCurrency(moneyLeft)}
        </span>
      </div>
    </div>
  );
}

// ─── Chart ────────────────────────────────────────────────────────────────────

interface CashFlowChartProps {
  data: ChartDataPoint[];
  formatCurrency: (n: number) => string;
  /** Compact axis formatting for small screens. */
  compact?: boolean;
  /**
   * The FIXED part of a month as two dashed lines: what Incomes brings in and what Bills asks. Only for bars that are
   * months: a week's bars would sit far below a month's bills.
   */
  fixed?: { income: number; bills: number };
}

export default function CashFlowChart({ data, formatCurrency, compact = false, fixed }: CashFlowChartProps) {
  const [box, arriving] = useDrawnChart();
  return (
    <ResponsiveContainer ref={box} width="100%" height={280} debounce={200}>
      <BarChart data={data} margin={{ top: 5, right: 8, left: 0, bottom: 0 }} barGap={3} barCategoryGap="30%">
        <CartesianGrid {...GUIDE_LINES} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--color-text-secondary)" }} axisLine={false} tickLine={false} dy={6} interval="preserveStartEnd" />
        <YAxis
          tickFormatter={(v: number) => (compact ? compactNumber(v) : formatCurrency(v))}
          tick={{ fontSize: 11, fill: "var(--color-text-secondary)" }}
          axisLine={false}
          tickLine={false}
          includeHidden
          width={compact ? 40 : 64}
        />
        <Tooltip content={<CashFlowTooltip formatCurrency={formatCurrency} />} cursor={{ fill: "var(--color-text-primary)", fillOpacity: 0.08, radius: 4 }} />
        {SERIES.map((s) => (
          <Bar key={s.key} dataKey={s.key} maxBarSize={28} shape={<RoundedBar />} {...arriving}>
            {data.map((_, i) => (
              <Cell key={i} fill={cssVar(s.token)} fillOpacity={0.9} />
            ))}
          </Bar>
        ))}
        {/* After the bars, so they read on top: what each bar is measured against. */}
        {fixed && fixed.income > 0 && <ReferenceLine y={fixed.income} stroke="var(--color-income)" strokeDasharray="5 4" strokeWidth={1.5} ifOverflow="extendDomain" />}
        {fixed && fixed.bills > 0 && <ReferenceLine y={fixed.bills} stroke="var(--color-expense)" strokeDasharray="5 4" strokeWidth={1.5} ifOverflow="extendDomain" />}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** 1200 → "1.2k" — keeps the Y axis narrow on phones. */
function compactNumber(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return String(v);
}

