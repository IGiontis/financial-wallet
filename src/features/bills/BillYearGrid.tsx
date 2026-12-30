import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { IconType } from "react-icons";
import { FiAlertCircle, FiCheck, FiClock } from "react-icons/fi";
import type { BillWithStatus } from "../../shared/types/IndexTypes";
import { billCoverage, billCoverageYears, supportsMonthStrip, type MonthCell, type MonthCellStatus } from "./billsUtils";
import { ActionButton } from "../../shared/buttons";
import { InfoLegend } from "../../shared/components/InfoLegend";
import { dayTone, type DayToneInput } from "../calendar/dayTone";
import { dayKey } from "../calendar/components/dayKey";
import styles from "./css/BillsPage.module.css";
import { dateFormat } from "../../shared/utils/dates";

interface BillYearGridProps {
  bill: BillWithStatus;
  now: Date;
  formatCurrency: (n: number) => string;
  /** A month that owes something — hand back the period it settles. Without the two, the months are only to look at. */
  onPay?: (cell: MonthCell) => void;
  /** A month already settled — hand back the payment behind it. */
  onOpenPayment?: (cell: MonthCell) => void;
}

/** Only the month a stretch begins in carries a mark; the rest are its tail. */
const STATUS_ICON: Partial<Record<MonthCellStatus, IconType>> = {
  paid: FiCheck,
  partial: FiCheck,
  overdue: FiAlertCircle,
  due: FiClock,
};

/** A month in the calendars' shared colours (`dayTone`). */
function monthLook(state: MonthCellStatus): DayToneInput {
  switch (state) {
    case "paid":
    case "partial":
      return { out: "done" };
    case "overdue":
      return { out: "todo", late: true };
    case "due":
      return { out: "todo" };
    case "future":
      return { out: "ahead" };
    case "paused":
      return { off: true };
    default:
      return {};
  }
}

/**
 * This year's payments, a square for each, with any earlier year that still owes; «Όλα τα χρόνια» opens every month the bill
 * covers, a year to a row. Colour is coverage, not due dates: a yearly bill paid in October runs paid through the following
 * September. Where they can be pressed, any square is a place to pay, so an old payment is filed by pressing its month.
 */
export function BillYearGrid({ bill, now, formatCurrency, onPay, onOpenPayment }: BillYearGridProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";

  const years = useMemo(() => billCoverageYears(bill, now), [bill, now]);
  const cells = useMemo(() => billCoverage(bill, years, now), [bill, years, now]);
  const [everyYear, setEveryYear] = useState(false);
  const thisYear = now.getFullYear();
  const pays = (cell: MonthCell) => cell.isPeriodStart || !!cell.installment;
  const owes = (cell: MonthCell) => (cell.installment ?? cell).status === "overdue";
  const near = years.filter((year) => cells.some((cell) => cell.year === year && pays(cell) && (year === thisYear || (year < thisYear && owes(cell)))));
  // Nothing falls in this year, as with a bill every two: all of them.
  const all = everyYear || near.length === 0;
  const shown = all ? years : near;

  const monthFmt = dateFormat("monthShort", lang);
  const dateFmt = dateFormat("day", lang);

  if (!supportsMonthStrip(bill)) return null;

  const renderCell = (cell: MonthCell) => {
    const name = monthFmt.format(new Date(cell.year, cell.month, 1));

    if (cell.status === "none") {
      return (
        <div key={cell.month} className={`${styles.monthCell} ${styles.monthCellEmpty}`} aria-hidden>
          {name}
        </div>
      );
    }

    // With instalments the mark belongs on the months money changes hands in,
    // not on the one the period happens to start in.
    const marked = cell.installment ? true : cell.isPeriodStart;
    // An instalment month shows "2/3" instead of an icon, so it needs none.
    const Icon = marked && !cell.installment ? STATUS_ICON[cell.status] : undefined;
    // An instalment square answers for itself, not for the stretch it sits in.
    const { status: state, amount: money = 0, dueDate } = cell.installment ?? cell;
    const settled = state === "paid";
    const day = settled && cell.payment ? cell.payment.paidDate : dueDate;
    const when = day ? dateFmt.format(day) : "";

    const press = settled ? onOpenPayment : onPay;
    const said = {
      className: `${styles.monthCell} ${dayTone(monthLook(state))} ${marked ? styles.monthCellStart : ""}`,
      title: `${name} ${cell.year} · ${when} · ${formatCurrency(money)}`,
      "aria-label": `${name} ${cell.year} — ${cell.installment ? t("bills.installmentOf", { index: cell.installment.index + 1, count: cell.installment.count }) + " — " : ""}${t(`bills.monthState_${state}`)} — ${formatCurrency(money)}`,
    };
    const face = (
      <>
        <span className={styles.monthCellName}>{name}</span>
        {cell.installment ? (
          <span className={styles.monthCellPart}>
            {cell.installment.index + 1}/{cell.installment.count}
          </span>
        ) : (
          <span className={styles.monthCellMark}>{Icon ? <Icon size={12} aria-hidden /> : null}</span>
        )}
      </>
    );
    return press ? (
      <button key={cell.month} type="button" onClick={() => press(cell)} {...said}>
        {face}
      </button>
    ) : (
      <div key={cell.month} role="img" {...said}>
        {face}
      </div>
    );
  };

  return (
    <div>
      <div className={styles.partHead}>
        <span className={styles.partTitle}>{shown.length === 1 ? shown[0] : t("bills.payByMonth")}</span>
        <span className="d-inline-flex align-items-center gap-2">
        {near.length > 0 && years.length > near.length && (
          <ActionButton intent="link" size="sm" className="p-0 text-decoration-none" aria-expanded={all} onClick={() => setEveryYear(!everyYear)}>
            {t(all ? "bills.thisYearOnly" : "bills.allYears")}
          </ActionButton>
        )}
        {all && (
        /* The key behind the ⓘ, each line drawn with the squares' own classes. */
        <InfoLegend
          title={t("calendar.keyTitle")}
          entries={[
            dayKey("due", { out: "todo" }, t("bills.monthState_due")),
            dayKey("overdue", { out: "todo", late: true }, t("bills.monthState_overdue")),
            dayKey("paid", { out: "done" }, t("bills.monthState_paid")),
            dayKey("future", { out: "ahead" }, t("bills.monthState_future")),
            dayKey("paused", { off: true }, t("bills.monthState_paused")),
          ]}
        >
          <p>{t("bills.coverageHint")}</p>
        </InfoLegend>
        )}
        </span>
      </div>

      {shown.map((year) => (
        <div key={year} className={styles.yearRow}>
          {shown.length > 1 && <div className={styles.yearLabel}>{year}</div>}
          <div className={styles.yearGrid}>{cells.filter((cell) => cell.year === year && (all || pays(cell))).map(renderCell)}</div>
        </div>
      ))}

    </div>
  );
}
