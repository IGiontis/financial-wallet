import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FiList, FiTrendingUp } from "react-icons/fi";
import { ManageListSkeleton } from "../../../shared/components/ManageList";
import { MoneyTilesSkeleton } from "../../../shared/components/MoneyTile";
import { MonthBarsSkeleton } from "../../../shared/components/MonthBars";
import { PageSummarySkeleton } from "../../../shared/components/PageSummary";
import { Skeleton, SkeletonCard, SkeletonControl, SkeletonRows, SkeletonTitle } from "../../../shared/components/Skeletons";
import { bar } from "../../../shared/utils/skeletonBar";
import { useNarrowScreen } from "../../../shared/hooks/useNarrowScreen";
import { formatMonthName } from "../../../shared/utils/dates";
import { dayTone } from "../../calendar/dayTone";
import { TimelineSkeleton } from "../../calendar/components/TimelineSkeleton";
import { monthCells, weekdayLetters } from "../../calendar/monthGrid";

// «Έσοδα» until the incomes come, page by page. The route loader draws it too (`lib/routeSkeletons`), so it is built of
// the shared pieces alone: the page's own stylesheet is too big to travel with the loader.

/** An income's card: its mark, its name over its tags, its amount and its menu. */
const IncomeCardBars = () => (
  <SkeletonCard>
    <div className="d-flex align-items-center gap-3">
      <Skeleton width={32} height={32} style={{ borderRadius: "var(--radius-icon)" }} />
      <span style={{ flex: 1 }}>
        {bar("50%")}
        <span className="d-block small">{bar(110)}</span>
        <span className="d-block small">{bar(90)}</span>
      </span>
      {bar(76)}
    </div>
  </SkeletonCard>
);

function CalendarBars({ lang }: { lang: string }) {
  const month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const phone = useNarrowScreen();
  return (
    <SkeletonCard>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <SkeletonControl width={40} />
        <span className="fw-semibold">
          {formatMonthName(month, lang)} {month.getFullYear()}
        </span>
        <SkeletonControl width={40} />
      </div>
      <div className="d-grid" style={{ gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "var(--space-1)" }}>
        {weekdayLetters(lang).map((letter, i) => (
          <span key={i} className="text-center text-body-secondary" style={{ fontSize: "var(--fs-caption)" }}>
            {letter}
          </span>
        ))}
        {monthCells(month).map((date) =>
          date.getMonth() === month.getMonth() ? (
            <span key={date.getTime()} className={dayTone({})} style={{ borderRadius: "var(--radius-cell)", padding: "var(--space-0) var(--space-1)", fontSize: "var(--fs-small)", ...(phone ? { aspectRatio: "1 / 1" } : { minHeight: 64 }) }}>
              {date.getDate()}
            </span>
          ) : (
            <span key={date.getTime()} />
          ),
        )}
      </div>
    </SkeletonCard>
  );
}

/** The year by income: beside the list on a desk, a view of its own on a phone. */
function YearBars() {
  const { t } = useTranslation();
  return (
    <SkeletonCard>
      <div className="stat-head">{t("incomes.year.title")}</div>
      <div className="small">{bar(140)}</div>
      {["incomes.year.total", "incomes.year.perMonth"].map((key) => (
        <div key={key} className="d-flex justify-content-between gap-2 mt-3" style={{ fontSize: "var(--fs-text)" }}>
          <span>{t(key)}</span>
          {bar(96)}
        </div>
      ))}
      <hr />
      <SkeletonRows track count={3} />
      <hr />
      <div className="small">{bar("90%")}</div>
    </SkeletonCard>
  );
}

/** The figures of «Όλα»: this month, two tiles, the twelve months ahead. */
function FiguresBars() {
  const { t } = useTranslation();
  const now = new Date();
  return (
    <>
      <SkeletonCard className="mb-3">
        <SkeletonTitle />
        <div style={{ fontSize: "var(--stat-figure-size)", lineHeight: 1.2 }}>{bar(150)}</div>
        <Skeleton height={8} style={{ borderRadius: "var(--radius-pill)" }} />
        <div className="d-flex justify-content-between small my-2">
          {bar(90)}
          {bar(110)}
        </div>
        <SkeletonRows count={2} icon={false} sub={false} />
      </SkeletonCard>
      <MoneyTilesSkeleton
        across={2}
        className="mb-3"
        tiles={[
          { label: t("incomes.tiles.perMonth"), icon: FiTrendingUp },
          { label: t("incomes.tiles.active"), icon: FiList },
        ]}
      />
      <SkeletonCard className="mb-3">
        <SkeletonTitle title={t("incomes.ahead.title")} value />
        <MonthBarsSkeleton first={new Date(now.getFullYear(), now.getMonth(), 1)} />
        <p className="mb-0 mt-3 pt-2 border-top small">{bar("90%")}</p>
      </SkeletonCard>
    </>
  );
}

/** `controls`: the page's own view switch, already usable; without it, a bar of its size. */
export function IncomesSkeleton({ page, view = "list", controls }: { page: "overview" | "record" | "manage" | "all"; view?: "list" | "calendar" | "timeline" | "year"; controls?: ReactNode }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const compact = useNarrowScreen("(max-width: 991.98px)");
  const now = new Date();
  const all = page === "all";

  return (
    <div className={`row g-3 g-lg-4 ${all ? "" : "justify-content-center"}`} aria-busy>
      <div className={all ? "col-12 col-lg-7 col-xl-8" : "col-12 col-xl-9"}>
        {page === "manage" && <ManageListSkeleton rows={3} />}
        {page === "overview" && (
          <PageSummarySkeleton
            name={formatMonthName(now, lang)}
            titles={{ tiles: [formatMonthName(new Date(now.getFullYear(), now.getMonth() + 1, 1), lang), t("incomes.summary.average")], ahead: t("incomes.ahead.title") }}
          />
        )}
        {all && <FiguresBars />}
        {(all || page === "record") && (
          <>
            {controls ?? (
              <div className="d-flex justify-content-end mb-3">
                <SkeletonControl height={compact ? 57 : 38} width={compact ? "100%" : 340} />
              </div>
            )}
            {view === "timeline" ? (
              <TimelineSkeleton side="in" />
            ) : view === "calendar" ? (
              <CalendarBars lang={lang} />
            ) : view === "year" ? (
              <YearBars />
            ) : (
              <>
                {[0, 1].map((i) => (
                  <div key={i} className="mb-3">
                    <SkeletonTitle value />
                    <IncomeCardBars />
                  </div>
                ))}
                <SkeletonCard>
                  <SkeletonRows count={1} icon={false} />
                </SkeletonCard>
              </>
            )}
          </>
        )}
      </div>
      {all && !compact && (
        <div className="col-lg-5 col-xl-4">
          <YearBars />
        </div>
      )}
    </div>
  );
}
