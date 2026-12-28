import { useState } from "react";
import { useTranslation } from "react-i18next";
import { addMonths } from "date-fns";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import type { PlannerHorizon } from "../plannerUtils";
import HorizonPicker from "./HorizonPicker";
import { SelectField } from "../../../shared/components/SelectField";
import { StepSlide } from "../../../shared/motion/StepSlide";
import { dateFormat, formatMonthName } from "../../../shared/utils/dates";
import styles from "../css/PlannerPage.module.css";

/** The whole window, as the horizon sets it; or one calendar month of it. */
export type PlannerView = "range" | "month";

export interface PlannerPeriodProps {
  view: PlannerView;
  horizon: PlannerHorizon;
  onHorizon: (horizon: PlannerHorizon) => void;
  /** The month shown in «Μήνας», its first day. */
  month: Date;
  onMonth: (month: Date) => void;
  /** The months that can be shown: this one to the farthest a plan reaches. */
  months: { first: Date; last: Date };
  now: Date;
  locale: string;
}

/** Which days the Planner's top speaks for: the length of the window, or ‹ one month › of it. */
export function PlannerPeriod({ view, horizon, onHorizon, month, onMonth, months, now, locale }: PlannerPeriodProps) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  if (view === "range") return <HorizonPicker horizon={horizon} onChange={onHorizon} now={now} locale={locale} />;

  const monthFmt = dateFormat("monthYear", locale);
  const monthNames = Array.from({ length: 12 }, (_, m) => formatMonthName(new Date(2024, m, 1), locale));
  const years = Array.from({ length: months.last.getFullYear() - months.first.getFullYear() + 1 }, (_, i) => months.first.getFullYear() + i);
  /** Kept inside the months a plan can show. */
  const clampMonth = (m: Date) => (m < months.first ? months.first : m > months.last ? months.last : m);

  return (
    <div className={styles.monthNav}>
      <button type="button" className={styles.monthStep} onClick={() => onMonth(clampMonth(addMonths(month, -1)))} disabled={month <= months.first} aria-label={t("planner.monthPrev")}>
        <FiChevronLeft aria-hidden />
      </button>
      {picking ? (
        // Straight to any month: a year away is twelve taps of ‹ ›.
        <span className={styles.monthPick}>
          <SelectField inline label={t("planner.monthPickMonth")} options={monthNames.map((name, m) => ({ value: m, label: name }))} value={month.getMonth()} onChange={(m) => onMonth(clampMonth(new Date(month.getFullYear(), m, 1)))} />
          <SelectField inline label={t("planner.monthPickYear")} options={years.map((y) => ({ value: y, label: String(y) }))} value={month.getFullYear()} onChange={(y) => onMonth(clampMonth(new Date(y, month.getMonth(), 1)))} />
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setPicking(false)}>
            {t("common.done")}
          </button>
        </span>
      ) : (
        <button type="button" className={styles.monthName} onClick={() => setPicking(true)} aria-label={t("planner.monthPick", { month: monthFmt.format(month) })}>
          <StepSlide inline at={month.getTime()}>
            {monthFmt.format(month)}
          </StepSlide>
        </button>
      )}
      <button type="button" className={styles.monthStep} onClick={() => onMonth(clampMonth(addMonths(month, 1)))} disabled={month >= months.last} aria-label={t("planner.monthNext")}>
        <FiChevronRight aria-hidden />
      </button>
    </div>
  );
}

export default PlannerPeriod;
