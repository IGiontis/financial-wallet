import { round2 } from "../utils/rounding";
/**
 * The shape of a run of numbers, at the size of a line of text — no axes, no labels: the figure beside it is
 * the number, this only says which way it has been going. Hand-drawn: a few points don't need the chart library.
 */
export function Sparkline({
  values,
  tone,
  className,
  label,
  slots = values.length,
  floor,
  area = true,
  dot = false,
}: {
  values: number[];
  tone: string;
  className?: string;
  /** What it shows, for a screen reader; absent, it is decoration beside a figure that says it. */
  label?: string;
  /** How many points the whole width holds — more than `values` draws a run that has not finished yet. */
  slots?: number;
  /** The bottom of the scale (e.g. 0 for a total that only grows); absent, the lowest value. */
  floor?: number;
  area?: boolean;
  /** A dot on the last value, where the line meets the figure beside it. */
  dot?: boolean;
}) {
  if (values.length < 2) return null;

  const width = 200;
  const height = 48;
  const low = Math.min(floor ?? Infinity, ...values);
  const high = Math.max(...values);
  // A flat run would divide by zero and draw a line at the top as though it were a high: flat sits in the middle.
  const span = high - low || 1;
  const x = (index: number) => round2((index / Math.max(1, slots - 1)) * width);
  // Room at top and bottom for the stroke, and for the dot when there is one.
  const pad = dot ? 3 : 2;
  const y = (value: number) => round2(height - ((value - low) / span) * (height - 2 * pad) - pad);
  const at = (value: number, index: number) => `${x(index)},${y(value)}`;

  const points = values.map(at).join(" ");
  const lastX = x(values.length - 1);
  const lastY = y(values[values.length - 1]);

  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {area && <polygon points={`${at(values[0], 0)} ${points} ${lastX},${height} 0,${height}`} fill={tone} opacity="0.16" />}
      <polyline points={points} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {/* A zero-length line with round caps stays a round dot however the box is stretched. */}
      {dot && <line x1={lastX} y1={lastY} x2={lastX} y2={lastY} stroke={tone} strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
