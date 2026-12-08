import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { dateFormat } from "../../shared/utils/dates";
import type { StatementPeriod } from "./statementUtils";
import styles from "./css/Statement.module.css";

/**
 * The statement's period (R17, owner's «Α», 2026-12-08): the year with ‹ ›, and
 * its twelve months in a grid — the first tap starts a run, the second ends it
 * and the months between light up, as a range of days does on the
 * transactions' calendar. «Όλη η χρονιά» takes all twelve. Months still to come
 * this year cannot be tapped: a statement is of what happened (the whole year
 * still includes them, empty).
 */
export function MonthRangePicker({ period, years, now, onChange }: { period: StatementPeriod; years: readonly number[]; now: Date; onChange: (next: StatementPeriod) => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  // The first tap of a run, until the second.
  const [anchor, setAnchor] = useState<number | null>(null);
  const short = useMemo(() => dateFormat("monthShort", lang), [lang]);
  const names = useMemo(() => Array.from({ length: 12 }, (_, i) => short.format(new Date(2026, i, 1))), [short]);

  const { year, from, to } = period;
  const oldest = Math.min(...years, year);
  const newest = Math.max(...years, year, now.getFullYear());
  const lastMonth = year === now.getFullYear() ? now.getMonth() : 11;
  const whole = from === 0 && to === 11;

  const toYear = (next: number) => {
    setAnchor(null);
    // The same months in the other year — Ιαν–Απρ 2025 beside Ιαν–Απρ 2026 —
    // cut at this month when the other year is this one.
    const cap = next === now.getFullYear() ? now.getMonth() : 11;
    onChange(whole ? { year: next, from: 0, to: 11 } : { year: next, from: Math.min(from, cap), to: Math.min(to, cap) });
  };

  const tap = (month: number) => {
    if (anchor === null) {
      setAnchor(month);
      onChange({ year, from: month, to: month });
    } else {
      setAnchor(null);
      onChange({ year, from: Math.min(anchor, month), to: Math.max(anchor, month) });
    }
  };

  const label = whole ? t("statement.wholeYear") : from === to ? names[from] : `${names[from]} – ${names[to]}`;

  return (
    <div className={styles.range}>
      <div className={styles.yearNav}>
        <button type="button" className={styles.yearStep} onClick={() => toYear(year - 1)} disabled={year <= oldest} aria-label={t("statement.prevYear")}>
          <FiChevronLeft aria-hidden />
        </button>
        <span className={styles.yearTitle}>{year}</span>
        <button type="button" className={styles.yearStep} onClick={() => toYear(year + 1)} disabled={year >= newest} aria-label={t("statement.nextYear")}>
          <FiChevronRight aria-hidden />
        </button>
      </div>
      <div className={styles.months} role="group" aria-label={t("statement.months")}>
        {names.map((name, month) => {
          const inRun = month >= from && month <= to;
          const end = inRun && (month === from || month === to);
          return (
            <button
              key={name}
              type="button"
              className={`${styles.monthCell} ${inRun ? styles.monthIn : ""} ${end ? styles.monthEnd : ""}`}
              aria-pressed={inRun}
              disabled={month > lastMonth}
              onClick={() => tap(month)}
            >
              {name}
            </button>
          );
        })}
      </div>
      <p className={styles.rangeLine} aria-live="polite">
        <span className="fw-semibold">
          {label} {year}
        </span>
        {anchor !== null ? (
          <span> · {t("statement.pickEnd")}</span>
        ) : (
          !whole && (
            <>
              {" · "}
              <button type="button" className={styles.wholeYear} onClick={() => onChange({ year, from: 0, to: 11 })}>
                {t("statement.wholeYear")}
              </button>
            </>
          )
        )}
      </p>
    </div>
  );
}

export default MonthRangePicker;
