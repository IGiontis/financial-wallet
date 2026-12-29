import type { ReactNode } from "react";
import columns from "../../../shared/css/WideColumns.module.css";
import styles from "./css/Analytics.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

export interface FigureRow {
  key: string;
  label: string;
  value: ReactNode;
  /** What the value is, in a few words under it. */
  note: ReactNode;
  tone?: "good" | "bad";
}

/** Single figures one under the other: the word left, the figure right with its line under it. */
export function FigureRows({ rows }: { rows: FigureRow[] }) {
  return (
    <dl className={`${columns.columns} mb-0`}>
      {rows.map((row) => (
        <div key={row.key} className={styles.figureRow}>
          <dt className={styles.figureLabel}>{row.label}</dt>
          <dd className={styles.figureValue}>
            <span className={row.tone && styles[row.tone]}>
              <RollingFigure>{row.value}</RollingFigure>
            </span>
            <span className={styles.figureNote}>{row.note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
