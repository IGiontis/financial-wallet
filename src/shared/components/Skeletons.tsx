import Skeleton from "react-loading-skeleton";
import summary from "../css/PageSummary.module.css";

// Loading placeholders shaped like the thing that is coming.
//
// A centred spinner says "wait" and nothing else: the page jumps into a new
// layout the moment it resolves, and on a slow connection there is no clue
// whether two rows or forty are on the way. These stand in at roughly the right
// size, so the page settles instead of appearing.
//
// Colours come from `.react-loading-skeleton` in index.css, which is wired to
// the design tokens — nothing here passes a colour, and dark mode needs no
// special case.

/** A card outline matching the app's own: same radius, border and surface. */
export function SkeletonCard({ className = "", children, style }: { className?: string; children?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div
      className={`p-3 p-lg-4 ${className}`}
      style={{ border: "1px solid var(--color-border-tertiary)", borderRadius: "var(--radius-card)", background: "var(--color-surface)", ...style }}
    >
      {children}
    </div>
  );
}

/** Heading plus a line of secondary text — the top of most cards. */
export function SkeletonHeading({ width = "40%", sub = true }: { width?: string | number; sub?: boolean }) {
  return (
    <div className="mb-3">
      <Skeleton height={18} width={width} />
      {sub && <Skeleton height={11} width="65%" style={{ marginTop: 4 }} />}
    </div>
  );
}

/**
 * A list of rows: icon, two lines of text, a figure on the right.
 *
 * The shape almost every list in this app takes — bills, transactions,
 * contributions, goals.
 */
export function SkeletonRows({ count = 4, icon = true }: { count?: number; icon?: boolean }) {
  return (
    <div className="d-flex flex-column gap-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="d-flex align-items-center gap-2">
          {icon && <Skeleton circle height={34} width={34} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <Skeleton height={13} width={`${55 + ((i * 13) % 30)}%`} />
            <Skeleton height={10} width="35%" style={{ marginTop: 3 }} />
          </div>
          <Skeleton height={14} width={64} />
        </div>
      ))}
    </div>
  );
}

/** The header's tabs before the page is known: their track, as `PageTabs` draws it. */
export function SkeletonTabs() {
  return <Skeleton height={40} width={300} style={{ maxWidth: "100%", borderRadius: "var(--radius-pill)" }} />;
}

/** A card whose body is a chart: heading, then one tall block. */
export function SkeletonChartCard({ height = 220, className = "" }: { height?: number; className?: string }) {
  return (
    <SkeletonCard className={className}>
      <SkeletonHeading />
      <Skeleton height={height} style={{ borderRadius: "var(--radius-tile)" }} />
    </SkeletonCard>
  );
}

/**
 * A table: the header rule, then rows of cells.
 *
 * `alignEnd` names the columns whose real content sits flush right. A figure
 * column that fills from the left is a different table to the eye, and the
 * whole grid appears to shift sideways once the numbers arrive.
 */
export function SkeletonTable({ columns = 4, rows = 6, alignEnd = [] }: { columns?: number; rows?: number; alignEnd?: number[] }) {
  const cell = (index: number, height: number, width: string) => (
    <div key={index} style={{ flex: 1, minWidth: 0, textAlign: alignEnd.includes(index) ? "end" : undefined }}>
      <Skeleton height={height} width={width} />
    </div>
  );

  return (
    <div className="p-3">
      <div className="d-flex gap-3 pb-2 mb-3" style={{ borderBottom: "1px solid var(--color-border-tertiary)" }}>
        {Array.from({ length: columns }, (_, c) => cell(c, 9, "50%"))}
      </div>
      <div className="d-flex flex-column gap-3">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="d-flex align-items-center gap-3">
            {Array.from({ length: columns }, (_, c) => cell(c, 13, `${50 + ((r * 7 + c * 17) % 40)}%`))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Cards in a responsive grid — the goals and investments boards. */
export function SkeletonCardGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="row g-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="col-12 col-md-6 col-xl-4">
          <SkeletonCard>
            <div className="d-flex align-items-center gap-2 mb-3">
              <Skeleton circle height={36} width={36} />
              <div style={{ flex: 1 }}>
                <Skeleton height={14} width="70%" />
                <Skeleton height={10} width="45%" style={{ marginTop: 4 }} />
              </div>
            </div>
            <Skeleton height={8} style={{ borderRadius: "var(--radius-pill)" }} />
            <div className="d-flex justify-content-between mt-3">
              <Skeleton height={12} width={70} />
              <Skeleton height={12} width={70} />
            </div>
          </SkeletonCard>
        </div>
      ))}
    </div>
  );
}

export { Skeleton };

/** «Σύνοψη» of «Πάγια» and «Έσοδα» (`PageSummary`) while it loads: the month, two figures, the year. */
export function SkeletonSummary() {
  return (
    <div className={summary.summary}>
      <SkeletonCard>
        <SkeletonHeading width="50%" />
        <Skeleton height={10} style={{ borderRadius: "var(--radius-pill)" }} />
      </SkeletonCard>
      <div className={summary.tiles}>
        <SkeletonCard>
          <SkeletonHeading width="70%" sub={false} />
        </SkeletonCard>
        <SkeletonCard>
          <SkeletonHeading width="70%" sub={false} />
        </SkeletonCard>
      </div>
      <SkeletonChartCard height={150} />
    </div>
  );
}
