import { useTranslation } from "react-i18next";
import { FiCalendar, FiChevronDown, FiRepeat, FiTarget, FiTrendingUp } from "react-icons/fi";
import { HeroSkeleton } from "../../../shared/components/HeroCard";
import { MoneyTilesSkeleton } from "../../../shared/components/MoneyTile";
import { MonthBarsSkeleton } from "../../../shared/components/MonthBars";
import { Skeleton, SkeletonControl } from "../../../shared/components/Skeletons";
import { bar } from "../../../shared/utils/skeletonBar";
import { useLocalStorage } from "../../../shared/hooks/useLocalStorage";
import { GOALS_GROUP_FIRST, GOALS_GROUP_KEY } from "./goalsList";
import type { GoalGroupBy } from "./goalGrouping";
import type { PageTabOf } from "../../../shared/utils/pageTabLists";
import card from "./css/GoalCard.module.css";
import stacks from "../../../shared/css/Stacks.module.css";
import rows from "./css/GoalStacks.module.css";
import styles from "./css/GoalsWorkbench.module.css";

/** The two pages drawn with the goals' workbench. */
export type GoalScreen = "goals" | "investments";

// What a tab of «Στόχοι» or «Επενδύσεις» draws until the goals come, in the classes of the real thing. The route loader
// draws it too (`lib/routeSkeletons`), so nothing here may load the page.

function OverviewBars({ screen }: { screen: GoalScreen }) {
  const { t } = useTranslation();
  const now = new Date();
  return (
    <>
      {screen === "goals" ? (
        <div className="row g-3 mb-3">
          <div className="col-lg-7">
            <HeroSkeleton className="h-100" label={t("goals.ovSaved")} bar />
          </div>
          <div className="col-lg-5">
            <MoneyTilesSkeleton
              across={2}
              className="h-100"
              tiles={[
                { label: t("goals.ovActive"), icon: FiTarget },
                { label: t("goals.ovMonth"), icon: FiCalendar },
              ]}
            />
          </div>
        </div>
      ) : (
        <MoneyTilesSkeleton
          className="mb-3"
          tiles={[
            { label: t("investments.totalSaved"), icon: FiTrendingUp },
            { label: t("investments.monthlyTarget"), icon: FiCalendar },
            { label: t("investments.recurring"), icon: FiRepeat },
            { label: t("investments.yearlyTarget"), icon: FiTarget },
          ]}
        />
      )}
      <div className="row g-3">
        <div className="col-xl-5 d-flex">
          <div className={`card w-100 ${styles.overviewCard}`}>
            <div className="card-body">
              <h2 className="stat-head mb-3">{t(`${screen}.nearTitle`)}</h2>
              <div className={styles.nearList}>
                {[60, 45, 52].map((width) => (
                  <div key={width} className={styles.nearItem}>
                    <div className={styles.nearHead}>
                      <span className={styles.nearName} style={{ flex: 1 }}>
                        {bar(`${width}%`)}
                      </span>
                      <span className={styles.nearPct}>{bar(32)}</span>
                    </div>
                    <div className={styles.nearTrack} />
                    <p className={styles.nearMoney}>{bar(130)}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="col-xl-7 d-flex">
          <div className={`card w-100 ${styles.overviewCard}`}>
            <div className="card-body">
              <h2 className="stat-head mb-1">{t("goals.overTime")}</h2>
              <p className="small text-body-secondary mb-3">{t("goals.overTimeSub")}</p>
              <MonthBarsSkeleton first={new Date(now.getFullYear(), now.getMonth() - 11, 1)} figure="000 ¤" />
              <p className={styles.overTimeTotals}>{bar("60%")}</p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * A goal's card: its band, the ring beside its words, its date and its buttons. `place`: a goal to reach, with where it should be
 * by now, its next step and three tiles; an investment has its figure and a strip of three instead.
 */
function GoalCardBars({ place }: { place: boolean }) {
  return (
    <div className="card mb-3 h-100" style={{ border: "1px solid var(--color-border-tertiary)", borderRadius: "var(--radius-card)" }}>
      <div className={card.band} data-tone="paused">
        <Skeleton circle width={34} height={34} />
        <p className={card.bandName}>{bar("60%")}</p>
        {bar(72)}
      </div>
      <div className="card-body d-flex flex-column" style={{ padding: "14px 14px 10px", gap: 12 }}>
        <div className="d-flex align-items-center" style={{ gap: 14 }}>
          <Skeleton circle width={74} height={74} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <p className="mb-1" style={place ? { fontSize: "var(--fs-text)" } : { fontSize: "var(--stat-tile-figure-size)", lineHeight: 1.1 }}>
              {bar("55%")}
            </p>
            <p className="mb-1" style={{ fontSize: "var(--fs-text)" }}>
              {bar("75%")}
            </p>
            <p className="mb-0" style={{ fontSize: "var(--fs-text)" }}>
              {bar("65%")}
            </p>
          </div>
        </div>
        {place && (
          <div>
            <Skeleton height={6} style={{ borderRadius: "var(--radius-pill)" }} />
            <div className="d-flex justify-content-between small">
              {bar(80)}
              {bar(120)}
            </div>
          </div>
        )}
        <div className={card.deadline}>{bar(150)}</div>
        {place && (
          <p className={card.nextStep}>
            {bar(90)}
            {bar(120)}
          </p>
        )}
        {place && (
          <div className={card.tiles}>
            {[0, 1, 2].map((i) => (
              <div key={i} className={card.tile}>
                <Skeleton circle width={18} height={18} />
                <p className={card.tileValue}>{bar(56)}</p>
                <p className={card.tileLabel}>{bar(44)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
      {!place && (
        <div className="d-flex text-center" style={{ borderTop: "1px solid var(--color-border-tertiary)" }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ flex: 1, padding: "var(--space-2) 6px" }}>
              <div style={{ fontSize: "var(--fs-text)" }}>{bar(56)}</div>
              <div style={{ fontSize: "var(--fs-caption)" }}>{bar(64)}</div>
            </div>
          ))}
        </div>
      )}
      <div className={card.foot}>
        {Array.from({ length: place ? 3 : 2 }, (_, i) => (
          <span key={i} style={{ flex: "1 1 0" }}>
            <SkeletonControl height={31} />
          </span>
        ))}
      </div>
    </div>
  );
}

/** The years' row under the search: a goal has a date, a monthly investment has not. */
export const YearsBar = ({ screen }: { screen: GoalScreen }) => (screen === "goals" ? <SkeletonControl className={styles.years} width={180} /> : null);

/** Two stacks of goals under their headings, and under a year when that is how the page stands. */
function StackBars({ screen }: { screen: GoalScreen }) {
  const [groupBy] = useLocalStorage<GoalGroupBy>(GOALS_GROUP_KEY, GOALS_GROUP_FIRST);
  return (
    <div className={stacks.stacks}>
      {screen === "goals" && groupBy === "deadline" && (
        <div className={stacks.year}>
          {bar(56)}
          <span className={stacks.yearTotals}>{bar(96)}</span>
        </div>
      )}
      {[3, 2].map((count, i) => (
        <div key={i} className={stacks.stack}>
          <div className={stacks.head}>
            <span className={stacks.headLeft}>
              <span className={stacks.chevron}>
                <FiChevronDown size={15} aria-hidden />
              </span>
              <span className={stacks.title}>{bar(90)}</span>
            </span>
            <span className={stacks.headTotals}>{bar(110)}</span>
          </div>
          <div className={rows.rows}>
            {Array.from({ length: count }, (_, r) => (
              <div key={r} className={rows.row}>
                <Skeleton circle width={36} height={36} />
                <div className={rows.main}>
                  <div className={rows.name}>
                    <span style={{ flex: 1 }}>{bar(`${60 + ((r * 13) % 30)}%`)}</span>
                  </div>
                  <div className={rows.meta}>{bar("50%")}</div>
                </div>
                <div className={rows.side}>
                  <div className={rows.amount}>{bar("70%")}</div>
                  <div className={rows.bar}>
                    <span className={rows.track} />
                    <span className={rows.pct}>{bar(28)}</span>
                  </div>
                </div>
                <div className={rows.menu} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** `toolbar`: with the search row as bars too, for the route loader — the page has its real one. */
export function GoalsSkeleton({ screen, tab, toolbar = false }: { screen: GoalScreen; tab: PageTabOf<"goals">; toolbar?: boolean }) {
  return (
    <div aria-busy>
      {tab === "overview" ? (
        <OverviewBars screen={screen} />
      ) : (
        <>
          {toolbar && (
            <div className={styles.controls}>
              <div className={styles.toolbar}>
                <div className={styles.search}>
                  <SkeletonControl />
                </div>
                <SkeletonControl width={96} />
              </div>
              <YearsBar screen={screen} />
            </div>
          )}
          {tab === "cards" ? (
            <div className="row g-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className={`col-12 col-md-6 ${screen === "goals" ? "col-xl-4" : "col-xl-3"}`}>
                  <GoalCardBars place={screen === "goals"} />
                </div>
              ))}
            </div>
          ) : (
            <StackBars screen={screen} />
          )}
        </>
      )}
    </div>
  );
}
