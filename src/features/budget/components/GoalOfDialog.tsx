import type { ReactNode } from "react";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import styles from "./css/GoalEnd.module.css";

/** The goal a dialog is about, at its top: its icon, its name and a line of its own. */
export function GoalOfDialog({ goal, children }: { goal: Pick<InvestmentGoalWithStats, "icon" | "name">; children: ReactNode }) {
  return (
    <div className={styles.goal}>
      <span className={styles.goalIcon} aria-hidden>
        {goal.icon ?? "🎯"}
      </span>
      <span className={styles.goalWords}>
        <strong>{goal.name}</strong>
        <span>{children}</span>
      </span>
    </div>
  );
}
