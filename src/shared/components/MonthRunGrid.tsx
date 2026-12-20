import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { dateFormat } from "../utils/dates";
import styles from "../css/MonthRunGrid.module.css";

/**
 * Twelve months in a grid, and a run of them picked with two taps — the first
 * tap starts it, the second ends it, the months between light up (as a range of
 * days does on the transactions' calendar). One piece for every place that asks
 * «which months?»: the statement's period (R17) and a planner line's season
 * every year (owner's «Α», 2026-12-09).
 *
 * `single`: one month only — a tap picks it (a line «one month every year»).
 * `lastMonth`: months after it cannot be tapped (a statement is of what happened).
 * The caller says the run in words under it (`hint`).
 */
/** The twelve month names, short, in the reader's language. */
function useMonthNames(): string[] {
  const { i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  return useMemo(() => {
    const short = dateFormat("monthShort", lang);
    return Array.from({ length: 12 }, (_, i) => short.format(new Date(2026, i, 1)));
  }, [lang]);
}

/**
 * The same twelve months, any of them picked — each tap turns one on or off (R76: Ιαν, Απρ, Νοε, Δεκ need not
 * touch). The yearly «some months» of a planner line and of a bill's or an income's pause.
 */
export function MonthPicks({ months, onChange, label, hint }: { months: readonly number[]; onChange: (months: number[]) => void; label: string; hint?: React.ReactNode }) {
  const names = useMonthNames();
  // Always in the year's order, whatever order they were tapped or stored in.
  const toggle = (month: number) => onChange((months.includes(month) ? months.filter((m) => m !== month) : [...months, month]).sort((a, b) => a - b));
  return (
    <div className={styles.run}>
      <div className={styles.months} role="group" aria-label={label}>
        {names.map((name, month) => (
          <button key={name} type="button" className={`${styles.month} ${months.includes(month) ? styles.monthIn : ""}`} aria-pressed={months.includes(month)} onClick={() => toggle(month)}>
            {name}
          </button>
        ))}
      </div>
      {hint && (
        <p className={styles.line} aria-live="polite">
          {hint}
        </p>
      )}
    </div>
  );
}

export function MonthRunGrid({
  from,
  to,
  onChange,
  single = false,
  lastMonth = 11,
  label,
  hint,
  pickEndHint,
}: {
  /** 0-based; undefined until a month is picked. */
  from?: number;
  to?: number;
  onChange: (from: number, to: number) => void;
  single?: boolean;
  lastMonth?: number;
  /** Names the group for a screen reader. */
  label: string;
  /** The run in words, under the grid. */
  hint?: React.ReactNode;
  /** Said while the first tap waits for the second. */
  pickEndHint?: string;
}) {
  // The first tap of a run, until the second.
  const [anchor, setAnchor] = useState<number | null>(null);
  const names = useMonthNames();

  const inRun = (month: number) => {
    if (from === undefined || to === undefined) return false;
    return from <= to ? month >= from && month <= to : month >= from || month <= to;
  };

  const tap = (month: number) => {
    if (single) return onChange(month, month);
    if (anchor === null) {
      setAnchor(month);
      onChange(month, month);
    } else {
      setAnchor(null);
      onChange(Math.min(anchor, month), Math.max(anchor, month));
    }
  };

  return (
    <div className={styles.run}>
      <div className={styles.months} role="group" aria-label={label}>
        {names.map((name, month) => {
          const lit = inRun(month);
          const end = lit && (month === from || month === to);
          return (
            <button
              key={name}
              type="button"
              className={`${styles.month} ${lit ? styles.monthIn : ""} ${end ? styles.monthEnd : ""}`}
              aria-pressed={lit}
              disabled={month > lastMonth}
              onClick={() => tap(month)}
            >
              {name}
            </button>
          );
        })}
      </div>
      <p className={styles.line} aria-live="polite">
        {hint}
        {anchor !== null && pickEndHint && <span> · {pickEndHint}</span>}
      </p>
    </div>
  );
}

export default MonthRunGrid;
