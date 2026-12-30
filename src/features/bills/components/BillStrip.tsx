import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiAlertCircle, FiAlertTriangle, FiCheck } from "react-icons/fi";
import type { BillWithStatus, Category } from "../../../shared/types/IndexTypes";
import { expectedAmount, isInGracePeriod, supportsMonthStrip, getIntervalCount, monthlyEquivalent } from "../billsUtils";
import { forPeriods, paidThroughLabel } from "../billPeriodText";
import { dateFormat } from "../../../shared/utils/dates";
import styles from "../css/BillsPage.module.css";
import { ROW_PENDING, usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import type { Density } from "../../../shared/hooks/useDensity";
import { lineStatus, stripCards, type StripCard, type StripLine, type StripLineKind, type StripLineStatus, type StripSection } from "../billStrip";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { OffTag, StatusChip, CadenceBadge, BillSubtitle, Metric, MonthStrip } from "./BillFacts";
import { deadlineFact } from "../billDeadline";

// One card per bill. The head (icon, name, figure) is the same at every density; inside, one line per date, and a late bill
// lists every unpaid period, so none hides. «Κανονικό» adds the foot band; «Αναλυτικό» puts the three figures and the six
// months in it. Which dates and which figures: `billStrip.ts`.

const STRIP_LINE_KEYS: Record<StripLineKind, string> = {
  unpaid: "bills.stripUnpaid",
  paid: "bills.stripPaid",
  next: "bills.stripNext",
  waiting: "bills.stripWaiting",
  starts: "bills.stripStarts",
  stopped: "bills.stripStopped",
  resumes: "bills.stripResumes",
  lastPaid: "bills.stripLastPaidOn",
};

/** The line's status icon — the chips' meanings and tones, never colour alone (each has its label). */
const STRIP_STATUS_ICONS: Record<StripLineStatus, { label: string; tone: string }> = {
  paid: { label: "bills.stripPaid", tone: styles.stripIconPaid },
  due: { label: "bills.stripInTime", tone: styles.stripIconDue },
  late: { label: "bills.stripLate", tone: styles.stripIconLate },
};

/** One dated line: the day block, what it is and its figure, and its status icon. */
function StripLineRow({ line, formatCurrency, locale }: { line: StripLine; formatCurrency: (n: number) => string; locale: string }) {
  const { t } = useTranslation();
  const status = lineStatus(line);
  return (
    <div className={styles.stripRow}>
      <span className={`${styles.stripDay} ${line.late ? styles.stripDayLate : line.until ? styles.stripDayWaiting : ""}`} title={line.date ? dateFormat("dayShort", locale).format(line.date) : undefined}>
        <span className={styles.stripDayNum}>{line.date ? dateFormat("dayNumber", locale).format(line.date) : "—"}</span>
        {line.date && <span className={styles.stripDayMonth}>{dateFormat("monthShort", locale).format(line.date)}</span>}
      </span>
      <span className={`${styles.stripLineText} ${line.late ? styles.stripLineLate : line.until ? styles.stripLineWaiting : ""}`}>
        {line.date ? t(STRIP_LINE_KEYS[line.kind]) : t("bills.stripNoDate")}
        {line.amount !== undefined && (
          <span className={styles.stripLineAmount}>
            {" · "}
            {line.approx ? "~" : ""}
            <RollingFigure>{formatCurrency(line.amount)}</RollingFigure>
          </span>
        )}
        {line.until && <span className={styles.stripUntil}>{t("bills.payableUntil", { date: dateFormat("dayShort", locale).format(line.until) })}</span>}
      </span>
      {status && (
        <span className={`${styles.stripIcon} ${STRIP_STATUS_ICONS[status].tone}`} role="img" aria-label={t(STRIP_STATUS_ICONS[status].label)} title={t(STRIP_STATUS_ICONS[status].label)} data-status={status}>
          {status === "paid" ? <FiCheck aria-hidden /> : status === "late" ? <FiAlertTriangle aria-hidden /> : <FiAlertCircle aria-hidden />}
        </span>
      )}
    </div>
  );
}

/**
 * One block of the «Κανονικό» foot: a word, the square date block, and the figure under the word. A bill with no such day
 * shows «—» in a plain dashed block, never the green of a payment that did not happen.
 */
function BillFootDay({
  word,
  date,
  amount,
  approx,
  tone,
  note,
  paidFor,
  locale,
  formatCurrency,
}: {
  word: string;
  date?: Date;
  amount?: number;
  /** A variable bill's estimate, printed with «~». */
  approx?: boolean;
  /** The block's look while there IS a day: paid green behind, dashed ahead. */
  tone: string;
  /** What stands in for the figure when there is no day. */
  note: string;
  /** What the figure paid for, when that was many periods: «για 12 μήνες». */
  paidFor?: string;
  locale: string;
  formatCurrency: (n: number) => string;
}) {
  return (
    <div className={styles.footBlock}>
      <span className={`${styles.stripDay} ${date ? tone : styles.footDayNone}`} title={date ? dateFormat("dayShort", locale).format(date) : undefined}>
        <span className={styles.stripDayNum}>{date ? dateFormat("dayNumber", locale).format(date) : "—"}</span>
        {date && <span className={styles.stripDayMonth}>{dateFormat("monthShort", locale).format(date)}</span>}
      </span>
      <span className={styles.footText}>
        <span className={styles.footWord}>{word}</span>
        <span className={styles.footFigure}>{date && amount !== undefined ? `${approx ? "~" : ""}${formatCurrency(amount)}` : note}</span>
        {date && paidFor && <span className={styles.footWord}>{paidFor}</span>}
      </span>
    </div>
  );
}

function BillStripCard({
  card,
  paid,
  density,
  formatCurrency,
  icon,
  onOpenDetails,
  now,
  flash,
  busy,
}: {
  card: StripCard;
  /** In «Πληρωμένα»: the card on a soft green ground. */
  paid: boolean;
  density: Density;
  formatCurrency: (n: number) => string;
  /** The category's icon, in the head at every density. */
  icon?: string;
  onOpenDetails: (b: BillWithStatus) => void;
  now: Date;
  flash: string;
  /** A write on its way: faded, opens nothing until it lands. */
  busy: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? "en";
  const { bill } = card;
  const dateFmt = dateFormat("dayShort", locale);
  const lastPayment = bill.payments[0];
  const lastPaid = lastPayment?.amount;
  const lastPaidFor = lastPayment?.together && lastPayment.covers ? forPeriods(bill, 1 + lastPayment.covers.length, t) : undefined;
  // A year that is not this one is said: «25 Ιαν» alone reads as next month.
  const nextYear = bill.nextDueDate && bill.paidThrough && bill.nextDueDate.getFullYear() !== now.getFullYear() ? ` · ${bill.nextDueDate.getFullYear()}` : "";
  const open = () => {
    if (!busy) onOpenDetails(bill);
  };
  const variable = bill.isVariableAmount && bill.paidAmountRange;
  const waiting = isInGracePeriod(bill, now);

  return (
    <div
      role="button"
      tabIndex={busy ? -1 : 0}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      className={`${styles.stripCard} ${paid ? styles.stripCardPaid : ""} ${!bill.isActive ? styles.billOff : ""} ${busy ? ROW_PENDING : ""} ${flash}`}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
    >
      <div className={styles.stripCardHead}>
        <span className={styles.stripName}>
          {icon && <span aria-hidden>{icon} </span>}
          {bill.name}
          {!bill.isActive && <OffTag />}
        </span>
        <span className={`${styles.stripAmount} ${card.late ? styles.stripAmountLate : ""}`}>
          {card.approx ? "~" : ""}
          <RollingFigure>{formatCurrency(card.amount)}</RollingFigure>
        </span>
      </div>

      <div className={styles.stripRows}>
        {card.lines.map((line, i) => (
          <StripLineRow key={line.date?.getTime() ?? i} line={line} formatCurrency={formatCurrency} locale={locale} />
        ))}
      </div>

      {density !== "simple" && (
        <div className={styles.stripMain}>
          {/* Status first, then cadence, from the left edge, as on every list of bills. */}
          <span className={styles.stripTags}>
            <StatusChip bill={bill} formatCurrency={formatCurrency} now={now} />
            <CadenceBadge bill={bill} />
            {variable && <BillSubtitle bill={bill} formatCurrency={formatCurrency} />}
            {bill.paidThrough && <span className={styles.aheadChip}>✓ {t("bills.ahead.paidThrough", { until: paidThroughLabel(bill.frequency, bill.paidThrough, locale) })}</span>}
          </span>
          {/* The payment before this one and the one coming. The card's head never changes with the density, this is the foot
             (`.claude/rules/ui.md` 10); «Αναλυτικό» says the same in its three figures. */}
          {density === "normal" && (
            <div className={styles.stripFoot}>
              <BillFootDay
                word={t("bills.stripPrevious")}
                date={bill.lastPaidDate}
                amount={lastPaid}
                tone={styles.footDayPrev}
                note={t("bills.neverPaid")}
                paidFor={lastPaidFor}
                locale={locale}
                formatCurrency={formatCurrency}
              />
              <BillFootDay
                word={waiting ? t("bills.stripWaiting") : `${t("bills.stripNext")}${nextYear}`}
                date={bill.nextDueDate}
                amount={expectedAmount(bill)}
                approx={bill.isVariableAmount}
                tone={styles.footDayNext}
                note={t("bills.stripNoDate")}
                locale={locale}
                formatCurrency={formatCurrency}
              />
            </div>
          )}
          {density === "detailed" && (
            <div className={styles.stripMore}>
              <div className={styles.cardMetrics}>
                <Metric label={t("bills.colLastPaid")} value={lastPaid !== undefined ? formatCurrency(lastPaid) : "—"} sub={bill.lastPaidDate ? [dateFmt.format(bill.lastPaidDate), lastPaidFor].filter(Boolean).join(", ") : t("bills.neverPaid")} />
                <Metric
                  label={t("bills.colEachTime")}
                  value={`${bill.isVariableAmount ? "~" : ""}${formatCurrency(expectedAmount(bill))}`}
                  sub={
                    bill.frequency === "monthly" && getIntervalCount(bill) === 1
                      ? t("bills.perMonthShort")
                      : t("bills.monthlyShare", { amount: formatCurrency(monthlyEquivalent(bill, expectedAmount(bill))) })
                  }
                />
                {(() => {
                  const fact = deadlineFact(bill, t, locale, now);
                  return <Metric label={fact.label} value={fact.value} color={fact.color} />;
                })()}
              </div>
              {/* Weekly is the one cadence a strip of calendar months can't draw. */}
              {supportsMonthStrip(bill) && <MonthStrip bill={bill} now={now} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** One section of the list: a card per bill, earliest date first, two side by side where there is room. */
export function BillStrip({
  bills,
  section,
  density,
  formatCurrency,
  categoryFor,
  onOpenDetails,
  now,
  flash,
}: {
  bills: BillWithStatus[];
  section: StripSection;
  density: Density;
  formatCurrency: (n: number) => string;
  categoryFor: (id: string) => Category | undefined;
  onOpenDetails: (b: BillWithStatus) => void;
  now: Date;
  flash: (id: string) => string;
}) {
  const { busy } = usePendingRecords();
  const cards = useMemo(() => stripCards(bills, section, now), [bills, section, now]);

  return (
    <div className={styles.stripCards}>
      {cards.map((card) => (
        <BillStripCard
          key={card.bill.id}
          card={card}
          paid={section === "settled" && !card.late}
          density={density}
          formatCurrency={formatCurrency}
          icon={categoryFor(card.bill.categoryId)?.icon}
          onOpenDetails={onOpenDetails}
          now={now}
          flash={flash(card.bill.id)}
          busy={busy("bills", card.bill.id)}
        />
      ))}
    </div>
  );
}
