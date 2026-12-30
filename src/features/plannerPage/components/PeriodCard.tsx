import { useMemo, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { addYears } from "date-fns";
import { FiAlertTriangle, FiCheckCircle, FiClock } from "react-icons/fi";

import { planPeriods, type PlannerPlan } from "../plannerUtils";
import PlanMonthRows from "./PlanMonthRows";
import styles from "../css/PlannerPage.module.css";
import { amountWith, signedWith } from "../../../shared/charts/chartTheme";
import { dateFormat } from "../../../shared/utils/dates";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

const VERDICT = {
  ok: { className: styles.verdictOk, Icon: FiCheckCircle, key: "planner.verdictOk" },
  tight: { className: styles.verdictTight, Icon: FiClock, key: "planner.verdictTight" },
  short: { className: styles.verdictShort, Icon: FiAlertTriangle, key: "planner.verdictShort" },
} as const;

interface PeriodCardProps {
  plan: PlannerPlan;
  /** For the month under way (`PlanMonthRows`). */
  soFarSince?: ComponentProps<typeof PlanMonthRows>["soFarSince"];
  /** Counting from a figure of your own: the ledger's first line says so. */
  scenario: boolean;
  formatCurrency: (n: number) => string;
  locale: string;
}

/**
 * The whole period, as three answers: whether the balance goes under zero and when, the subtraction that gives what you end
 * with, and each month's part in it. Each figure once ([planner:period-words]).
 */
export function PeriodCard({ plan, soFarSince, scenario, formatCurrency, locale }: PeriodCardProps) {
  const { t } = useTranslation();
  const periods = useMemo(() => planPeriods(plan), [plan]);
  const amount = amountWith(formatCurrency);
  const signed = signedWith(formatCurrency);
  /** Past a year ahead the day alone could be of either year. */
  const day = (date: Date) => dateFormat(date < addYears(plan.start, 1) ? "dayShort" : "day", locale).format(date);

  const verdict = VERDICT[plan.verdict];

  return (
    <section aria-label={t("planner.wholePeriod")}>
      <p className="small text-body-secondary mb-2">
        {day(plan.start)} – {day(plan.end)}
      </p>

      <div className={`${styles.periodVerdict} ${verdict.className}`}>
        <p className={styles.periodVerdictTitle}>
          <verdict.Icon size={17} aria-hidden />
          {t(verdict.key)}
        </p>
        <dl className={styles.periodFacts}>
          {plan.breaksOn && (
            <>
              <dt>{t("planner.underFrom")}</dt>
              <dd>
                <strong>{day(plan.breaksOn)}</strong>
                {plan.breakingEvent && ` · ${plan.breakingEvent.label}`}
              </dd>
            </>
          )}
          <dt>{t("planner.dayLowest")}</dt>
          <dd>
            <strong style={{ color: plan.lowestBalance < 0 ? "var(--color-expense-text)" : undefined }}>{amount(plan.lowestBalance)}</strong> · {day(plan.lowestOn)}
          </dd>
        </dl>
      </div>

      <div className={styles.ledger}>
        <div className={styles.ledgerRow}>
          <span>{t(scenario ? "planner.scenarioIf" : "planner.tileHave")}</span>
          <span className={styles.ledgerValue}><RollingFigure>{amount(plan.openingBalance)}</RollingFigure></span>
        </div>
        <div className={styles.ledgerRow}>
          <span>{t("planner.moneyIn")}</span>
          <span className={styles.flowRowIncome}><RollingFigure>{signed(plan.incomeTotal)}</RollingFigure></span>
        </div>
        <div className={styles.ledgerRow}>
          <span>{t("planner.moneyOut")}</span>
          <span className={styles.flowRowExpense}><RollingFigure>{signed(-plan.outgoingTotal)}</RollingFigure></span>
        </div>
        <div className={`${styles.ledgerRow} ${styles.ledgerEnd}`}>
          <span>{t("planner.endWith")}</span>
          <span className={styles.endFigure} style={{ color: plan.endingBalance < 0 ? "var(--color-expense-text)" : undefined }}>
            <RollingFigure>{amount(plan.endingBalance)}</RollingFigure>
          </span>
        </div>
      </div>

      <PlanMonthRows periods={periods} soFarSince={soFarSince} formatCurrency={formatCurrency} locale={locale} />
    </section>
  );
}

export default PeriodCard;
