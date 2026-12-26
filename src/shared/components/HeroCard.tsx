import type { ReactNode } from "react";
import styles from "../css/HeroCard.module.css";
import { RollingFigure } from "../motion/RollingFigure";

/**
 * A page's one hero (the kit sheet, 2026-12-20): the figure the page is about, big, on the colourway's gradient, with
 * how far along it is and a word at each end under the bar. Never two on a page, and never a button on it.
 * `tone`: money owed to you in green, by you in red — the label says which, never the colour alone.
 */
export function HeroCard({ label, value, percent, start, end, tone }: { label: ReactNode; value: ReactNode; /** 0–100; absent, no bar. */ percent?: number; start?: ReactNode; end?: ReactNode; tone?: "income" | "expense" }) {
  return (
    <div className={`${styles.hero} ${tone ? styles[tone] : ""}`}>
      <div className={styles.label}>{label}</div>
      <div className={styles.value}><RollingFigure>{value}</RollingFigure></div>
      {percent !== undefined && (
        <div className={styles.bar} aria-hidden>
          <span style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }} />
        </div>
      )}
      {(start || end) && (
        <div className={styles.ends}>
          <span>{start}</span>
          <span>{end}</span>
        </div>
      )}
    </div>
  );
}

export default HeroCard;
