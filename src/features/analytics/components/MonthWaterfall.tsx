import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import styles from "./css/Waterfall.module.css";
import { stepTakes, type WaterfallStep } from "../analyticsUtils";
import { amountWith } from "./chartTheme";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/**
 * The `spendingWaterfall` steps, all on one scale. Rows of plain elements, not a column chart: category names on a
 * shared horizontal axis collide past four or five of them.
 */
export default function MonthWaterfall({ steps, nameFor, formatCurrency, compact, onPick }: { steps: WaterfallStep[]; nameFor: (id: string) => string; formatCurrency: (n: number) => string; compact?: boolean; /** Makes each category's row a button that asks for the records behind it. */ onPick?: (id: string) => void }) {
  const { t } = useTranslation();
  const across = useGrow("across");

  const rows = useMemo(() => {
    // Scaled to the largest figure on show, so income sets the full width and
    // everything else is read against it.
    const peak = Math.max(...steps.map((s) => Math.max(Math.abs(s.amount), Math.abs(s.balance))), 1);
    const pct = (n: number) => `${Math.max((Math.abs(n) / peak) * 100, 0.8)}%`;

    return steps.map((step) => {
      // Money into goals and investments is not spending, but it leaves the pot
      // all the same, so it is drawn the way a cost is — in its own colour.
      const takesFrom = stepTakes(step);
      // A cost hangs from where the running total was down to where it lands;
      // what goals gave sits on top of the income; the rest start at the floor.
      const offset = takesFrom ? pct(step.balance) : step.kind === "goals" ? pct(step.balance - step.amount) : "0%";
      return { ...step, name: nameFor(step.id), width: pct(step.amount), takesFrom, offset };
    });
  }, [steps, nameFor]);

  return (
    <div className={styles.rows}>
      {rows.map((row) => {
        const opens = onPick && row.kind === "expense";
        const Row = opens ? "button" : "div";
        return (
        <Row key={row.id} className={`${styles.row} ${opens ? styles.opens : ""}`} {...(opens && { type: "button" as const, onClick: () => onPick(row.id) })}>
          <span className={styles.name} title={row.name}>
            {row.name}
          </span>
          <span className={styles.track}>
            <span
              ref={across}
              className={`${styles.bar} ${row.kind === "income" ? styles.barIncome : row.kind === "result" ? styles.barResult : row.kind === "savings" ? styles.barSavings : row.kind === "goals" ? styles.barGoals : styles.barExpense}`}
              style={{ left: row.offset, width: row.width }}
            />
          </span>
          <span className={`${styles.amount} ${row.kind === "income" ? styles.amountIncome : row.kind === "result" ? styles.amountResult : ""}`}>
            {row.takesFrom ? "−" : row.amount < 0 ? "−" : "+"}
            <RollingFigure>{formatCurrency(Math.abs(row.amount))}</RollingFigure>
          </span>
          {row.takesFrom && !compact && (
            <span className={styles.left}>{t("analytics.waterfall.leftShort", { amount: amountWith(formatCurrency)(row.balance) })}</span>
          )}
        </Row>
        );
      })}
    </div>
  );
}
