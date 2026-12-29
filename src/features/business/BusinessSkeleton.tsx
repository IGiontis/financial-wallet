import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FiCalendar, FiRepeat, FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { MoneyTilesSkeleton } from "../../shared/components/MoneyTile";
import { Skeleton, SkeletonControl, SkeletonForm, SkeletonRows } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import type { PageTabOf } from "../../shared/utils/pageTabLists";
import { MonthCalendarSkeleton } from "../calendar/components/MonthCalendarSkeleton";
import calendarStyles from "../calendar/css/CalendarPage.module.css";
import goalStyles from "../budget/components/css/GoalsWorkbench.module.css";
import styles from "./css/Business.module.css";

// «Δουλειά» until its closings come. The route loader draws it too (`lib/routeSkeletons`), so nothing here may load the page.

/** `monthNav`: the page's own ‹ month ›, once it has one. */
export function BusinessSkeleton({ tab, monthNav }: { tab: PageTabOf<"business">; monthNav?: ReactNode }) {
  const { t } = useTranslation();
  if (tab === "calendar") return <MonthCalendarSkeleton scope={<p className={calendarStyles.scope}>{t("business.calendarScope")}</p>} />;

  const nav = monthNav ?? <SkeletonControl height={44} className="mb-3" />;
  if (tab === "days")
    return (
      <div aria-busy>
        {nav}
        <div className={`${styles.card} ${styles.days}`}>
          <ul className={`${styles.rows} ${styles.dayGrid}`}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <li key={i} className={styles.row}>
                <span className={styles.rowMain}>
                  <span className={styles.rowDay}>
                    <strong>{bar(18)}</strong>
                    {bar(24)}
                  </span>
                  <span className={styles.rowText}>
                    <span className={styles.rowMeta}>
                      {t("business.turnover")} <Skeleton inline width={56} />
                    </span>
                    <span className={styles.rowMeta}>
                      {t("business.expenses")} <Skeleton inline width={56} />
                    </span>
                  </span>
                  <span className={styles.rowAmount}>{bar(64)}</span>
                </span>
                {bar(16)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    );

  return (
    <div aria-busy>
      {nav}
      <div className={`${calendarStyles.scopeRow} mb-3`}>
        <p className={calendarStyles.scope}>{t("business.overviewScope")}</p>
      </div>
      <MoneyTilesSkeleton
        className="mb-3"
        tiles={[
          { label: t("business.turnover"), icon: FiTrendingUp },
          { label: t("business.expenses"), icon: FiTrendingDown },
          { label: t("business.profit"), icon: FiRepeat },
          { label: t("statement.closings"), icon: FiCalendar },
        ]}
      />
      <div className={`card w-100 ${goalStyles.overviewCard}`}>
        <div className="card-body">
          <h2 className="stat-head mb-3">{t("business.byLine")}</h2>
          <SkeletonRows track count={5} />
        </div>
      </div>
    </div>
  );
}

/** «Οι δουλειές μου»: each business a card, its name over the pills of its lines. */
export function BusinessesSkeleton() {
  const { t } = useTranslation();
  const pills = (widths: number[]) => (
    <div className={styles.pills}>
      {widths.map((width, i) => (
        <Skeleton key={i} width={width} height={22} style={{ borderRadius: "var(--radius-pill)" }} />
      ))}
    </div>
  );
  return (
    <ul className={styles.businessCards} aria-busy>
      {[0, 1].map((i) => (
        <li key={i} className={`${styles.card} ${styles.businessCard}`}>
          <div className={styles.businessHead}>
            <div>
              <div className="h6 mb-0">{bar(110)}</div>
              <p className="small mb-0">{bar(80)}</p>
            </div>
          </div>
          <p className={styles.pillsLabel}>{t("business.incomeLines")}</p>
          {pills([56, 92])}
          <p className={styles.pillsLabel}>{t("business.expenseLines")}</p>
          {pills([84, 60, 72])}
        </li>
      ))}
    </ul>
  );
}

/** «Νέο κλείσιμο»: the wizard's first step. */
export const ClosingSkeleton = () => (
  <div className="p-3" aria-busy>
    <SkeletonForm steps={5} fields={3} />
    <div className="d-flex gap-2 mt-4">
      <SkeletonControl width={94} />
      <div style={{ flex: 1 }}>
        <SkeletonControl />
      </div>
    </div>
  </div>
);
