import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { startOfMonth } from "date-fns";
import { FiChevronDown, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { Skeleton, SkeletonRows } from "../../../shared/components/Skeletons";
import { useNarrowScreen } from "../../../shared/hooks/useNarrowScreen";
import monthNav from "../../../shared/css/MonthNav.module.css";
import { dateFormat } from "../../../shared/utils/dates";
import { dayTone } from "../dayTone";
import { DAY_LIST_QUERY, monthCells, weekdayLetters } from "../monthGrid";
import styles from "../css/CalendarPage.module.css";

/**
 * `MonthCalendar` until its lists come: this month's name and days, bars for what they came to. `sub`: a line under each
 * tile's figure. Apart from the calendar itself, whose date picker the route loader must not bring.
 */
export function MonthCalendarSkeleton({ scope, sub = true }: { scope?: ReactNode; sub?: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const phone = useNarrowScreen(DAY_LIST_QUERY);
  const month = startOfMonth(new Date());
  const tile = (label: string, side: "income" | "expense") => (
    <span className={`${styles.totalIn} tone-tile tone-tile-${side}`}>
      <span className={styles.totalLabel}>{label}</span>
      <strong>
        <Skeleton width="60%" />
      </strong>
      {sub && (
        <span className={styles.totalSub}>
          <Skeleton width="80%" />
        </span>
      )}
    </span>
  );

  return (
    <div className={styles.page} aria-busy>
      <div className={styles.head}>
        <span className={monthNav.monthNav} aria-hidden>
          <FiChevronLeft />
        </span>
        <div className={monthNav.monthTitle}>
          <span className={styles.titleButton}>
            <h2 className="h5 fw-semibold text-body-emphasis mb-0">{dateFormat("monthYear", lang).format(month)}</h2>
            <FiChevronDown size={16} aria-hidden />
          </span>
        </div>
        <span className={monthNav.monthNav} aria-hidden>
          <FiChevronRight />
        </span>
      </div>
      {scope && <div className={styles.scopeRow}>{scope}</div>}
      <div className={styles.totals}>
        {tile(t("calendar.in"), "income")}
        {tile(t("calendar.out"), "expense")}
      </div>
      <div className={styles.weekdays} aria-hidden>
        {weekdayLetters(lang).map((letter, i) => (
          <span key={i}>{letter}</span>
        ))}
      </div>
      <div className={styles.grid} aria-hidden>
        {monthCells(month).map((date) =>
          date.getMonth() === month.getMonth() ? (
            <span key={date.getTime()} className={`${styles.day} ${dayTone({})}`}>
              <span className={styles.num}>{date.getDate()}</span>
            </span>
          ) : (
            <span key={date.getTime()} className={styles.outside} />
          ),
        )}
      </div>
      {phone && (
        <div className={styles.dayPanel}>
          <div className={styles.dayPanelTitle}>{dateFormat("dayMonthWeekday", lang).format(new Date())}</div>
          <SkeletonRows count={2} />
        </div>
      )}
    </div>
  );
}
