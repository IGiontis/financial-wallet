import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Col, Row } from "reactstrap";
import { MoneyTilesSkeleton } from "../../shared/components/MoneyTile";
import { Skeleton, SkeletonControl, SkeletonTrack } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import pills from "../../shared/css/LengthPills.module.css";
import { useNarrowScreen } from "../../shared/hooks/useNarrowScreen";

// The planner until its records come. The route loader draws it too (`lib/routeSkeletons`), so it takes nothing of the
// planner's own stylesheet, the app's largest: tokens and shared pieces only.

/** Its two pages, the header's tabs: the amounts it is made of, and what they make of each month. */
export type PlannerPageView = "amounts" | "months";

const box: CSSProperties = { border: "1px solid var(--color-border-tertiary)", background: "var(--color-surface)" };
const small: CSSProperties = { fontSize: "var(--fs-small)" };
const figure: CSSProperties = { fontSize: "var(--stat-tile-figure-size)", lineHeight: 1.3 };

export function PlannerSkeleton({ page }: { page: PlannerPageView }) {
  const { t } = useTranslation();
  // As the page chooses between its small card and its tiles.
  const compact = useNarrowScreen("(max-width: 991.98px)");
  const lengths = (count: number) => (
    <div className={pills.row}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} width={40} height={32} style={{ borderRadius: "var(--radius-pill)" }} />
      ))}
    </div>
  );

  const top = compact ? (
    <div className="card">
      <div className="card-body p-3">
        {lengths(6)}
        <div className="d-flex justify-content-between gap-3 mt-3">
          {(["planner.tileHave", "planner.endWith"] as const).map((label, i) => (
            <div key={label} className={i ? "text-end" : undefined}>
              <div style={{ fontSize: "var(--stat-tile-label-size)" }}>{t(label)}</div>
              <div style={figure}>{bar(96)}</div>
            </div>
          ))}
        </div>
        <Skeleton height={48} style={{ margin: "var(--space-1) 0" }} />
        <div className="d-flex justify-content-between gap-2" style={small}>
          {bar(130)}
          {bar(60)}
        </div>
      </div>
    </div>
  ) : (
    <div className="card">
      <div className="card-body p-3 p-sm-4">
        <SkeletonControl height={40} className="mb-2" />
        <div className="d-flex justify-content-between gap-2 small">
          {bar(130)}
          {bar(120)}
        </div>
        {lengths(8)}
        <MoneyTilesSkeleton
          narrow
          className="mt-3 mb-4"
          tiles={(["planner.tileHave", "planner.tilePayday", "planner.tileLowest", "planner.endWith"] as const).map((label) => ({ label: t(label), bars: { sub: true } }))}
        />
        <div className="mt-3 small">{bar(180)}</div>
        <Skeleton height={320} style={{ marginTop: "var(--space-3)", borderRadius: "var(--radius-tile)" }} />
      </div>
    </div>
  );

  const months = (
    <div style={{ display: "grid", gap: "var(--space-2)" }}>
      {[false, true, true].map((month, i) => (
        <div key={i} className="p-3" style={{ ...box, borderRadius: "var(--radius-card)", fontSize: "var(--fs-text)" }}>
          <div className="d-flex justify-content-between gap-2">
            {month ? bar(130) : <strong>{t("planner.doneTitle")}</strong>}
            {bar(month ? 90 : 24)}
          </div>
          {month && (
            <div className="d-flex justify-content-between gap-2" style={{ marginTop: 2, ...small }}>
              {bar(150)}
              {bar(50)}
            </div>
          )}
        </div>
      ))}
    </div>
  );

  // The three sums side by side, or one to a line where there is no room for that: as the page's own scale.
  const sums = (["planner.ledgerIn", "planner.ledgerOut", "planner.ledgerLeft"] as const).map((label) => (
    <div key={label} className={compact ? "d-flex justify-content-between align-items-baseline" : "text-center"} style={compact ? undefined : { flex: 1 }}>
      <div style={{ ...small, color: "var(--color-text-secondary)" }}>{t(label)}</div>
      <div style={{ fontSize: "var(--fs-lead)" }}>{bar(84)}</div>
    </div>
  ));
  const amounts = (
    <div className="card px-3 px-lg-4 py-3">
      <div className={compact ? undefined : "d-flex gap-2"}>{sums}</div>
      <div style={{ marginTop: 10 }}>
        <SkeletonTrack height={8} />
      </div>
      <div className="text-center" style={{ marginTop: 6, ...small }}>
        {bar("50%")}
      </div>
      <SkeletonControl height={40} className="mt-2 mb-2" />
      <div style={{ display: "grid", gap: 6, gridTemplateColumns: compact ? undefined : "repeat(auto-fill, minmax(148px, 1fr))" }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={compact ? "d-flex align-items-center justify-content-between gap-2" : "d-flex flex-column justify-content-between"}
            style={{ ...box, borderRadius: "var(--radius-tile)", minHeight: compact ? 46 : 70, padding: "var(--space-2) var(--space-3)", fontSize: "var(--fs-text)" }}
          >
            <span>{bar(90 + ((i * 23) % 50))}</span>
            <span>{bar(70)}</span>
          </div>
        ))}
      </div>
      <SkeletonControl height={38} className="mt-3" />
    </div>
  );

  return (
    <Row className="g-3" aria-busy>
      <Col xs={12} lg={7}>
        {top}
      </Col>
      <Col xs={12} lg={5}>
        {page === "months" ? months : amounts}
      </Col>
    </Row>
  );
}
