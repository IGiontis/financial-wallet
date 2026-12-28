import { useMemo, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle, FiCheckCircle, FiClock } from "react-icons/fi";

import { heroSubline, planPeriods, type PlannerPlan } from "../plannerUtils";
import { isPay } from "../payCycles";
import PlanMonthRows from "./PlanMonthRows";
import styles from "../css/PlannerPage.module.css";
import { dateFormat } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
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
 * The whole period: what you end with, on the day it is true, whether the running balance ever goes under zero, and
 * the subtraction that gives the figure. What the months add on their own is only a sentence that names what it leaves out.
 * The sheet behind the planner's tiles, which hold the horizon and the balance line.
 */
export function PeriodCard({ plan, soFarSince, scenario, formatCurrency, locale }: PeriodCardProps) {
  const { t } = useTranslation();
  const periods = useMemo(() => planPeriods(plan), [plan]);
  const shortDate = useMemo(() => dateFormat("dayShort", locale), [locale]);
  const dayDate = useMemo(() => dateFormat("weekdayDay", locale), [locale]);

  const verdict = VERDICT[plan.verdict];
  const line = heroSubline(plan);
  const subline =
    line.key === "planner.lowestPoint"
      ? t(line.key, { amount: formatCurrency(line.lowest), date: dayDate.format(line.lowestOn) })
      : t(line.key, { date: dayDate.format(line.date), name: line.name, amount: formatCurrency(line.lowest), lowDate: dayDate.format(line.lowestOn) });

  const salaries = plan.events.filter(isPay);
  const salaryTotal = round2(salaries.reduce((sum, e) => sum + e.amount, 0));
  const otherIncome = round2(plan.incomeTotal - salaryTotal);
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;

  // What went out, by the same groups as the levers below, empty ones left out.
  const outParts = [
    [t("planner.groupBills"), plan.billsTotal],
    [t("planner.groupGoals"), plan.goalsTotal],
    [t("debts.plannerGroup"), plan.debtsTotal],
    [t("planner.groupMine"), plan.budgetTotal],
  ].filter(([, amount]) => (amount as number) > 0) as [string, number][];

  return (
    <section aria-label={t("planner.wholePeriod")}>
      <div className="small text-body-secondary">
        {shortDate.format(plan.start)} – {dayDate.format(plan.end)}
      </div>

      <div className={styles.endLabel}>{t("planner.endWith")}</div>
      <div className="d-flex align-items-baseline column-gap-2 flex-wrap">
        <span className={styles.endFigure} style={{ color: plan.endingBalance < 0 ? "var(--color-expense-text)" : undefined }}>
          <RollingFigure>{formatCurrency(plan.endingBalance)}</RollingFigure>
        </span>
        <span className="small text-body-secondary">{t("planner.onDate", { date: dayDate.format(plan.end) })}</span>
      </div>
      <p className="small text-body-secondary mb-0">{t("planner.monthsLeave", { amount: signed(plan.net), have: formatCurrency(plan.openingBalance) })}</p>

      <div className={`${styles.periodVerdict} ${verdict.className}`}>
        <span className="d-inline-flex align-items-center gap-2 fw-semibold">
          <verdict.Icon size={15} aria-hidden />
          {t(verdict.key)}
        </span>
        <span className={styles.periodSubline}>{subline}</span>
      </div>

      {/* The subtraction behind the figure, quiet. */}
      <div className={styles.ledger}>
        <div className={styles.ledgerRow}>
          <span>{t(scenario ? "planner.scenarioIf" : "planner.openingBalance")}</span>
          <span className={styles.ledgerValue}><RollingFigure>{formatCurrency(plan.openingBalance)}</RollingFigure></span>
        </div>
        <div className={styles.ledgerRow}>
          <span>{salaries.length > 0 ? `${t("planner.moneyIn")} · ${t("planner.salaries", { count: salaries.length })}` : t("planner.moneyIn")}</span>
          <span className={styles.ledgerValue}><RollingFigure>{signed(plan.incomeTotal)}</RollingFigure></span>
        </div>
        {salaries.length > 0 && otherIncome > 0 && (
          <p className={styles.ledgerParts}>
            {t("planner.incomeSplit", { salary: formatCurrency(salaryTotal), other: formatCurrency(otherIncome) })}
          </p>
        )}
        <div className={styles.ledgerRow}>
          <span>{t("planner.moneyOut")}</span>
          <span className={styles.ledgerValue}><RollingFigure>{signed(-plan.outgoingTotal)}</RollingFigure></span>
        </div>
        {outParts.length > 0 && <p className={styles.ledgerParts}>{outParts.map(([name, amount]) => `${name} ${formatCurrency(amount)}`).join(" · ")}</p>}
        <div className={`${styles.ledgerRow} ${styles.ledgerEnd}`}>
          <span>{t("planner.endWith")}</span>
          <span className={styles.ledgerValue} style={{ color: plan.endingBalance < 0 ? "var(--color-expense-text)" : undefined }}>
            <RollingFigure>{formatCurrency(plan.endingBalance)}</RollingFigure>
          </span>
        </div>
      </div>

      <div className={`${styles.label} mt-4`}>{t("planner.flowTitle")}</div>
      <p className="small text-body-secondary mb-0">{t("planner.flowHint")}</p>
      <PlanMonthRows periods={periods} opening={plan.openingBalance} soFarSince={soFarSince} formatCurrency={formatCurrency} locale={locale} />
    </section>
  );
}

export default PeriodCard;
