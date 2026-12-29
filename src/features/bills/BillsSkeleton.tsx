import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FiAlertCircle, FiBarChart2, FiCalendar, FiList } from "react-icons/fi";
import { ManageListSkeleton } from "../../shared/components/ManageList";
import { MoneyTilesSkeleton } from "../../shared/components/MoneyTile";
import { MonthBarsSkeleton } from "../../shared/components/MonthBars";
import { PageSummarySkeleton } from "../../shared/components/PageSummary";
import { Skeleton, SkeletonCard, SkeletonControl, SkeletonRows, SkeletonTitle } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import { useNarrowScreen } from "../../shared/hooks/useNarrowScreen";
import type { Density } from "../../shared/hooks/useDensity";
import { formatMonthName } from "../../shared/utils/dates";
import type { BillView } from "./billViews";

// «Πάγια» until the bills come, page by page. The route loader draws it too (`lib/routeSkeletons`), so it is built of the
// shared pieces alone: the page's own stylesheet is too big to travel with the loader.

const line = { borderTop: "1px solid var(--color-border-tertiary)" };

/** A bill's card: its name and amount, then as much as the density says. */
function BillCardBars({ density }: { density: Density }) {
  return (
    <div style={{ padding: "var(--space-3)", border: "1px solid var(--color-border-tertiary)", borderRadius: "var(--radius-tile)", background: "var(--color-surface)" }}>
      <div className="d-flex justify-content-between gap-3">
        {bar(130)}
        {bar(64)}
      </div>
      <div className="d-flex align-items-center gap-3 mt-2 py-2" style={line}>
        <Skeleton width={44} height={44} style={{ borderRadius: "var(--radius-cell)" }} />
        <span style={{ flex: 1 }}>{bar("55%")}</span>
        <Skeleton circle width={16} height={16} />
      </div>
      {density !== "simple" && (
        <>
          <div className="pt-2" style={line}>
            <Skeleton width={150} height={20} style={{ borderRadius: "var(--radius-pill)" }} />
          </div>
          <div className="d-flex gap-2 mt-2">
            {[0, 1].map((i) => (
              <span key={i} style={{ flex: 1 }}>
                <Skeleton height={72} style={{ borderRadius: "var(--radius-tile)" }} />
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ListBars({ view, density }: { view: BillView; density: Density }) {
  const { t } = useTranslation();
  if (view === "month")
    return (
      <SkeletonCard>
        <SkeletonRows count={6} />
      </SkeletonCard>
    );
  if (view === "year") {
    const now = new Date();
    return (
      <SkeletonCard>
        <SkeletonTitle title={t("bills.yearAheadTitle")} value />
        <MonthBarsSkeleton first={new Date(now.getFullYear(), now.getMonth(), 1)} />
      </SkeletonCard>
    );
  }
  return (
    <>
      {[2, 3].map((count, i) => (
        <div key={i} className="mb-3">
          <SkeletonTitle value />
          <div className="d-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, max(22rem, calc((100% - var(--space-3)) / 2))), 1fr))", gap: "var(--space-3)" }}>
            {Array.from({ length: count }, (_, c) => (
              <BillCardBars key={c} density={density} />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

/** The year by category, beside the list on a desk. */
function YearlyBars() {
  const { t } = useTranslation();
  return (
    <SkeletonCard>
      <div className="stat-head">{t("bills.yearlyProjection")}</div>
      <div className="small mb-3">{t("bills.yearlyProjectionHint")}</div>
      {["bills.perYear", "bills.monthlyEquivalentLabel"].map((key) => (
        <div key={key} className="d-flex justify-content-between gap-2 pb-3 mb-3" style={{ borderBottom: "1px solid var(--color-border-tertiary)", fontSize: "var(--fs-text)" }}>
          <span>{t(key)}</span>
          {bar(96)}
        </div>
      ))}
      <SkeletonRows track count={5} />
    </SkeletonCard>
  );
}

/** The figures of «Όλα»: this month, the next, four tiles, what the bills leave of the pay. */
function FiguresBars() {
  const { t } = useTranslation();
  return (
    <>
      <SkeletonCard className="mb-3">
        <SkeletonTitle value />
        <div style={{ fontSize: "var(--stat-figure-size)", lineHeight: 1.1 }}>{bar(150)}</div>
        <div className="small mb-2">{bar(120)}</div>
        <Skeleton height={8} style={{ borderRadius: "var(--radius-pill)" }} />
        <div className="small mt-2">{bar("70%")}</div>
        <div className="small">{bar(120)}</div>
      </SkeletonCard>
      <SkeletonCard className="mb-3">
        <SkeletonTitle title={t("bills.nextMonthTitle")} value />
        <SkeletonRows count={3} icon={false} sub={false} />
        <div className="small mt-2">{bar(120)}</div>
      </SkeletonCard>
      <MoneyTilesSkeleton
        narrow
        className="mb-2"
        tiles={[
          { label: t("bills.overdueCount"), icon: FiAlertCircle },
          { label: t("bills.nextUp"), icon: FiCalendar },
          { label: t("bills.avgMonthly"), icon: FiBarChart2 },
          { label: t("bills.totalActive"), icon: FiList },
        ]}
      />
      <SkeletonCard className="mb-3">
        {bar("60%")}
        <div style={{ fontSize: "var(--stat-figure-size)" }}>{bar(110)}</div>
        <Skeleton height={8} style={{ borderRadius: "var(--radius-pill)" }} />
        <div className="small mt-2">{bar("80%")}</div>
      </SkeletonCard>
    </>
  );
}

/**
 * `controls`: the page's own switches, already usable; without them, bars of their size. `yearOnly`: a phone turned to
 * the year's half of «Όλα».
 */
export function BillsSkeleton({
  page,
  view = "list",
  density = "normal",
  controls,
  turns,
  yearOnly = false,
}: {
  page: "overview" | "pay" | "manage" | "all";
  view?: BillView;
  density?: Density;
  controls?: ReactNode;
  turns?: ReactNode;
  yearOnly?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const compact = useNarrowScreen("(max-width: 991.98px)");
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const lang = i18n.resolvedLanguage ?? "en";

  if (page === "overview" || page === "manage")
    return (
      <div className="row g-3 g-lg-4 justify-content-center" aria-busy>
        <div className="col-12 col-xl-9">
          {page === "manage" ? (
            <ManageListSkeleton />
          ) : (
            <PageSummarySkeleton name={formatMonthName(now, lang)} titles={{ tiles: [formatMonthName(nextMonth, lang), t("bills.summary.average")], ahead: t("bills.yearAheadTitle") }} />
          )}
        </div>
      </div>
    );

  const all = page === "all";
  return (
    <div className={`row g-3 g-lg-4 ${all ? "" : "justify-content-center"}`} aria-busy>
      <div className={all ? "col-12 col-lg-7 col-xl-8" : "col-12 col-xl-9"}>
        {all && <FiguresBars />}
        {all && compact && <div className="mb-3">{turns ?? <SkeletonControl />}</div>}
        {all && compact && yearOnly ? (
          <YearlyBars />
        ) : (
          <>
            {all && (
              <div className="d-grid mb-3" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0.5rem" }}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} height={77} style={{ borderRadius: "var(--radius-tile)" }} />
                ))}
              </div>
            )}
            {controls ?? (
              <div className="d-flex flex-column flex-lg-row justify-content-between gap-2 mb-3">
                <SkeletonControl height={compact ? 57 : 38} width={compact ? undefined : 300} />
                <SkeletonControl width={240} />
              </div>
            )}
            <ListBars view={view} density={density} />
          </>
        )}
      </div>
      {all && !compact && (
        <div className="col-lg-5 col-xl-4">
          <YearlyBars />
        </div>
      )}
    </div>
  );
}
