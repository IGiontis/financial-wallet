import { useMemo, useState } from "react";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiCheck, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { addMonths, differenceInCalendarDays, isSameDay, startOfMonth } from "date-fns";
import { toISOMonth, dateFormat } from "../../../shared/utils/dates";
import { isSettled, monthSummary, needsYou, type Income, type IncomeStatus } from "../incomesUtils";
import { statusTag, type IncomeFormats } from "../incomeText";
import { InfoLegend } from "../../../shared/components/InfoLegend";
import { dayTone, type DayToneInput } from "../../calendar/dayTone";
import { dayKey } from "../../calendar/components/dayKey";
import styles from "../css/IncomesPage.module.css";
import { StepSlide } from "../../../shared/motion/StepSlide";
import { useNarrowScreen } from "../../../shared/hooks/useNarrowScreen";
import { cellFigure } from "../../../shared/utils/currency";

// Each income a mark on its day: green where it came, an outline where it was expected but came on another, amber where it
// is late. At 375px a cell is about 48px: figures fit, names do not, so the month's list follows the grid. A tap on an
// empty day starts a new income.

export interface CalendarActions {
  onOpen: (income: Income) => void;
  onArrive: (income: Income, status: IncomeStatus) => void;
  /** «Δεν ήταν αυτό» on a record found for an income — stop matching it. */
  /** A tap on an empty day: a new income, monthly on that day. */
  onNewOnDay: (day: number) => void;
}

type MarkKind = "arrived" | "expected" | "late" | "ask" | "due";

interface Mark {
  kind: MarkKind;
  status: IncomeStatus;
}

const MARK_CLASS: Record<MarkKind, string> = { arrived: styles.markArrived, expected: styles.markExpected, late: styles.markLate, ask: styles.markAsk, due: styles.markDue };

// The calendars' shared colours (`dayTone`). A dashed green edge marks an income's own day when it came on another. A day
// with several things on it is painted by what most needs attention.
function dayLook(marks: Mark[]): DayToneInput {
  if (marks.length === 0) return {};
  const waiting = marks.some((m) => m.kind === "late" || m.kind === "ask" || m.kind === "due");
  const came = marks.some((m) => m.kind === "arrived");
  return {
    in: waiting ? "todo" : came ? "done" : "ahead",
    late: marks.some((m) => m.kind === "late" || m.kind === "ask"),
  };
}

export function IncomeCalendar({
  statuses,
  incomes,
  formatCurrency,
  convert,
  currency,
  f,
  now,
  bounds,
  onOpen,
  onArrive,
  onNewOnDay,
}: CalendarActions & {
  statuses: IncomeStatus[];
  incomes: Map<string, Income>;
  formatCurrency: (n: number) => string;
  /** An amount as kept → in the currency shown: a day's figure carries no sign, so it is the page's own currency. */
  convert: (n: number) => number;
  /** The one the figures are shown in. */
  currency: string;
  f: IncomeFormats;
  now: Date;
  /** The months the page has resolved: the calendar does not step outside them. */
  bounds: { from: Date; to: Date };
}) {
  const { t } = useTranslation();
  const [month, setMonth] = useState(() => startOfMonth(now));
  const [selected, setSelected] = useState<Date | undefined>();
  const phone = useNarrowScreen();
  const cellMoney = useMemo(() => cellFigure(f.lang, currency), [f.lang, currency]);
  const dayTitle = useMemo(() => dateFormat("dayMonthWeekday", f.lang), [f.lang]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => dateFormat("weekdayNarrow", f.lang).format(new Date(2024, 0, 1 + i))), [f.lang]);

  const name = (id: string) => incomes.get(id)?.name ?? "—";
  const key = toISOMonth(month);
  const summary = useMemo(() => monthSummary(statuses, key), [statuses, key]);

  // Every mark, by the day it falls on. An arrival marks the day it came; its
  // own day gets an outline when that was another day.
  const marks = useMemo(() => {
    const byDay = new Map<string, Mark[]>();
    const add = (date: Date, mark: Mark) => {
      if (toISOMonth(date) !== key) return;
      const k = `${date.getDate()}`;
      byDay.set(k, [...(byDay.get(k) ?? []), mark]);
    };
    for (const status of statuses) {
      if (isSettled(status) && status.arrival) {
        add(status.arrival.date, { kind: "arrived", status });
        if (!status.undated && !isSameDay(status.arrival.date, status.expectedDate)) add(status.expectedDate, { kind: "expected", status });
      } else if (!status.undated && (status.state === "late" || status.state === "ask" || status.state === "due" || status.state === "upcoming")) {
        add(status.expectedDate, { kind: status.state === "late" ? "late" : status.state === "ask" ? "ask" : "due", status });
      }
    }
    return byDay;
  }, [statuses, key]);

  const cells = useMemo(() => {
    const lead = (month.getDay() + 6) % 7;
    const inMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const total = Math.ceil((lead + inMonth) / 7) * 7;
    return Array.from({ length: total }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i - lead + 1));
  }, [month]);

  const atStart = startOfMonth(month) <= startOfMonth(bounds.from);
  const atEnd = startOfMonth(month) >= startOfMonth(bounds.to);
  const step = (by: number) => {
    setMonth((m) => addMonths(m, by));
    setSelected(undefined);
  };

  const amountOf = (mark: Mark) => (mark.kind === "arrived" ? mark.status.arrival!.amount : mark.status.expected);
  const about = (mark: Mark) => (mark.status.approximate && mark.kind !== "arrived" ? "≈" : "");
  const markText = (mark: Mark) => `${about(mark)}${formatCurrency(amountOf(mark))}`;
  const cellText = (mark: Mark) => {
    const amount = convert(amountOf(mark));
    // Thousands in a phone's cell are rounded as they are, and leave no room for the «≈».
    return phone && amount >= 1000 ? cellMoney(amount) : `${about(mark)}${cellMoney(amount, true)}`;
  };

  const selectedMarks = selected ? (marks.get(`${selected.getDate()}`) ?? []) : [];
  const wantsYou = summary.items.filter(needsYou);

  return (
    <div>
      {/* The month in a card of its own, as every other block on the page: laid
          straight on the page, its grey days made a grid of the page itself. */}
      <div className={`card ${styles.calCard}`}>
        <div className={styles.calHead}>
          <button type="button" className={styles.calNav} onClick={() => step(-1)} disabled={atStart} aria-label={t("incomes.calendar.prev")}>
            <FiChevronLeft aria-hidden />
          </button>
          <div className="text-center" style={{ minWidth: 0 }}>
            <div className="fw-semibold d-inline-flex align-items-center gap-2">
              <StepSlide inline at={month.getTime()}>
                {f.monthName(month)} {month.getFullYear()}
              </StepSlide>
              {/* The key behind the ⓘ, in the colours of the days themselves. */}
              <InfoLegend
                title={t("calendar.keyTitle")}
                entries={[
                  dayKey("due", { in: "todo" }, t("incomes.calendar.legendDue")),
                  dayKey("arrived", { in: "done" }, t("incomes.calendar.legendArrived")),
                  dayKey("late", { in: "todo", late: true }, `${t("incomes.calendar.legendLate")} · ${t("incomes.calendar.legendAsk")}`),
                  dayKey("expected", { in: "ahead" }, t("incomes.calendar.legendExpected")),
                  dayKey("today", { today: true }, t("calendar.keyToday")),
                ]}
              />
            </div>
            {summary.count > 0 && (
              <div className="text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
                {t("incomes.calendar.summary", { arrived: formatCurrency(summary.arrived), total: `${summary.approximate ? "≈" : ""}${formatCurrency(summary.total)}` })}
              </div>
            )}
          </div>
          <button type="button" className={styles.calNav} onClick={() => step(1)} disabled={atEnd} aria-label={t("incomes.calendar.next")}>
            <FiChevronRight aria-hidden />
          </button>
        </div>

        <StepSlide at={month.getTime()} className={styles.calBox}>
          <div className={styles.calGrid} role="group" aria-label={`${f.monthName(month)} ${month.getFullYear()}`}>
            {weekdays.map((w, i) => (
              <div key={i} className={styles.calWeekday} aria-hidden>
                {w}
              </div>
            ))}
            {cells.map((date) => {
              const inside = date.getMonth() === month.getMonth();
              const dayMarks = inside ? (marks.get(`${date.getDate()}`) ?? []) : [];
              const isToday = isSameDay(date, now);
              const isSelected = !!selected && isSameDay(date, selected);
              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  disabled={!inside}
                  className={`${styles.calDay} ${inside ? dayTone({ ...dayLook(dayMarks), today: isToday, selected: isSelected }) : styles.calOutside}`}
                  onClick={() => setSelected(isSelected ? undefined : date)}
                  aria-pressed={isSelected}
                  aria-label={`${dayTitle.format(date)}${dayMarks.length ? ` · ${dayMarks.map((m) => `${name(m.status.incomeId)} ${markText(m)}`).join(", ")}` : ""}`}
                >
                  <span className={styles.calNum}>{date.getDate()}</span>
                  {dayMarks.slice(0, 2).map((mark) => (
                    <span key={`${mark.status.key}-${mark.kind}`} className={`${styles.mark} ${MARK_CLASS[mark.kind]}`}>
                      <span className={styles.markName}>{name(mark.status.incomeId)}</span>
                      {cellText(mark)}
                    </span>
                  ))}
                  {dayMarks.length > 2 && <span className={styles.mark}>+{dayMarks.length - 2}</span>}
                </button>
              );
            })}
          </div>
        </StepSlide>
      </div>

      {selected && (
        <div className={styles.dayPanel}>
          <div className="fw-semibold mb-2" style={{ fontSize: "var(--fs-lead)" }}>
            {dayTitle.format(selected)}
          </div>
          {selectedMarks.length === 0 ? (
            <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap">
              <span className="text-body-secondary" style={{ fontSize: "var(--fs-text)" }}>
                {t("incomes.calendar.emptyDay")}
              </span>
              <ActionButton intent="accent" size="sm" onClick={() => onNewOnDay(selected.getDate())}>
                {t("incomes.calendar.newOnDay", { day: selected.getDate() })}
              </ActionButton>
            </div>
          ) : (
            selectedMarks.map((mark) => {
              const income = incomes.get(mark.status.incomeId);
              if (!income) return null;
              const tag = statusTag(mark.status, t, f);
              return (
                <div key={`${mark.status.key}-${mark.kind}`} className={styles.fact}>
                  <div style={{ minWidth: 0 }}>
                    <div className="fw-semibold">{income.name}</div>
                    <div className="text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
                      {tag.text}
                      {isSettled(mark.status) && !mark.status.undated && !isSameDay(mark.status.arrival!.date, mark.status.expectedDate) && ` · ${t("incomes.calendar.itsDay", { date: f.weekdayDate.format(mark.status.expectedDate) })}`}
                    </div>
                    <div className="d-flex gap-3 mt-1" style={{ fontSize: "var(--fs-text)" }}>
                      <button type="button" className={styles.linkButton} onClick={() => onOpen(income)}>
                        {t("incomes.calendar.open")}
                      </button>
                    </div>
                  </div>
                  <div className="d-flex align-items-center gap-2">
                    <span className={styles.factAmount}>{markText(mark)}</span>
                    {mark.status.canArrive && mark.kind !== "expected" && mark.kind !== "arrived" && (
                      <ActionButton intent="confirm" size="sm" onClick={() => onArrive(income, mark.status)}>
                        <FiCheck className="me-1" aria-hidden />
                        {t("incomes.arrive")}
                      </ActionButton>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {wantsYou.length > 0 && (
        <div className="mt-3">
          <div className={styles.section}>
            <span className={`${styles.sectionTitle} ${styles.toneWaiting}`}>
              {t("incomes.calendar.wantsYou")} · {wantsYou.length}
            </span>
          </div>
          <div className={styles.lines}>
            {wantsYou.map((status) => {
              const income = incomes.get(status.incomeId);
              if (!income) return null;
              return (
                <div key={status.key} className={styles.lineWrap}>
                  <div className={styles.line}>
                    <button type="button" className={styles.lineButton} onClick={() => onOpen(income)}>
                      <span className={styles.lineMain}>
                        <span className={styles.lineName}>
                          {income.name} · {statusTag(status, t, f).text}
                        </span>
                        <span className={styles.lineSub}>{t("incomes.list.wasFor", { date: f.weekdayDate.format(status.expectedDate) })}</span>
                      </span>
                    </button>
                    <ActionButton intent="confirm" size="sm" className={styles.arriveButton} onClick={() => onArrive(income, status)}>
                      <FiCheck className="me-1" aria-hidden />
                      {t("incomes.arrive")}
                    </ActionButton>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {summary.items.length > 0 && (
        <div className={`${styles.lines} mt-3`}>
          {summary.items
            .filter((s) => !needsYou(s))
            .map((status) => {
              const income = incomes.get(status.incomeId);
              if (!income) return null;
              const settled = isSettled(status) && status.arrival;
              const sentence = settled
                ? status.undated
                  ? statusTag(status, t, f).text
                  : differenceInCalendarDays(status.arrival!.date, status.date) === 0
                  ? t("incomes.calendar.cameOnDay", { date: f.dayMonth.format(status.arrival!.date) })
                  : t("incomes.calendar.expectedCame", { expected: f.dayMonth.format(status.date), arrived: f.dayMonth.format(status.arrival!.date) }) +
                    (status.earlyDays ? `, ${t("incomes.status.early", { count: status.earlyDays })}` : "")
                : statusTag(status, t, f).text;
              return (
                <div key={status.key} className={styles.lineWrap}>
                  <div className={styles.line}>
                    <button type="button" className={styles.lineButton} onClick={() => onOpen(income)}>
                      <span className={styles.lineMain}>
                        <span className={styles.lineName}>{income.name}</span>
                        <span className={styles.lineSub}>{sentence}</span>
                      </span>
                      <span className={`${styles.lineAmount} ${settled ? styles.amountArrived : ""}`}>
                        {settled ? formatCurrency(status.arrival!.amount) : `${status.approximate ? "≈" : ""}${formatCurrency(status.expected)}`}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
