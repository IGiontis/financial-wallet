import { useTranslation } from "react-i18next";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";
import { OTHER_CATEGORY_ID } from "../../transactions/transactionInsights";
import { monthShares, type WaterfallStep } from "../analyticsUtils";
import styles from "./css/MonthShares.module.css";

interface Props {
  steps: WaterfallStep[];
  nameFor: (id: string) => string;
  iconFor: (id: string) => string;
  formatCurrency: (n: number) => string;
  /** Makes each category a button that asks for the records behind it. */
  onPick?: (id: string) => void;
}

/** What came in as one bar, shared out; under it the categories, largest first, each bar against the biggest. */
export default function MonthShares({ steps, nameFor, iconFor, formatCurrency, onPick }: Props) {
  const { t } = useTranslation();
  const whole = useGrow("across");
  const across = useGrow("across");
  const { shares, short } = monthShares(steps);
  const costs = steps.filter((step) => step.kind === "expense");
  const biggest = Math.max(...costs.map((step) => Math.abs(step.amount)), 0);

  return (
    <div className={styles.shares}>
      <div ref={whole} className={styles.whole} aria-hidden>
        {shares.map((share) => (
          <span key={share.kind} className={`${styles.part} ${styles[`kind_${share.kind}`]}`} style={{ flexGrow: share.amount }} />
        ))}
      </div>
      <dl className={styles.key}>
        {shares.map((share) => (
          <div key={share.kind} className={styles.keyItem}>
            <dt>
              <span className={`${styles.mark} ${styles[`kind_${share.kind}`]}`} aria-hidden />
              {t(`analytics.waterfall.share.${share.kind}`)}
            </dt>
            <dd>
              <RollingFigure>{`${share.percent}%`}</RollingFigure>
            </dd>
          </div>
        ))}
      </dl>
      {short > 0 && <p className={styles.short}>{t("analytics.waterfall.shortNote", { amount: formatCurrency(short) })}</p>}

      <div className={styles.rows}>
        {costs.map((step) => {
          const amount = Math.abs(step.amount);
          const Row = onPick ? "button" : "div";
          return (
            <Row key={step.id} className={`${styles.row} ${onPick ? styles.opens : ""}`} {...(onPick && { type: "button" as const, onClick: () => onPick(step.id) })}>
              <span className={styles.icon} aria-hidden>
                {step.id === OTHER_CATEGORY_ID ? "•••" : iconFor(step.id)}
              </span>
              <span className={styles.name}>{nameFor(step.id)}</span>
              <span className={styles.amount}>
                <RollingFigure>{formatCurrency(amount)}</RollingFigure>
              </span>
              <span className={styles.track}>
                <span ref={across} className={`${styles.fill} ${styles.kind_expense}`} style={{ width: biggest > 0 ? `${(amount / biggest) * 100}%` : "0%" }} />
              </span>
            </Row>
          );
        })}
      </div>
    </div>
  );
}
