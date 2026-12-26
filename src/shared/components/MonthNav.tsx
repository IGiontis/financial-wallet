import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiChevronDown, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { addMonths, startOfMonth } from "date-fns";
import { MonthPicker } from "./DateField";
import styles from "../css/MonthNav.module.css";
import { dateFormat } from "../utils/dates";
import { StepSlide } from "../motion/StepSlide";

/**
 * The month on show, and the way to the others: ‹ the month (a tap opens the
 * grid of months) › — the Calendar's header, for a page that shows ONE month at
 * a time (rule 23). Not past this month: what it shows has already happened.
 * «Αυτός ο μήνας» under the title brings it back from any other.
 *
 * Business (its closings) and Budgets (what each limit took) use it; it was the
 * business page's own until Budgets needed the same (R30).
 */
export function MonthNav({ month, onChange, first, now }: { month: Date; onChange: (month: Date) => void; first: Date; now: Date }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const title = useMemo(() => dateFormat("monthYear", lang).format(month), [lang, month]);
  const current = startOfMonth(now);
  const atStart = month.getTime() <= startOfMonth(first).getTime();
  const atEnd = month.getTime() >= current.getTime();

  return (
    <div className={styles.monthHead}>
      <button type="button" className={styles.monthNav} onClick={() => onChange(addMonths(month, -1))} disabled={atStart} aria-label={t("common.prevMonth")}>
        <FiChevronLeft aria-hidden />
      </button>
      <div className={styles.monthTitle}>
        <MonthPicker
          value={month}
          onChange={(m) => onChange(startOfMonth(m))}
          minDate={startOfMonth(first)}
          maxDate={current}
          className={styles.monthButton}
          label={`${title} · ${t("common.pickMonth")}`}
          caption={
            <>
              <h2 className="h5 fw-semibold text-body-emphasis mb-0">
                <StepSlide inline at={month.getTime()}>
                  {title}
                </StepSlide>
              </h2>
              <FiChevronDown size={16} aria-hidden />
            </>
          }
        />
        {!atEnd && (
          <button type="button" className={styles.todayLink} onClick={() => onChange(current)}>
            {t("common.thisMonth")}
          </button>
        )}
      </div>
      <button type="button" className={styles.monthNav} onClick={() => onChange(addMonths(month, 1))} disabled={atEnd} aria-label={t("common.nextMonth")}>
        <FiChevronRight aria-hidden />
      </button>
    </div>
  );
}

export default MonthNav;
