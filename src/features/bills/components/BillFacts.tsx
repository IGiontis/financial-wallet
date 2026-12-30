import { useMemo } from "react";
import { Badge } from "reactstrap";
import { useTranslation } from "react-i18next";
import { toneChip } from "../../../shared/utils/tone";
import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { billMonthStrip, billOverdue, billUrgency, cadenceTone, daysUntilDeadline, getFrequencyLabel, isInGracePeriod, paidThisPeriod, currentPause, type MonthChip } from "../billsUtils";
import { billPauseText, billStartText } from "../billStartText";
import { graceLeftText } from "../billGraceText";
import { dateFormat } from "../../../shared/utils/dates";
import { dayTone, type DayToneInput } from "../../calendar/dayTone";
import styles from "../css/BillsPage.module.css";

/**
 * Where the bill stands, counted against the deadline: one inside its grace window must not wear the red of one that has
 * lapsed.
 */
export function StatusChip({ bill, formatCurrency, now }: { bill: BillWithStatus; formatCurrency: (n: number) => string; now: Date }) {
  const { t, i18n } = useTranslation();
  const urgency = billUrgency(bill, now);

  // Anything overdue says so first, from whichever period it is. One payment late is how late it is; several are how many and
  // what they come to, the same figure the late tile adds up.
  const overdue = billOverdue(bill, now);
  if (overdue.count > 0) {
    return (
      <span className={styles.statusChip} style={toneChip("expense")}>
        {overdue.count > 1
          ? t("bills.chipOverdue", { count: overdue.count, amount: formatCurrency(overdue.total) })
          : t("bills.lateByDays", { count: Math.abs(daysUntilDeadline(bill, now) ?? 0) })}
      </span>
    );
  }

  // Not started yet: when it starts, rather than "due in 250 days".
  const starts = billStartText(bill, now, t, i18n.resolvedLanguage ?? "en");
  if (starts) {
    return <span className={`${styles.statusChip} ${styles.statusChipStart}`}>{starts}</span>;
  }

  // Measured in days, a paused bill reads "due in 170 days", which is true and
  // says nothing. What the reader needs is that it is off, and until when.
  const paused = billPauseText(bill, t, i18n.resolvedLanguage ?? "en");
  if (paused) {
    return currentPause(bill)?.state === "paused" ? (
      <span className={styles.statusChip} style={toneChip("goal")}>
        {paused}
      </span>
    ) : (
      <span className={`${styles.statusChip} text-body-secondary`} style={{ background: "var(--color-background-secondary)" }}>
        {paused}
      </span>
    );
  }

  if (urgency === "paid") {
    // Every instalment of the period added up; a period covered by a payment made ahead has none of its own, and says paid
    // instead.
    const paid = paidThisPeriod(bill);
    return (
      <span
        className={styles.statusChip}
        style={toneChip("income")}
        title={paid > 0 ? t("bills.chipPaidAmount", { amount: formatCurrency(paid) }) : undefined}
      >
        ✓ {paid > 0 ? formatCurrency(paid) : t("bills.paidRecently")}
      </span>
    );
  }

  // Nothing overdue, so this is this period's own deadline, still ahead.
  const days = daysUntilDeadline(bill, now);
  if (days === undefined) {
    return (
      <span className={styles.statusChip} style={toneChip("pending")}>
        {t("bills.unpaid")}
      </span>
    );
  }

  // Its day gone by, the grace days run: how many are left, not when it falls due.
  const grace = isInGracePeriod(bill, now);
  const label = grace ? graceLeftText(days, t) : days === 0 ? t("bills.dueToday") : t("bills.dueInDays", { count: days });

  return (
    // Soon or past its day in amber, later in the neutral chip — each a role pair (≥ 8:1); a
    // 15% mix with the bare colour as lettering measured around 4:1.
    <span className={styles.statusChip} style={urgency === "soon" || grace ? toneChip("goal") : urgency === "late" ? toneChip("expense") : { background: "var(--neutral-soft)", color: "var(--on-neutral-soft)" }}>
      {label}
    </span>
  );
}

/** How often it comes, as a coloured badge — the same colour for the same cadence everywhere. */
export function CadenceBadge({ bill }: { bill: BillWithStatus }) {
  const { t } = useTranslation();
  const freq = getFrequencyLabel(bill);
  const tone = cadenceTone(bill);
  return (
    <Badge pill color={`${tone}-subtle`} className={`text-${tone}-emphasis border border-${tone}-subtle ${styles.cadenceBadge}`}>
      {t(freq.key, { count: freq.count })}
    </Badge>
  );
}

/** "Usually €80–122" — what the amount is like; how often lives in the badge. */
export function BillSubtitle({ bill, formatCurrency }: { bill: BillWithStatus; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const range = bill.paidAmountRange;

  let amountNote: string;
  if (!bill.isVariableAmount) {
    amountNote = t("bills.fixedAmount");
  } else if (!range) {
    amountNote = t("bills.variesNoHistory");
  } else if (range.min === range.max) {
    amountNote = t("bills.usuallyOne", { amount: formatCurrency(range.min) });
  } else {
    amountNote = t("bills.usuallyRange", { min: formatCurrency(range.min), max: formatCurrency(range.max) });
  }

  return (
    <span className={styles.cardSubtitle}>
      {amountNote}
      {/* A part-paid year owes money now, which nothing else on the row says: the amount is one instalment and the strip shows
         the months as covered. */}
      {bill.installmentTotal > 1 && bill.installmentsPaid > 0 && !bill.isPaidThisPeriod && (
        <span className={styles.installmentNote}>
          {t("bills.installmentProgress", {
            paid: bill.installmentsPaid,
            count: bill.installmentTotal,
            amount: formatCurrency(bill.outstandingAmount),
          })}
        </span>
      )}
    </span>
  );
}

/* The calendars' shared colours (`dayTone`), as on the bill's year grid: red to pay, the amber dot when late, pale red
   struck through once paid, a dashed red edge for months to come, a dashed grey one for a month off. */
const chipLook = (status: MonthChip["status"]): DayToneInput =>
  status === "paid" ? { out: "done" } : status === "late" ? { out: "todo", late: true } : status === "due" ? { out: "todo" } : status === "future" ? { out: "ahead" } : status === "paused" ? { off: true } : {};

export function MonthStrip({ bill, now }: { bill: BillWithStatus; now: Date }) {
  const { t, i18n } = useTranslation();
  const monthFmt = dateFormat("monthShort", i18n.resolvedLanguage ?? "en");
  const chips = useMemo(() => billMonthStrip(bill, now), [bill, now]);

  const labelFor = (status: MonthChip["status"]) =>
    status === "paid" ? t("bills.monthPaid") : status === "paused" ? t("bills.monthPaused") : status === "late" ? t("bills.monthState_overdue") : status === "due" ? t("bills.monthDue") : status === "future" ? t("bills.monthFuture") : t("bills.monthEmpty");

  return (
    <div className={styles.monthStrip} onClick={(e) => e.stopPropagation()}>
      {chips.map((chip) => (
        <div
          key={chip.key}
          className={`${styles.monthChip} ${dayTone(chipLook(chip.status))} ${chip.status === "paused" ? styles.monthChipPaused : ""}`}
          title={`${monthFmt.format(chip.start)} — ${labelFor(chip.status)}`}
        >
          {monthFmt.format(chip.start)}
        </div>
      ))}
    </div>
  );
}

// The three figures worth comparing on a bill, on the list's «Αναλυτικό» rows.

/** One labelled figure in the card's stat row. */
export function Metric({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className={styles.metric}>
      <span className={styles.metricLabel}>{label}</span>
      <span className={styles.metricValue} style={color ? { color } : undefined}>
        {value}
      </span>
      <span className={styles.metricSub}>{sub ?? " "}</span>
    </div>
  );
}

/** «Ανενεργό» — the same words beside a switched-off bill's name in every view. */
export function OffTag() {
  const { t } = useTranslation();
  return <span className={styles.offTag}>{t("bills.offTag")}</span>;
}
