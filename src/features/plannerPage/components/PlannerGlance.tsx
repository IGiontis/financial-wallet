import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isSameMonth } from "date-fns";
import { FiMaximize2 } from "react-icons/fi";
import { ZoomModal } from "../../../shared/components/ChartZoom";
import { Sparkline } from "../../../shared/components/Sparkline";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { PlannerPeriod } from "./PlannerPeriod";
import { PlannerTiles, type PlannerTilesProps } from "./PlannerTiles";
import { QuestionsLine } from "./QuestionsLine";
import styles from "../css/PlannerPage.module.css";

/**
 * The Planner's top on a phone, the same over both its pages: the period, what there is and what it ends with, and the
 * shape of the line between them. «Μεγάλο» opens `PlannerTiles` whole.
 */
export function PlannerGlance({ cardRef, ...tiles }: Omit<PlannerTilesProps, "bare">) {
  const { t } = useTranslation();
  const [big, setBig] = useState(false);
  const { plan, scenario, questions, onOpen, formatCurrency, view, month, monthData, now } = tiles;

  const shown = view === "month" ? monthData : undefined;
  const lowest = shown ? shown.slice.lowest : plan.lowestBalance;
  const red = (n: number) => (n < 0 ? "var(--color-expense-text)" : undefined);
  const figures: { label: string; amount: number }[] = shown
    ? [
        { label: t(isSameMonth(month, now) ? "planner.monthFromToday" : "planner.monthStart"), amount: shown.slice.carried },
        { label: t("planner.monthEnd"), amount: shown.slice.close },
      ]
    : [
        { label: t(scenario ? "planner.scenarioIf" : "planner.tileHave"), amount: plan.openingBalance },
        { label: t("planner.endWith"), amount: plan.endingBalance },
      ];

  return (
    <section ref={cardRef} className="card" aria-label={t("planner.glance")} data-tour="planner-glance">
      <div className="card-body p-3">
        <PlannerPeriod {...tiles} />
        <QuestionsLine count={questions} onOpen={() => onOpen("questions")} />
        <div className={styles.glanceFigures}>
          {figures.map(({ label, amount }) => (
            <div key={label}>
              <span className={styles.tileLabel}>{label}</span>
              <span className={styles.tileValue} style={{ color: red(amount) }}>
                <RollingFigure>{formatCurrency(amount)}</RollingFigure>
              </span>
            </div>
          ))}
        </div>
        <Sparkline className={styles.glanceLine} values={(shown?.view ?? plan).points.map((point) => point.balance)} tone={lowest < 0 ? "var(--color-expense)" : "var(--color-income)"} />
        <div className={styles.glanceFoot}>
          <span style={{ color: red(lowest) }}>{t("planner.glanceLowest", { amount: formatCurrency(lowest) })}</span>
          <button type="button" className={styles.linkButton} onClick={() => setBig(true)}>
            {t("planner.glanceBig")} <FiMaximize2 size={13} aria-hidden />
          </button>
        </div>
      </div>
      <ZoomModal open={big} fit onClose={() => setBig(false)} title={t("planner.glance")}>
        <PlannerTiles {...tiles} bare />
      </ZoomModal>
    </section>
  );
}

export default PlannerGlance;
