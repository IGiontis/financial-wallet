import { useTranslation } from "react-i18next";
import type { TimePeriod } from "../overviewUtils";
import styles from "../pages/css/OverviewPage.module.css";
import segmented from "../../../shared/css/Segmented.module.css";

const PERIODS: { value: TimePeriod; labelKey: string }[] = [
  { value: "current_month", labelKey: "overview.periods.currentMonth" },
  { value: "last_3_months", labelKey: "overview.periods.last3Months" },
  { value: "last_6_months", labelKey: "overview.periods.last6Months" },
  { value: "year_to_date", labelKey: "overview.periods.yearToDate" },
  { value: "this_year", labelKey: "overview.periods.thisYear" },
  { value: "custom", labelKey: "overview.periods.custom" },
];

/** «Περίοδος»: which stretch its figures and its chart are of. `custom`: the range picked, in place of «From – To». */
export function PeriodPicker({ value, custom, disabled, onChange }: { value: TimePeriod; custom?: string; disabled?: boolean; onChange?: (period: TimePeriod) => void }) {
  const { t } = useTranslation();
  return (
    <div className="d-flex justify-content-end mb-3">
      <div className={`${segmented.group} ${styles.periodPicker}`}>
        {PERIODS.map((p) => (
          <button key={p.value} type="button" onClick={() => onChange?.(p.value)} disabled={disabled} className={`${segmented.item} ${value === p.value ? segmented.active : ""}`}>
            {(p.value === "custom" && custom) || t(p.labelKey)}
          </button>
        ))}
      </div>
    </div>
  );
}
