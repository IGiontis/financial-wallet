import type { Tone } from "../utils/tone";
import styles from "../css/RecordTop.module.css";

export interface RecordTopProps {
  /** An emoji. */
  icon: string;
  /** The record's own colour, soft on the icon's square: a goal's, a card's. */
  tint?: string;
  name: string;
  /** Under the name: its kind or category. */
  meta?: string;
  /** The main figure, as it is to be read (with its sign or «≈»). */
  figure?: string;
  /** What the figure is — on a check it never stands alone (rule 15c). */
  line?: string;
  /** The money's own colour, on the figure and the icon's square. */
  tone?: Tone;
  /** The figure large, under the name: a form's check. Otherwise beside it: a transaction read back. */
  large?: boolean;
}

/** A record named at the top of its check or its details: icon, name, main figure and what that figure is. */
export function RecordTop({ icon, tint, name, meta, figure, line, tone, large }: RecordTopProps) {
  return (
    <div className={large ? `${styles.top} ${styles.large}` : styles.top} data-tone={tone}>
      <span className={styles.icon} style={tint ? { background: `color-mix(in srgb, ${tint} 24%, var(--surface))` } : undefined} aria-hidden>
        {icon}
      </span>
      <div className={styles.what}>
        <div className={styles.name}>{name}</div>
        {meta && <div className={styles.meta}>{meta}</div>}
      </div>
      {(figure || line) && (
        <div className={styles.much}>
          {figure && <span className={styles.figure}>{figure}</span>}
          {line && <span className={styles.line}>{line}</span>}
        </div>
      )}
    </div>
  );
}
