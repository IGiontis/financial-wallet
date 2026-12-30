import { useTranslation } from "react-i18next";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import styles from "./css/GoalPlace.module.css";

const share = (amount: number, target: number) => `${Math.min(Math.max((amount / target) * 100, 0), 100)}%`;

/** How far a goal with a deadline has come, with a mark where it should be by now (`goalPlace`). Nothing for one without a place: no deadline, full, ended or paused. */
export function GoalPlace({ goal, formatCurrency, className }: { goal: InvestmentGoalWithStats; formatCurrency: (n: number) => string; className?: string }) {
  const { t } = useTranslation();
  const across = useGrow("across");
  const { place, targetAmount } = goal;
  if (!place || !targetAmount || !goal.isActive) return null;

  const { should, gap, collected } = place;
  const tone = gap < 0 ? "behind" : gap > 0 ? "ahead" : "level";
  const level = t(collected > 0 ? "goals.onTrack" : "goals.notStarted");
  return (
    <div className={className} data-tone={tone}>
      <div className={styles.track} aria-hidden>
        <span ref={across} className={styles.fill} style={{ width: share(collected, targetAmount) }} />
        <span className={styles.mark} style={{ left: share(should, targetAmount) }} />
      </div>
      <div className={styles.words}>
        <span className={styles.gap}>
          <RollingFigure>{gap === 0 ? level : t(gap < 0 ? "goals.placeBehind" : "goals.placeAhead", { amount: formatCurrency(Math.abs(gap)) })}</RollingFigure>
        </span>
        <span>
          <RollingFigure>{t(gap < 0 ? "goals.placeShould" : "goals.placeMonth", { amount: formatCurrency(should) })}</RollingFigure>
        </span>
      </div>
    </div>
  );
}
