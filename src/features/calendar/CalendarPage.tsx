import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { FiChevronRight, FiGitCommit, FiGrid } from "react-icons/fi";
import { startOfMonth } from "date-fns";
import { PageShell } from "../../shared/components/PageShell";
import { PageHeader } from "../../shared/components/PageHeader";
import { SectionTabs } from "../layout/SectionTabs";
import { Skeleton } from "../../shared/components/Skeletons";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { usePageLoad } from "../../shared/hooks/usePageLoad";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useCalendarSources } from "./useCalendarSources";
import { MoneyTimeline } from "./components/MoneyTimeline";
import { MonthCalendar } from "./components/MonthCalendar";
import { signedMoney } from "./signedMoney";
import { ViewSwitch } from "../../shared/components/ViewSwitch";
import { useLocalStorage } from "../../shared/hooks/useLocalStorage";
import { CALENDAR_KIND_ICON, calendarItems, groupByDay, monthTotals, shownNet, type CalendarDay, type CalendarItem, type CalendarKind } from "./calendarDays";
import { InfoLegend, type LegendEntry } from "../../shared/components/InfoLegend";
import { dayKey } from "./components/dayKey";
import styles from "./css/CalendarPage.module.css";
import { round2 } from "../../shared/utils/rounding";

// The calendar: the month on one screen, each day showing what comes in above
// and what goes out below. A tap on a day says what is on it.
//
// It fills the page rather than sitting in a card, and on a phone the same grid
// fits: seven columns of about 48px, an amount in each half of a day and the
// names left for the sheet a tap opens.

const KIND_PATH: Record<CalendarKind, string> = { bill: "/bills/pay", income: "/incomes/record", debt: "/debts", goal: "/goals" };

export default function CalendarPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format: formatCurrency } = useCurrencyConverter();

  const { sources, first, last, missing } = useCalendarSources();
  // The skeleton for a few seconds at most, then the page — see `usePageLoad`.
  const load = usePageLoad(missing);
  // Per device, as the other pages' views are: how one likes to read it.
  const [calendarView, setCalendarView] = useLocalStorage<"month" | "timeline">("calendar-view", "month");
  const { now } = sources;

  const [month, setMonth] = useState(() => startOfMonth(now));
  // The tapped day lives here, above the view switch: back from the timeline, it is still open.
  const [picked, setPicked] = useState<Date | null>(null);

  const items = useMemo(() => calendarItems(month, sources), [month, sources]);
  const days = useMemo(() => groupByDay(items), [items]);
  const totals = useMemo(() => monthTotals(items), [items]);

  // The header with the section's tabs, and the page's own view switch: the same in every state,
  // so loading only greys what is under them (R52).
  const header = (
    <PageHeader title={t("nav.calendarPlanned")} subtitle={t("calendar.scope")}>
      <SectionTabs section="calendar" />
    </PageHeader>
  );
  const views = (
    <ViewSwitch
      block
      className="mb-3"
      data-tour="calendar-views"
      label={t("calendar.viewLabel")}
      value={calendarView}
      onChange={setCalendarView}
      options={[
        { id: "month", label: t("calendar.viewMonth"), icon: FiGrid },
        { id: "timeline", label: t("calendar.viewTimeline"), icon: FiGitCommit },
      ]}
    />
  );

  if (load === "loading") {
    return (
      <PageShell className={styles.page}>
        {header}
        {views}
        <div aria-busy>
          {/* The month bar, then the grid of days (or the timeline's list). */}
          <Skeleton height={40} className="mb-3" style={{ borderRadius: "var(--radius-button)" }} />
          <Skeleton height={calendarView === "timeline" ? 320 : 420} style={{ borderRadius: "var(--radius-card)" }} />
        </div>
      </PageShell>
    );
  }
  // Still nothing after the skeleton's time: not an empty month, which nobody
  // has checked — a quiet line until the lists come.
  if (load === "waiting") {
    return (
      <PageShell className={styles.page}>
        {header}
        <PageWaiting />
      </PageShell>
    );
  }

  return (
    <PageShell className={styles.page}>
      {/* The header's row is the section's two calendars (owner, 2026-12-04); how
          this one is drawn — the month as a grid of days, or the same days as a
          tree — is the page's own choice, below the header. */}
      {header}
      {views}

      {calendarView === "timeline" ? (
        <MoneyTimeline side="all" sources={sources} first={first} last={last} formatCurrency={formatCurrency} locale={lang} />
      ) : (
        <MonthCalendar
          month={month}
          onMonthChange={setMonth}
          now={now}
          first={first}
          last={last}
          data-tour="calendar-grid"
          picked={picked}
          onPick={setPicked}
          // The page's own title is the h1 now (`PageHeader`), so the month is an h2.
          titleAs="h2"
          // What it is drawn from is said once, in the header's line; what is left
          // here is the key to the colours, behind the ⓘ.
          scope={
            <InfoLegend title={t("calendar.keyTitle")} entries={calendarKey(t)}>
              <p>{t("calendar.keySign")}</p>
            </InfoLegend>
          }
          totals={{
            in: totals.in,
            out: totals.out,
            inSub: t("calendar.cameOf", { amount: formatCurrency(totals.inDone) }),
            outSub: t("calendar.paidOf", { amount: formatCurrency(totals.outDone) }),
          }}
          dayOf={(date) => {
            const day = days.get(date.getDate());
            if (!day) return undefined;
            return {
              look: daySides(day),
              net: netOf(day),
              spoken: day.items.map((i) => `${i.label} ${i.direction === "in" ? "+" : "−"}${formatCurrency(i.amount)}`).join(", "),
            };
          }}
          renderDay={(date, inDialog) => {
            const day = days.get(date.getDate());
            return day ? <DayList day={day} formatCurrency={formatCurrency} still={inDialog} /> : null;
          }}
          emptyDay={t("calendar.emptyDay")}
        />
      )}
    </PageShell>
  );
}

/** The figure in a cell: what is still to happen, in less out — see `shownNet`. */
const netOf = (day: CalendarDay) => shownNet(day);

/**
 * What is on a day, in the calendars' shared colour language (`dayTone`):
 * green for money in, red for money out, a diagonal when a day has both — and
 * each side pale once everything on it has happened, whatever the other side
 * is doing. All of it done is struck through; anything late carries the dot.
 */
function daySides(day: CalendarDay) {
  return {
    in: day.in ? (day.in.allDone ? "done" : "todo") : undefined,
    out: day.out ? (day.out.allDone ? "done" : "todo") : undefined,
    late: day.items.some((i) => i.state === "late"),
  } as const;
}

/** The colours explained, in the order they are met — each drawn with the classes a day itself uses. */
const calendarKey = (t: TFunction): LegendEntry[] => [
  dayKey("in", { in: "todo" }, t("calendar.keyIn")),
  dayKey("inDone", { in: "done" }, t("calendar.keyInDone")),
  dayKey("out", { out: "todo" }, t("calendar.keyOut")),
  dayKey("outDone", { out: "done" }, t("calendar.keyOutDone")),
  dayKey("both", { in: "todo", out: "todo" }, t("calendar.keyBoth")),
  dayKey("allDone", { in: "done", out: "done" }, t("calendar.keyAllDone")),
  dayKey("late", { late: true }, t("calendar.keyLate")),
  dayKey("today", { today: true }, t("calendar.keyToday")),
];

const netOfItems = (items: CalendarItem[]) => round2(items.reduce((sum, i) => sum + (i.direction === "in" ? i.amount : -i.amount), 0));

/**
 * A day's list, in two parts: what is still to pay or to come, and what has
 * already happened — the part that needs doing is never searched for among the
 * part that is done. Each part with what it nets to, and the day's whole below.
 * Under the month (phone) a row leads to its page; in the dialog it only shows.
 */
function DayList({ day, formatCurrency, still }: { day: CalendarDay; formatCurrency: (n: number) => string; still: boolean }) {
  const { t } = useTranslation();
  const sections = [
    { key: "unpaid", items: day.items.filter((i) => i.state !== "done") },
    { key: "paid", items: day.items.filter((i) => i.state === "done") },
  ].filter((section) => section.items.length > 0);
  const whole = netOfItems(day.items);

  return (
    <>
      {sections.map((section) => (
        <div key={section.key} className="mb-3">
          <div className={`${styles.sheetHead} ${section.key === "paid" ? styles.sheetHeadPaid : ""}`}>
            <span>{t(section.key === "paid" ? "calendar.groupPaid" : "calendar.groupUnpaid")}</span>
            <span>{signedMoney(netOfItems(section.items), formatCurrency)}</span>
          </div>
          <ul className={`${styles.sheetList} ${section.key === "paid" ? styles.sheetListPaid : ""}`}>
            {section.items.map((item) => {
              const row = (
                <>
                  <span className={styles.sheetIcon} aria-hidden>
                    {CALENDAR_KIND_ICON[item.kind]}
                  </span>
                  <span className={styles.sheetMain}>
                    <span className={styles.sheetName}>{item.label}</span>
                    <span className={`${styles.sheetState} ${styles[`state_${item.state}`]}`}>{t(`calendar.state.${item.kind}.${item.state}`)}</span>
                  </span>
                  <span className={`${styles.sheetAmount} ${item.direction === "in" ? styles.amountIn : styles.amountOut}`}>
                    {item.direction === "in" ? "+" : "−"}
                    {item.approximate ? "≈" : ""}
                    {formatCurrency(item.amount)}
                  </span>
                </>
              );
              return (
                <li key={item.id}>
                  {still ? (
                    <div className={styles.sheetItem}>{row}</div>
                  ) : (
                    <Link to={KIND_PATH[item.kind]} className={styles.sheetItem}>
                      {row}
                      <FiChevronRight size={15} aria-hidden className={styles.sheetGo} />
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {sections.length > 1 && (
        <div className={styles.sheetNet}>
          <span>{t("calendar.net")}</span>
          <strong style={{ color: whole < 0 ? "var(--color-expense-text)" : "var(--color-income-text)" }}>{signedMoney(whole, formatCurrency)}</strong>
        </div>
      )}
    </>
  );
}
