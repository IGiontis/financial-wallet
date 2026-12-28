import type { ReactNode } from "react";
import { Skeleton } from "./Skeletons";
import styles from "../css/HeroCard.module.css";
import { RollingFigure } from "../motion/RollingFigure";
import { useGrow } from "../motion/onArrival";

interface HeroCardProps {
  label: ReactNode;
  value: ReactNode;
  /** 0–100; absent, no bar. */
  percent?: number;
  /** A word at each end, under the bar. */
  start?: ReactNode;
  end?: ReactNode;
  tone?: "income" | "expense";
  /** Beside the label: a link to what the figure still needs. */
  action?: ReactNode;
  className?: string;
  "data-tour"?: string;
  /** Under the figure: what it is made of (`HeroLines`), a note (`HeroNote`). */
  children?: ReactNode;
}

/**
 * A page's one hero: the figure the page is about, with how far along it is and what it is made of. In the page's menu
 * colour (`data-shell-group`, tokens.css). Never two on a page, and never a button on it. `tone`: owed to you green, by you
 * red — the label says which, never the colour alone.
 */
export function HeroCard({ label, value, percent, start, end, tone, action, className = "", children, ...rest }: HeroCardProps) {
  const across = useGrow("across");
  return (
    <div className={`${styles.hero} ${tone ? styles[tone] : ""} ${className}`} {...rest}>
      <div className={styles.label}>
        <span>{label}</span>
        {action}
      </div>
      <div className={styles.value}><RollingFigure>{value}</RollingFigure></div>
      {percent !== undefined && (
        <div className={styles.bar} aria-hidden>
          <span ref={across} style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }} />
        </div>
      )}
      {(start || end) && (
        <div className={styles.ends}>
          <span>{start}</span>
          <span>{end}</span>
        </div>
      )}
      {children}
    </div>
  );
}

/** What the figure is made of, a line each; `less`: taken off it. */
export function HeroLines({ rows, label }: { rows: { key: string; label: ReactNode; value: string; less?: boolean }[]; label?: string }) {
  return (
    <dl className={styles.lines} aria-label={label}>
      {rows.map((row) => (
        <div key={row.key}>
          <dt>{row.label}</dt>
          <dd>{row.less && "−"}<RollingFigure>{row.value}</RollingFigure></dd>
        </div>
      ))}
    </dl>
  );
}

export const HeroNote = ({ children }: { children: ReactNode }) => <p className={styles.note}>{children}</p>;

/** The card's place while its page loads. */
export const HeroSkeleton = () => <Skeleton height={148} style={{ borderRadius: "var(--radius-hero)" }} />;

export default HeroCard;
