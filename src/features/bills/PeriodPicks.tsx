import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle, FiCheck, FiChevronLeft, FiChevronRight, FiPause } from "react-icons/fi";
import type { TFunction } from "i18next";
import { ActionButton } from "../../shared/buttons";
import type { BillWithStatus } from "../../shared/types/IndexTypes";
import { dateFormat } from "../../shared/utils/dates";
import nav from "../../shared/css/MonthNav.module.css";
import grid from "../../shared/css/MonthRunGrid.module.css";
import pills from "../../shared/css/LengthPills.module.css";
import { periodLabel } from "./billPeriodText";
import { readyLengths, readyRun, stillToPay, type PayPeriod } from "./payPeriods";
import styles from "./css/PeriodPicks.module.css";
import { StepSlide } from "../../shared/motion/StepSlide";

/** What one screen of boxes holds: a year of months, a month of weeks, or every year at once. */
const pageOf = (bill: BillWithStatus, start: Date) => (bill.frequency === "yearly" ? "" : `${start.getFullYear()}${bill.frequency === "weekly" ? `-${start.getMonth()}` : ""}`);

/** A box's own name, short: «Ιαν», «Ιαν–Φεβ», «2027», «4 Ιαν». */
function boxName(bill: BillWithStatus, { start, end }: PayPeriod, t: TFunction, lang: string): string {
  if (bill.frequency === "yearly") return periodLabel("yearly", { start, end }, t, lang);
  if (bill.frequency === "weekly") return dateFormat("dayShort", lang).format(start);
  const month = dateFormat("monthShort", lang);
  const [from, to] = [month.format(start), month.format(end)];
  return from === to ? from : `${from}–${to}`;
}

/**
 * «Ποιους μήνες πληρώνεις;» — a bill's periods as boxes to tap, next to each other or not, with ready lengths over
 * them (`[bill:prepay]`). A paid one is shown and cannot be chosen; a late one and one in a pause say so.
 */
export function PeriodPicks({
  bill,
  options,
  firstKey,
  chosen,
  onChange,
  label,
  children,
}: {
  bill: BillWithStatus;
  options: PayPeriod[];
  /** Where the ready lengths start: the first period to pay. */
  firstKey: string;
  chosen: readonly string[];
  onChange: (keys: string[]) => void;
  /** Names the group for a screen reader. */
  label: string;
  /** What the choice comes to, under the boxes. Nothing chosen is said here instead. */
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const pages = useMemo(() => [...new Set(options.map((p) => pageOf(bill, p.start)))], [bill, options]);
  const pageOfKey = (key: string | undefined) => {
    const option = options.find((p) => p.key === key);
    return option ? pages.indexOf(pageOf(bill, option.start)) : 0;
  };
  const [page, setPage] = useState(() => pageOfKey(chosen[0] ?? firstKey));
  const shown = options.filter((p) => pageOf(bill, p.start) === pages[page]);

  /** Always in the calendar's order, whatever order they were tapped in. */
  const choose = (keys: ReadonlySet<string>) => onChange(options.filter((p) => keys.has(p.key)).map((p) => p.key));
  const toggle = (key: string) => {
    const next = new Set(chosen);
    if (!next.delete(key)) next.add(key);
    choose(next);
  };

  const whole = shown.filter(stillToPay).map((p) => p.key);
  const wholeChosen = whole.every((key) => chosen.includes(key));
  const toggleWhole = () => choose(new Set(wholeChosen ? chosen.filter((key) => !whole.includes(key)) : [...chosen, ...whole]));

  const titleOf = (at: number) => {
    const first = options.find((p) => pageOf(bill, p.start) === pages[at])?.start;
    return first && (bill.frequency === "weekly" ? dateFormat("monthYear", lang).format(first) : `${first.getFullYear()}`);
  };
  const title = titleOf(page);
  const wholeName = bill.frequency === "weekly" ? "wholeMonth" : "wholeYear";

  return (
    <>
      <div className={`${pills.row} ${styles.lengths}`} role="group" aria-label={t("bills.ahead.lengths")}>
        {readyLengths(bill).map((length) => {
          const run = readyRun(bill, options, firstKey, length);
          const on = run.length > 0 && run.length === chosen.length && run.every((key) => chosen.includes(key));
          const years = bill.frequency === "monthly" && length % 12 === 0;
          return (
            <button
              key={length}
              type="button"
              className={`${pills.pill} ${on ? pills.on : ""}`}
              aria-pressed={on}
              onClick={() => {
                onChange(run);
                setPage(pageOfKey(run[0]));
              }}
            >
              {t(`bills.ahead.count_${years ? "yearly" : bill.frequency}`, { count: years ? length / 12 : length })}
            </button>
          );
        })}
      </div>

      {/* The arrows are named after where they lead: «2027». */}
      {pages.length > 1 && (
        <div className={nav.monthHead}>
          <button type="button" className={nav.monthNav} onClick={() => setPage(page - 1)} disabled={page === 0} aria-label={titleOf(page - 1)}>
            <FiChevronLeft aria-hidden />
          </button>
          <strong aria-live="polite">
            <StepSlide inline at={page}>
              {title}
            </StepSlide>
          </strong>
          <button type="button" className={nav.monthNav} onClick={() => setPage(page + 1)} disabled={page === pages.length - 1} aria-label={titleOf(page + 1)}>
            <FiChevronRight aria-hidden />
          </button>
        </div>
      )}

      <StepSlide at={page}>
        <div className={`${grid.months} ${bill.frequency === "yearly" ? styles.years : ""}`} role="group" aria-label={label}>
          {shown.map((p) => {
            const on = chosen.includes(p.key);
            const state = p.isPaid ? "paid" : p.isLate ? "late" : p.isPaused ? "paused" : undefined;
            const word = state && t(`bills.ahead.box_${state}`);
            const name = boxName(bill, p, t, lang);
            const Icon = state === "late" ? FiAlertTriangle : state === "paused" ? FiPause : FiCheck;
            return (
              <button
                key={p.key}
                type="button"
                className={`${grid.month} ${styles.box} ${on ? grid.monthEnd : state === "paid" ? styles.paid : state === "late" ? styles.late : ""}`}
                aria-pressed={on}
                aria-label={[name, bill.frequency === "monthly" && p.end.getFullYear(), word].filter(Boolean).join(" ")}
                disabled={p.isPaid}
                onClick={() => toggle(p.key)}
              >
                <span>{name}</span>
                {(on || state) && (
                  <span className={styles.state}>
                    <Icon size={12} aria-hidden />
                    {word}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </StepSlide>

      {pages.length > 1 && whole.length > 0 && (
        <ActionButton intent="secondary" type="button" size="sm" className="mt-2" onClick={toggleWhole}>
          {t(`bills.ahead.${wholeName}${wholeChosen ? "Off" : ""}`, { year: title })}
        </ActionButton>
      )}

      <div className={`${styles.note} ${chosen.length === 0 ? styles.noteEmpty : ""}`} aria-live="polite">
        {chosen.length === 0 ? t(`bills.ahead.none_${bill.frequency}`) : children}
      </div>
    </>
  );
}

export default PeriodPicks;
