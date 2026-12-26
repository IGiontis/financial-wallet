import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import styles from "../css/MoneyTile.module.css";
import { RollingFigure } from "../motion/RollingFigure";

/**
 * One money figure as a tile (R64, owner's «Α»): what came in on a soft green, what went out on a soft
 * red — the wash, an edge and a small icon in the meaning's colour; a figure with no side stays on the
 * card's white. «Μπήκαν · Βγήκαν · Καθαρό» look the same wherever they are.
 */
export function MoneyTile({ label, value, tone, icon: Icon, sub }: { label: string; value: ReactNode; tone?: "income" | "expense"; icon?: IconType; sub?: ReactNode }) {
  return (
    <div className={`${styles.tile} ${tone ? styles[tone] : ""} ${Icon ? styles.iconed : ""}`}>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}><RollingFigure>{value}</RollingFigure></span>
      {sub && <span className={styles.sub}>{sub}</span>}
      {Icon && (
        <span className={styles.icon} aria-hidden>
          <Icon />
        </span>
      )}
    </div>
  );
}

export default MoneyTile;
