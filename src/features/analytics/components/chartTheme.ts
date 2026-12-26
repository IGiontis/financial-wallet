import { dateFormat } from "../../../shared/utils/dates";
// Shared chart styling. Deliberately free of recharts imports so the card
// shells and legends can render while the chart bundle is still loading.

/** Existing semantic tokens, not a new palette. The order is fixed, so a category keeps its colour in every chart. */
export const SERIES_COLORS = [
  "var(--bs-primary)",
  "var(--color-expense)",
  "var(--color-income)",
  "var(--color-invest)",
  "var(--color-goal)",
  "var(--color-text-secondary)",
] as const;

export const seriesColor = (index: number) => SERIES_COLORS[index % SERIES_COLORS.length];

/** Dash pattern for a series: past six lines the colours repeat, and the dash keeps them apart (in greyscale too). */
export const seriesDash = (index: number): string | undefined => {
  const cycle = Math.floor(index / SERIES_COLORS.length);
  return cycle === 0 ? undefined : cycle === 1 ? "5 3" : "1 3";
};

export const AXIS_TICK = { fontSize: 11, fill: "var(--color-text-secondary)" } as const;
export const GRID_STROKE = "var(--color-border-tertiary)";
/** The dashed lines across a chart at each amount of its axis, spread onto recharts' <CartesianGrid>: every chart has them. */
export const GUIDE_LINES = { strokeDasharray: "3 3", stroke: GRID_STROKE, vertical: false } as const;
export const CURSOR_FILL = { fill: "color-mix(in srgb, var(--color-text-secondary) 10%, transparent)", radius: 4 } as const;

/** The weekdays' names, Monday first. Anchored on Monday 5 Jan 2026: deriving them from today would rotate the labels daily. */
export function weekdayNames(locale: string, length: "short" | "long" = "short"): string[] {
  const fmt = dateFormat(length === "long" ? "weekday" : "weekdayShort", locale);
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2026, 0, 5 + i)).replace(".", ""));
}

/** 1200 → "1.2k". Keeps a Y axis narrow enough to survive a phone. */
export function compactNumber(value: number): string {
  const abs = Math.abs(value);
  const millions = (n: number) => `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return millions(value);

  if (abs >= 1_000) {
    const digits = abs >= 10_000 ? 0 : 1;
    const thousands = Number((value / 1_000).toFixed(digits));
    // 999,999 rounds to "1000k" at whole thousands, which is a millions figure
    // wearing a thousands suffix.
    return Math.abs(thousands) >= 1000 ? millions(value) : `${thousands.toFixed(digits)}k`;
  }

  return String(Math.round(value));
}

/**
 * A compact money tick: «1,2k €» in Greek, «€1.2k» in English, true minus below zero. The symbol, its place and the
 * decimal mark are read off the app's formatter, so the axis can't disagree with the tooltip.
 */
export function moneyTickWith(format: (n: number) => string): (n: number) => string {
  const zero = format(0);
  const digits = zero.match(/0(?:[.,]0+)?/)?.[0];
  const comma = /1,5/.test(format(1.5));
  return (n: number) => {
    const figure = compactNumber(Math.abs(n));
    const local = comma ? figure.replace(".", ",") : figure;
    const text = digits ? zero.replace(digits, local) : local;
    return n < 0 ? `−${text}` : text;
  };
}

/** The money axis of every Statistics chart, spread onto recharts' <YAxis>: wide enough for «12,5k €», narrow enough for a phone. */
export const moneyAxis = (format: (n: number) => string) =>
  // Whole units only: on a tiny range the axis would pick 1.25, 2.5 … and the
  // ticks, rounded for display, would read «1 €, 3 €» — steps that lie.
  ({ tickFormatter: moneyTickWith(format), tick: AXIS_TICK, axisLine: false, tickLine: false, width: 50, tickCount: 4, allowDecimals: false, includeHidden: true }) as const;

/** Gridline values whose steps suit the scale: a chart's own round hundreds are useless in a month of €40. */
export function amountTicks(max: number, target = 5): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0];

  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  const step = steps.find((candidate) => max / candidate <= target) ?? steps[steps.length - 1];
  const top = Math.ceil(max / step) * step;

  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}


// Signs on the Statistics page (figures, tooltips, tables, legends): a CHANGE or a NET is signed both ways, nothing
// on zero; an AMOUNT carries no sign, unless below zero. The minus is always U+2212, never the hyphen `Intl` writes,
// and colour is only ever a second cue.

/** "+12,00 €" / "−12,00 €" — a change or a net, signed with a true minus. */
export const signedWith = (format: (n: number) => string) => (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${format(Math.abs(n))}`;

/** "12,00 €" / "−12,00 €" — an amount: unsigned, but a negative one with a true minus, not `Intl`'s hyphen. */
export const amountWith = (format: (n: number) => string) => (n: number) => `${n < 0 ? "−" : ""}${format(Math.abs(n))}`;

/** "+12%" / "−12%" — a change as a share, whole percent. */
export const signedPercent = (n: number) => {
  const whole = Math.round(n);
  return `${whole > 0 ? "+" : whole < 0 ? "−" : ""}${Math.abs(whole)}%`;
};
