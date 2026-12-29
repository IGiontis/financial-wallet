import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Card, CardBody } from "reactstrap";
import { FiArrowDownLeft, FiArrowUpRight, FiRepeat, FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { HeroSkeleton } from "../../../shared/components/HeroCard";
import { MoneyTile, MoneyTilesSkeleton } from "../../../shared/components/MoneyTile";
import { Skeleton, SkeletonRows } from "../../../shared/components/Skeletons";
import { useNarrowScreen } from "../../../shared/hooks/useNarrowScreen";
import { PAGE_ICONS } from "../../../shared/utils/pageIcons";
import type { PageTabOf } from "../../../shared/utils/pageTabLists";
import { toneChip } from "../../../shared/utils/tone";
import styles from "../pages/css/OverviewPage.module.css";
import { CashFlowLegend } from "./CashFlowLegend";
import { PanelSkeleton } from "./Panel";
import { PeriodPicker } from "./PeriodPicker";

// What the page draws until the records have come, a skeleton per tab, in the tab's own grid, cards and words: only what
// has to be counted is a bar. The route loader draws it too (`lib/routeSkeletons`), so nothing here may load the page.

/** Same height as the chart, so nothing jumps when it finishes loading. */
export const ChartSkeleton = () => <Skeleton height={280} style={{ borderRadius: "var(--radius-tile)" }} />;

/** Rows of a `madeOf` list: a word and its figure, a hairline between. */
const FigureLines = ({ count }: { count: number }) => <SkeletonRows count={count} icon={false} sub={false} />;

/** «Θέλει προσοχή»: the small boxes of what wants doing. */
function AttentionBars() {
  return (
    <PanelSkeleton>
      <div className={styles.attention}>
        {[0, 1].map((i) => (
          <div key={i} className={styles.attentionRow}>
            <span className={styles.attentionName}>
              <Skeleton width="55%" />
            </span>
            <span className={styles.attentionBottom}>
              <span className={styles.attentionAmount}>
                <Skeleton width={64} />
              </span>
              <Skeleton width={90} />
            </span>
          </div>
        ))}
      </div>
    </PanelSkeleton>
  );
}

/** The cards of `goalsGlance`, as many as `count`. */
export function GoalCardBars({ count = 2 }: { count?: number }) {
  return (
    <div className={styles.goalGrid}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="p-3" style={{ background: "var(--color-background-secondary)", borderRadius: "var(--radius-tile)" }}>
          <p className="mb-2" style={{ fontSize: "var(--fs-text)" }}>
            <Skeleton width="80%" />
          </p>
          <Skeleton height={4} style={{ borderRadius: "var(--radius-pill)" }} />
          <div style={{ fontSize: "var(--fs-caption)" }}>
            <Skeleton width="60%" />
          </div>
        </div>
      ))}
    </div>
  );
}

function GoalsBars() {
  const { t } = useTranslation();
  return (
    <PanelSkeleton title={t("overview.activeGoals")}>
      <p className="small text-body-secondary mb-3">{t("overview.goalsAtAGlance")}</p>
      <GoalCardBars />
    </PanelSkeleton>
  );
}

const AnalyticsLink = () => {
  const { t } = useTranslation();
  return (
    <Link to="/analytics" className="small text-decoration-none">
      {t("overview.openAnalytics")}
    </Link>
  );
};

function SpendingBars() {
  const { t } = useTranslation();
  return (
    <PanelSkeleton title={t("overview.whereItWent")} action={<AnalyticsLink />}>
      <div className={styles.spendBar} />
      <FigureLines count={5} />
    </PanelSkeleton>
  );
}

/** «Σύνοψη»: the money and pay-day cards and a tile per page; from 1200px what `PaydayCard`'s `around` gathers beside them. */
function AllBars() {
  const { t } = useTranslation();
  const wide = !useNarrowScreen("(max-width: 1199.98px)");
  const tile = (to: keyof typeof PAGE_ICONS, label: string, bars?: { rows?: number }) => ({ to, label, icon: PAGE_ICONS[to], bars });
  return (
    <div className={styles.allStack}>
      <div className="row g-3 mb-3">
        <div className="col-12 col-lg-5 d-flex flex-column gap-3">
          <HeroSkeleton className={wide ? "" : "flex-grow-1"} label={t("overview.currentBalance")} note lines={wide ? 4 : 5}>
            <div className={`${styles.strip} ${styles.stripInCard}`} style={{ borderColor: "transparent" }}>
              <Skeleton containerClassName="flex-grow-1" width="70%" />
            </div>
          </HeroSkeleton>
          {wide && (
            <>
              <AttentionBars />
              <GoalsBars />
            </>
          )}
        </div>
        <div className="col-12 col-lg-7 d-flex flex-column gap-3">
          {wide && (
            <MoneyTilesSkeleton
              across={3}
              tiles={[tile("/incomes", t("overview.cameIn")), tile("/transactions", t("overview.wentOut")), tile("/analytics", t("overview.netPosition"))]}
            />
          )}
          <Card className={`mb-0 ${wide ? "" : "flex-grow-1"}`}>
            <CardBody className="p-3 p-sm-4">
              <Skeleton width="55%" />
              <div className={`${styles.heroLeft} mt-1`}>
                <Skeleton width={150} />
              </div>
              <div className="small">
                <Skeleton width="80%" />
              </div>
              <div className={styles.heroBar} />
              <div className="small">
                <Skeleton count={2} width="90%" />
              </div>
              <div className="small mt-2 text-end">
                <Skeleton width={90} />
              </div>
            </CardBody>
          </Card>
          {wide && <SpendingBars />}
        </div>
      </div>
      {!wide && (
        <MoneyTilesSkeleton
          tiles={[
            tile("/bills", t("nav.bills"), { rows: 1 }),
            tile("/transactions", t("nav.transactions")),
            tile("/debts", t("nav.debts"), { rows: 2 }),
            tile("/goals", t("nav.goals")),
            tile("/analytics", t("nav.analytics")),
            tile("/incomes", t("nav.incomes")),
            tile("/investments", t("nav.investments")),
          ]}
        />
      )}
    </div>
  );
}

/** «Εκκρεμή»: what wants doing, and today's records. */
function TodayBars() {
  const { t } = useTranslation();
  return (
    <>
      <AttentionBars />
      <PanelSkeleton
        action={
          <Link to="/transactions" className="small text-decoration-none">
            {t("overview.allEntries")}
          </Link>
        }
      >
        <ul className={styles.todayList}>
          {[0, 1].map((i) => (
            <li key={i}>
              <Skeleton circle width={30} height={30} />
              <span className={styles.todayName}>
                <Skeleton width="45%" />
                <span className="small">
                  <Skeleton width="30%" />
                </span>
              </span>
              <Skeleton width={56} />
            </li>
          ))}
        </ul>
      </PanelSkeleton>
    </>
  );
}

/** «Μήνας»: in and out, where it went, the month's bills in order. */
function MonthBars() {
  const { t } = useTranslation();
  const side = (tone: "income" | "expense", label: string) => (
    <div className={styles.inOutSide}>
      <span className={styles.inOutIcon} style={toneChip(tone, true)} aria-hidden>
        {tone === "income" ? <FiArrowDownLeft size={18} /> : <FiArrowUpRight size={18} />}
      </span>
      <span className={`${styles.inOutText} flex-grow-1`}>
        <span className={styles.inOutLabel}>{label}</span>
        <span className={styles.inOutValue}>
          <Skeleton width="80%" />
        </span>
        <span className={styles.inOutNote}>
          <Skeleton width="70%" />
        </span>
      </span>
    </div>
  );
  return (
    <>
      <Card className="mb-0">
        <CardBody className="p-3">
          <div className={styles.inOut}>
            {side("income", t("overview.cameIn"))}
            {side("expense", t("overview.wentOut"))}
          </div>
          <div className={styles.inOutBar}>
            <Skeleton containerClassName="flex-grow-1" height={6} />
          </div>
          <div className={styles.inOutNet}>
            <span>{t("overview.monthNet")}</span>
            <Skeleton width={70} />
          </div>
        </CardBody>
      </Card>
      <SpendingBars />
      <PanelSkeleton title={<Skeleton width={100} />} action={<Skeleton width={70} />}>
        <FigureLines count={7} />
      </PanelSkeleton>
    </>
  );
}

/** «Περίοδος»: its picker, the six figures, the chart. */
function FlowBars() {
  const { t } = useTranslation();
  const tile = (label: string, icon: typeof FiRepeat, wide?: boolean) => <MoneyTile className={wide ? styles.wide : ""} label={label} icon={icon} pending bars={{ sub: false }} />;
  return (
    <>
      <PeriodPicker value="current_month" disabled />
      <div className={styles.bento}>
        {tile(t("overview.totalIncome"), FiTrendingUp)}
        {tile(t("overview.totalExpenses"), FiTrendingDown)}
        {tile(t("overview.netIncome"), FiRepeat, true)}
        {tile(t("overview.invested"), PAGE_ICONS["/investments"])}
        {tile(t("overview.goalSavings"), PAGE_ICONS["/goals"])}
        {tile(t("overview.moneyLeft"), PAGE_ICONS["/accounts"], true)}
        <Card className={`${styles.full} mb-0`}>
          <CardBody className="p-3 p-sm-4">
            <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
              <div>
                <p className="fw-medium mb-0" style={{ fontSize: "var(--fs-lead)" }}>
                  {t("overview.cashFlow")}
                </p>
                <p className="small text-body-secondary mb-0">{t("overview.weeklyBreakdown")}</p>
              </div>
              <CashFlowLegend />
            </div>
            <ChartSkeleton />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

/** «Περιουσία»: the net position with its line, what it is made of, the goals. */
function PositionBars() {
  const { t } = useTranslation();
  return (
    <>
      <PanelSkeleton title={t("overview.netPosition")} action={<AnalyticsLink />}>
        <div className={styles.verdictValue}>
          <Skeleton width={150} />
        </div>
        <div className="small">
          <Skeleton width={190} />
        </div>
        <div className={styles.positionSpark}>
          <Skeleton height={48} />
        </div>
      </PanelSkeleton>
      <PanelSkeleton title={t("overview.madeOf")}>
        <FigureLines count={5} />
      </PanelSkeleton>
      <GoalsBars />
    </>
  );
}

export function OverviewSkeleton({ tab }: { tab: PageTabOf<"overview"> }) {
  if (tab === "all")
    return (
      <div aria-busy>
        <AllBars />
      </div>
    );
  if (tab === "flow")
    return (
      <div aria-busy>
        <FlowBars />
      </div>
    );
  return (
    <div className={styles.stack} aria-busy>
      {tab === "today" ? <TodayBars /> : tab === "month" ? <MonthBars /> : <PositionBars />}
    </div>
  );
}
