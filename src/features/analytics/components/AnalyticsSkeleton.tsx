import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FiPercent, FiRepeat, FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { MoneyTilesSkeleton } from "../../../shared/components/MoneyTile";
import { Skeleton } from "../../../shared/components/Skeletons";
import { bar } from "../../../shared/utils/skeletonBar";
import columns from "../../../shared/css/WideColumns.module.css";
import type { PageTabOf } from "../../../shared/utils/pageTabLists";
import { CashFlowLegend } from "../../overview/components/CashFlowLegend";
import { ChartCard, PlotSkeleton } from "./ChartCard";
import { FigureRows } from "./FigureRows";
import styles from "./css/Analytics.module.css";
import shares from "./css/MonthShares.module.css";

// What a tab draws until the records have come: its own cards (`ChartCard`) under their own titles, with bars for the
// figures and a block for the plot. The route loader draws it too (`lib/routeSkeletons`), so nothing here may load the page.

/** A card of the page, waiting: `children` for one that draws rows, otherwise the plot's own box. */
function WaitingCard({ children, value = true, ...card }: { title: string; hint?: string; value?: boolean; wide?: boolean; tall?: boolean; height?: number; toolbar?: ReactNode; footer?: ReactNode; children?: ReactNode }) {
  return (
    <ChartCard zoomable={false} auto={!!children} value={value ? <Skeleton width={72} /> : undefined} {...card}>
      {children ?? <PlotSkeleton />}
    </ChartCard>
  );
}

const PayeeRows = () => (
  <div className={columns.columns}>
    {[45, 60, 38, 52, 40].map((width) => (
      <div key={width}>
        <div className={`${styles.payeeHead} mb-1`}>
          <span>{bar(`${width}%`)}</span>
          <span>{bar(96)}</span>
        </div>
        <div className={styles.payeeTrack} />
      </div>
    ))}
  </div>
);

export function AnalyticsSkeleton({ tab }: { tab: PageTabOf<"analytics"> }) {
  const { t } = useTranslation();
  const figures = (labels: string[]) => <FigureRows rows={labels.map((label) => ({ key: label, label, value: bar(80), note: bar(96) }))} />;

  if (tab === "summary")
    return (
      <div aria-busy>
        <MoneyTilesSkeleton
          className="mb-3"
          tiles={[
            { label: t("analytics.flow.income"), icon: FiTrendingUp },
            { label: t("analytics.flow.expenses"), icon: FiTrendingDown },
            { label: t("analytics.flow.net"), icon: FiRepeat },
            { label: t("analytics.savingsRate.rate"), icon: FiPercent },
          ].map((tile) => ({ ...tile, bars: { spark: 28 } }))}
        />
        <div className="d-grid gap-3">
          <WaitingCard title={t("analytics.glance.title")} value={false}>
            {figures([t("transactions.perDay"), t("analytics.glance.dearestDay"), t("analytics.glance.weekday"), t("analytics.glance.category")])}
          </WaitingCard>
          <WaitingCard wide height={280} title={t("overview.cashFlow")} hint={t("overview.monthlyBreakdown")} footer={<div className="mt-2"><CashFlowLegend /></div>} />
        </div>
      </div>
    );

  if (tab === "expenses")
    return (
      <div className={styles.grid} aria-busy>
        <WaitingCard title={t("analytics.waterfall.title")} hint={`${t("analytics.waterfall.shared")}. ${t("transactions.tapSliceToOpen")}`}>
          <div className={shares.shares}>
            <Skeleton height="1.375rem" style={{ borderRadius: "var(--radius-mark)" }} />
            <dl className={shares.key}>
              {["expense", "goals", "savings", "left"].map((kind) => (
                <div key={kind} className={shares.keyItem}>
                  <dt>{t(`analytics.waterfall.share.${kind}`)}</dt>
                  <dd>{bar(28)}</dd>
                </div>
              ))}
            </dl>
            <div className={shares.rows}>
              {[40, 55, 35, 45, 30, 50, 42].map((width) => (
                <div key={width} className={shares.row} style={{ minHeight: "2.75rem" }}>
                  <span className={shares.icon}>
                    <Skeleton circle width={22} height={22} />
                  </span>
                  <span>{bar(`${width}%`)}</span>
                  <span>{bar(64)}</span>
                  <span className={shares.track} />
                </div>
              ))}
            </div>
          </div>
        </WaitingCard>
        <div className={styles.stack}>
          <WaitingCard title={t("transactions.whoYouPayMost")} value={false}>
            <PayeeRows />
          </WaitingCard>
          <WaitingCard title={t("analytics.payments.title")} value={false}>
            {figures([t("transactions.largest"), t("transactions.typical"), t("transactions.vsPrevious")])}
          </WaitingCard>
        </div>
        <WaitingCard
          wide
          tall
          title={t("analytics.trend.title")}
          hint={t("analytics.trend.hint")}
          toolbar={
            <div className={styles.trendTools}>
              <Skeleton height="var(--control-h)" style={{ borderRadius: "var(--radius-choice)" }} />
              <Skeleton height="var(--control-h)" width="60%" style={{ borderRadius: "var(--radius-choice)" }} />
            </div>
          }
        />
        <WaitingCard title={t("analytics.weekday.title")} hint={t("analytics.weekday.hint")} />
        <WaitingCard title={t("analytics.pace.title")} hint={t("analytics.pace.short")} />
      </div>
    );

  if (tab === "income")
    return (
      <div className={styles.grid} aria-busy>
        <WaitingCard title={t("analytics.income.stabilityTitle")} hint={t("analytics.income.stabilityHint")} />
        <WaitingCard title={t("analytics.income.sourcesTitle")} hint={t("analytics.income.sourcesShort")}>
          <PayeeRows />
        </WaitingCard>
      </div>
    );

  return (
    <div className={styles.grid} aria-busy>
      <WaitingCard wide tall title={t("analytics.incomesBills.title")} hint={t("analytics.incomesBills.hint")} toolbar={<div className="mb-2"><Skeleton height="var(--control-h)" width={150} /></div>} />
      <WaitingCard wide tall title={t("analytics.twoWay.title")} hint={t("analytics.twoWay.hint")} toolbar={<div className="mb-2"><Skeleton height="var(--control-h)" width={220} /></div>} />
    </div>
  );
}
