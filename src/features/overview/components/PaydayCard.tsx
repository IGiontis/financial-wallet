import type { ReactNode, Ref } from "react";
import { Card, CardBody } from "reactstrap";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { FiCheckCircle, FiXCircle } from "react-icons/fi";
import { HeroCard, HeroNote } from "../../../shared/components/HeroCard";
import { Skeleton } from "../../../shared/components/Skeletons";
import type { PaydayOutlook } from "../overviewTabs";
import { OUTGOING_COLOURS } from "./paydayParts";
import { PaydayPath } from "./PaydayPath";
import styles from "../pages/css/OverviewPage.module.css";
import { dateFormat, startOfDay, type DateFormat } from "../../../shared/utils/dates";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

type Money = (n: number) => string;


/**
 * The line beside "what is left": which evening it is, and why that one. The figure is the balance at the end of the day
 * *before* pay day, so it is dated that day, not the pay day, when the pay has landed.
 */
function whenLeft(t: TFunction, outlook: PaydayOutlook, now: Date, locale: string): string {
  const dayDate = dateFormat("weekdayDay", locale);
  const prefix = outlook.left >= 0 ? "left" : "short";
  if (!outlook.known) return t(`overview.${prefix}MonthEnd`, { day: dayDate.format(outlook.date) });
  // Pay held on today — late, or due today — has no evening before it: what
  // is left is the money there is now.
  if (startOfDay(outlook.date).getTime() <= startOfDay(now).getTime()) return t(`overview.${prefix}Today`);
  const eve = new Date(outlook.date.getFullYear(), outlook.date.getMonth(), outlook.date.getDate() - 1);
  return t(`overview.${prefix}BeforePay`, { day: dayDate.format(eve), payday: dayDate.format(outlook.date) });
}

/**
 * "Do you make it to pay day?": the verdict, what is left, and the bar that turns the one figure into the other. The
 * figure is plain unless below zero: green is kept for the good news, "you make it".
 */
export function PaydayAnswer({ outlook, now, formatCurrency, locale }: { outlook: PaydayOutlook; now: Date; formatCurrency: Money; locale: string }) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const dayDate = dateFormat("weekdayDay", locale);

  const makesIt = outlook.lowest >= 0;
  const out = outlook.bills + outlook.commitments + outlook.lines;
  const have = outlook.start + outlook.incoming;
  // The bar's whole is everything there is to spend through the window; the
  // parts are what goes, and what stays.
  const whole = Math.max(have, out + Math.max(outlook.left, 0), 0.01);
  const parts = [
    { key: "bills", amount: outlook.bills, label: t("overview.partBills", { amount: formatCurrency(outlook.bills) }), colour: OUTGOING_COLOURS.bills },
    { key: "commitments", amount: outlook.commitments, label: t("overview.partCommitments", { amount: formatCurrency(outlook.commitments) }), colour: OUTGOING_COLOURS.commitments },
    { key: "lines", amount: outlook.lines, label: t("overview.partMine", { amount: formatCurrency(outlook.lines) }), colour: OUTGOING_COLOURS.lines },
  ].filter((part) => part.amount > 0);

  return (
    <>
      <span className="d-inline-flex align-items-center gap-2 fw-semibold" style={{ color: makesIt ? "var(--color-income-text)" : "var(--color-expense-text)" }}>
        {makesIt ? <FiCheckCircle size={17} aria-hidden /> : <FiXCircle size={17} aria-hidden />}
        {t(makesIt ? (outlook.known ? "overview.verdictOk" : "overview.verdictOkMonth") : outlook.known ? "overview.verdictShort" : "overview.verdictShortMonth")}
      </span>

      <div className="d-flex align-items-baseline column-gap-2 flex-wrap mt-1">
        <span className={styles.heroLeft} style={{ color: outlook.left < 0 ? "var(--color-expense-text)" : undefined }}>
          <RollingFigure>{formatCurrency(outlook.left)}</RollingFigure>
        </span>
        <span className="small text-body-secondary">{whenLeft(t, outlook, now, locale)}</span>
      </div>

      {makesIt ? (
        <>
          <div ref={across} className={styles.heroBar} aria-hidden>
            {parts.map((part) => (
              <span key={part.key} style={{ width: `${(part.amount / whole) * 100}%`, background: part.colour }} />
            ))}
            <span style={{ width: `${(Math.max(outlook.left, 0) / whole) * 100}%`, background: OUTGOING_COLOURS.left }} />
          </div>
          <ul className={styles.heroLegend}>
            {parts.map((part) => (
              <li key={part.key}>
                <span className={styles.spendKey} style={{ background: part.colour }} aria-hidden />
                {part.label}
              </li>
            ))}
            {outlook.incoming > 0 && <li>{t("overview.partIncoming", { amount: formatCurrency(outlook.incoming) })}</li>}
            <li>
              <span className={styles.spendKey} style={{ background: OUTGOING_COLOURS.left }} aria-hidden />
              {t("overview.partLeft", { amount: formatCurrency(outlook.left), perDay: formatCurrency(outlook.perDay) })}
            </li>
          </ul>
        </>
      ) : (
        <ShortSum outlook={outlook} formatCurrency={formatCurrency} dayDate={dayDate} />
      )}

      {/* The money day by day to pay day: where it dips, and the pay landing. */}
      <PaydayPath path={outlook.path} formatCurrency={formatCurrency} dayDate={dayDate} />
    </>
  );
}

/** Not making it, as a receipt: what there is, what comes, what goes, each named, and the last line is the figure above. */
function ShortSum({ outlook, formatCurrency, dayDate }: { outlook: PaydayOutlook; formatCurrency: Money; dayDate: DateFormat }) {
  const { t } = useTranslation();
  type Row = { key: string; sign: "" | "+" | "−"; label: string; amount: number };
  const rows = (
    [
    { key: "start", sign: "", label: t("overview.sumHave"), amount: outlook.start },
    { key: "incoming", sign: "+", label: t("overview.sumIncoming"), amount: outlook.incoming },
    { key: "bills", sign: "−", label: t("overview.sumBills"), amount: outlook.bills },
    { key: "commitments", sign: "−", label: t("overview.sumCommitments"), amount: outlook.commitments },
    { key: "lines", sign: "−", label: t("overview.sumLines"), amount: outlook.lines },
    ] satisfies Row[]
  ).filter((row) => row.key === "start" || row.amount > 0);

  return (
    <>
      <dl className={styles.sum}>
        {rows.map((row) => (
          <div key={row.key} className={styles.sumRow}>
            <dt>
              <span className={styles.sumSign} aria-hidden>
                {row.sign}
              </span>
              {row.label}
            </dt>
            <dd><RollingFigure>{formatCurrency(row.amount)}</RollingFigure></dd>
          </div>
        ))}
        <div className={`${styles.sumRow} ${styles.sumTotal}`}>
          <dt>
            <span className={styles.sumSign} aria-hidden>
              =
            </span>
            {t("overview.sumLeft")}
          </dt>
          <dd style={{ color: outlook.left < 0 ? "var(--color-expense-text)" : undefined }}><RollingFigure>{formatCurrency(outlook.left)}</RollingFigure></dd>
        </div>
      </dl>
      {outlook.breaksOn && (
        <p className="small text-body-secondary mb-0 mt-2">
          {outlook.breaksAt
            ? t("overview.breaksFromAt", { date: dayDate.format(outlook.breaksOn), name: outlook.breaksAt })
            : t("overview.breaksFrom", { date: dayDate.format(outlook.breaksOn) })}
        </p>
      )}
    </>
  );
}

/**
 * The money there is now, and whether it lasts until pay day: one card on the Overview and the Planner, both reading the
 * same `paydayOutlook`, so the two cannot disagree. Each page fills the slots around it.
 */
export function PaydayCard({
  label,
  figure,
  figureSlot,
  origin,
  top,
  action,
  between,
  footer,
  outlook,
  now,
  isLoading = false,
  formatCurrency,
  locale,
  className,
  cardRef,
  split = false,
  around,
}: {
  label: ReactNode;
  figure: number;
  /** In place of the printed figure: the Planner's "what if I had…" box. */
  figureSlot?: ReactNode;
  origin?: ReactNode;
  /** Above everything, on a line of its own. */
  top?: ReactNode;
  /** Beside the label, on the right. */
  action?: ReactNode;
  /** Between the figure and the answer: whatever changes what the figure holds. */
  between?: ReactNode;
  /** After the answer. */
  footer?: ReactNode;
  outlook: PaydayOutlook;
  now: Date;
  isLoading?: boolean;
  formatCurrency: Money;
  locale: string;
  className?: string;
  cardRef?: Ref<HTMLDivElement>;
  /** Two cards side by side from `lg` up, one over the other below it. The Planner's sheet has no width for it. */
  split?: boolean;
  /** Split only: more cards in the two columns, under the money's and over and under the answer's. */
  around?: { underMoney: ReactNode; overAnswer: ReactNode; underAnswer: ReactNode };
}) {
  const money = (
    <>
      {top}
      {/* The action shares the label's line, not the figure's, which it would squeeze onto two lines on a phone. */}
      <div className={`stat-head ${styles.heroHead} d-flex flex-wrap justify-content-between align-items-center column-gap-3 row-gap-2`}>
        <p className={styles.heroLabel}>{label}</p>
        {action}
      </div>
      {figureSlot ??
        (isLoading ? (
          <Skeleton height={38} width={180} style={{ marginBottom: 4 }} />
        ) : (
          <p className={styles.heroFigure} style={{ color: figure < 0 ? "var(--color-expense-text)" : undefined }}>
            <RollingFigure>{formatCurrency(figure)}</RollingFigure>
          </p>
        ))}
      {origin !== undefined && <p className="text-body-secondary mb-0 small">{isLoading ? <Skeleton width={200} /> : origin}</p>}

      {between}
    </>
  );
  const answer = (
    <>
      <PaydayAnswer outlook={outlook} now={now} formatCurrency={formatCurrency} locale={locale} />
      {footer}
    </>
  );

  if (split) {
    return (
      <div ref={cardRef} className={`row g-3 mb-3 ${className ?? ""}`}>
        <div className="col-12 col-lg-5 d-flex flex-column gap-3">
          {/* The demo's tour points at these two (see `demo/guidedTour`); only the Overview splits. */}
          <HeroCard
            className={`${around ? "" : "flex-grow-1"} ${styles.heroMoney}`}
            data-tour="overview-money"
            label={label}
            action={action}
            value={isLoading ? <Skeleton width={180} /> : formatCurrency(figure)}
          >
            {origin !== undefined && <HeroNote>{isLoading ? <Skeleton width={200} /> : origin}</HeroNote>}
            {between}
          </HeroCard>
          {around?.underMoney}
        </div>
        <div className="col-12 col-lg-7 d-flex flex-column gap-3">
          {around?.overAnswer}
          <Card className={`mb-0 ${around ? "" : "flex-grow-1"}`} data-tour="overview-payday">
            <CardBody className="p-3 p-sm-4">{isLoading ? <Skeleton height={60} /> : answer}</CardBody>
          </Card>
          {around?.underAnswer}
        </div>
      </div>
    );
  }

  return (
    <div ref={cardRef}>
      <Card className={`mb-3 ${className ?? ""}`}>
        <CardBody className="p-3 p-sm-4">
          {money}
          {!isLoading && <div className={styles.heroVerdict}>{answer}</div>}
        </CardBody>
      </Card>
    </div>
  );
}

export default PaydayCard;
