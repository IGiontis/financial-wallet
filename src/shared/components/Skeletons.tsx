import Skeleton from "react-loading-skeleton";

// Loading placeholders at roughly the size of what is coming, so the page settles instead of jumping. Colours come from
// `.react-loading-skeleton` in index.css; nothing here passes one.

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

/** A card's or a section's title line, `.stat-head`: its own words where they are known, `value`: a figure at its far end. */
export function SkeletonTitle({ title, value = false, className = "" }: { title?: React.ReactNode; value?: boolean; className?: string }) {
  return (
    <div className={`stat-head d-flex justify-content-between align-items-baseline gap-2 ${className}`}>
      <span>{title ?? <Skeleton width={130} />}</span>
      {value && <Skeleton width={76} />}
    </div>
  );
}

/** A field, a filter or a switch whose code has not come: for the route loader, as a page draws its real ones. */
export function SkeletonControl({ height = 38, width, className }: { height?: number; width?: number | string; className?: string }) {
  return <Skeleton inline height={height} width={width} className={className} style={{ display: "block", borderRadius: "var(--radius-button)", maxWidth: "100%" }} />;
}

/** An empty progress line. Not a `Skeleton`: that takes a whole line of text's height however thin it is. */
export const SkeletonTrack = ({ height = 6 }: { height?: number }) => <div style={{ height, borderRadius: "var(--radius-pill)", background: "var(--color-background-secondary)" }} />;

/**
 * A list of rows: icon, two lines of text, a figure on the right — the shape almost every list in this app takes. Without
 * `sub`, a list of figures: one line each, a hairline between. `track`: shares of a total, each line over its bar.
 */
export function SkeletonRows({ count = 4, icon = true, sub = true, track = false }: { count?: number; icon?: boolean; sub?: boolean; track?: boolean }) {
  if (track)
    return (
      <div className="d-flex flex-column gap-2">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} style={{ fontSize: "var(--fs-text)" }}>
            <div className="d-flex justify-content-between gap-2 mb-1">
              <span style={{ flex: 1 }}>
                <Skeleton width={`${35 + ((i * 13) % 30)}%`} />
              </span>
              <Skeleton width={72} />
            </div>
            <SkeletonTrack />
          </div>
        ))}
      </div>
    );
  return (
    <div className={sub ? "d-flex flex-column gap-2" : undefined}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="d-flex align-items-center gap-2"
          style={sub ? undefined : { padding: "var(--space-2) 0", borderTop: i ? "1px solid var(--color-border-tertiary)" : undefined, fontSize: "var(--fs-text)" }}
        >
          {icon && <Skeleton circle height={34} width={34} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <Skeleton height={sub ? 13 : undefined} width={`${(sub ? 55 : 35) + ((i * 13) % 30)}%`} />
            {sub && <Skeleton height={10} width="35%" style={{ marginTop: 3 }} />}
          </div>
          <Skeleton height={sub ? 14 : undefined} width={64} />
        </div>
      ))}
    </div>
  );
}

/** The header's tabs before the page is known: their track, as `PageTabs` draws it. */
export function SkeletonTabs() {
  return <Skeleton height={40} width={300} style={{ maxWidth: "100%", borderRadius: "var(--radius-pill)" }} />;
}

/** A form: so many labelled fields, over its buttons; `steps`: a wizard's row of numbers above. */
export function SkeletonForm({ fields = 3, steps = 0 }: { fields?: number; steps?: number }) {
  return (
    <div>
      {steps > 0 && (
        <div className="d-flex justify-content-around mb-4">
          {Array.from({ length: steps }, (_, i) => (
            <Skeleton key={i} circle width={26} height={26} />
          ))}
        </div>
      )}
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="mb-3">
          <div className="small mb-1">
            <Skeleton width={90 + ((i * 31) % 60)} />
          </div>
          <SkeletonControl height={40} />
        </div>
      ))}
    </div>
  );
}

export { Skeleton };
