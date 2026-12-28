/** The soft colour under a chart's main line, gone by the foot: in the chart's `<defs>`, then `fill={`url(#${id})`}`. */
export function FadeFill({ id, color }: { id: string; color: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={0.28} />
      <stop offset="100%" stopColor={color} stopOpacity={0.02} />
    </linearGradient>
  );
}
