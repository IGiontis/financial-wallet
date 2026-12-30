import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { monthForecast, salaryShare } from "../billsUtils";
import { dateFormat } from "../../../shared/utils/dates";
import { useSalaryIncome } from "../../incomes/useSalaryIncome";
import styles from "../css/BillsPage.module.css";
import { useToday } from "../../../shared/hooks/useToday";
import { round2 } from "../../../shared/utils/rounding";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/**
 * The monthly bills set against the pay they come out of: the salary typed on «Έσοδα», what it brings in a month, not an
 * average of past income.
 */
export function WhatBillsLeave({ bills, formatCurrency }: { bills: BillWithStatus[]; formatCurrency: (n: number) => string }) {
  const across = useGrow("across");
  const { t, i18n } = useTranslation();
  // The app's one day, as the page's own (`useToday`): at a new month, the new month's bills.
  const now = useToday();
  const { monthly: salary } = useSalaryIncome(now);

  // This month, not the twelve-month average: the pay arriving this month meets the bills falling in this month.
  const month = useMemo(() => monthForecast(bills, now, 0), [bills, now]);
  // What the month owes in full: still to pay, plus whatever has already gone.
  const monthlyBills = round2(month.total + month.prepaid);
  const approximate = month.variableCount > 0;
  // Short month with the year: Greek renders a lone long month in the genitive
  // ("Σεπτεμβρίου"), which reads as a fragment of a sentence rather than a label.
  const monthName = dateFormat("monthYearShort", i18n.resolvedLanguage ?? "en").format(month.monthStart);

  const share = salaryShare(salary, monthlyBills);

  if (!share) {
    return (
      <div className={`${styles.leaveBand} mb-4`}>
        <div className={styles.leaveSum}>{t("bills.setPayHint")}</div>
      </div>
    );
  }

  const overrun = share.left < 0;
  const owed = `${approximate ? "~" : ""}${formatCurrency(monthlyBills)}`;

  return (
    <div className={`${styles.leaveBand} mb-4`}>
      <div className="d-flex align-items-baseline justify-content-between gap-3 flex-wrap">
        <div>
          <div className={styles.statLabel} style={{ marginTop: 0 }}>
            {monthName}
          </div>
          <div className={styles.leaveSum} title={approximate ? t("bills.approximate") : undefined}>
            <strong><RollingFigure>{formatCurrency(salary)}</RollingFigure></strong> {t("bills.payLabel")} − <strong>{owed}</strong> {t("bills.billsLabel")}
          </div>
        </div>
        <div className={styles.leaveAmount} style={{ color: overrun ? "var(--color-expense-text)" : "var(--color-income-text)" }}>
          <RollingFigure>{formatCurrency(share.left)}</RollingFigure>
        </div>
      </div>

      <div ref={across} className={styles.leaveBar} role="img" aria-label={t("bills.whatBillsLeave")}>
        <div className={styles.leaveBarBills} style={{ width: `${Math.min(share.takenPct, 100)}%` }} />
        <div className={styles.leaveBarLeft} style={{ width: `${share.leftPct}%` }} />
      </div>

      <div className={styles.leaveLegend}>
        <span>
          <span className={styles.leaveDot} style={{ background: "var(--expense)" }} />
          {t("bills.billsTakePct", { pct: Math.round(share.takenPct) })}
        </span>
        <span>
          {overrun ? (
            <span style={{ color: "var(--color-expense-text)", fontWeight: 600 }}>{t("bills.overrunsPay", { amount: formatCurrency(Math.abs(share.left)) })}</span>
          ) : (
            <>
              <span className={styles.leaveDot} style={{ background: "var(--income)" }} />
              {t("bills.leftPct", { pct: Math.round(share.leftPct) })}
            </>
          )}
        </span>
      </div>
    </div>
  );
}
