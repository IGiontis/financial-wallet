import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import { FiChevronRight } from "react-icons/fi";
import { Link } from "react-router-dom";
import styles from "../css/MoneyTile.module.css";
import { RollingFigure } from "../motion/RollingFigure";
import { Skeleton } from "./Skeletons";

export interface MoneyTileProps {
  label: ReactNode;
  value?: ReactNode;
  /** What the figure is: money in or money out. Anything else has no side, and stays on the card's white. */
  tone?: "income" | "expense";
  /** The figure's own colour where it says a state rather than a side: late, due soon, below zero. */
  ink?: string;
  icon?: IconType;
  /** A button of its own in the icon's place: the eye that opens the working. */
  corner?: ReactNode;
  sub?: ReactNode;
  /** Under the figure: the lines it is made of, a small chart. */
  children?: ReactNode;
  /** The whole tile leads somewhere, or opens something: a «›» after its label says so. */
  to?: string;
  onOpen?: () => void;
  /** What a screen reader hears of a tile that opens, when its own words do not say it. */
  openLabel?: string;
  /** Named, the tile is a region of its own. */
  name?: string;
  title?: string;
  /** What it counts has not come yet: bars, never a «0,00 €» that is not true. */
  pending?: boolean;
  /** A figure of the user's own, not the money there is: a dashed edge. */
  dashed?: boolean;
  className?: string;
}

/** One figure as a tile, the same on every page: in on a soft green, out on a soft red, anything else on the card's white. */
export function MoneyTile({ label, value, tone, ink, icon: Icon, corner, sub, children, to, onOpen, openLabel, name, title, pending, dashed, className = "" }: MoneyTileProps) {
  const opens = !!to || !!onOpen;
  const look = [styles.tile, !pending && tone && styles[tone], opens && styles.opens, dashed && styles.dashed, className].filter(Boolean).join(" ");
  const inside = (
    <>
      <span className={styles.head}>
        <span className={styles.label}>
          {label}
          {opens && <FiChevronRight className={styles.more} aria-hidden />}
        </span>
        {corner ??
          (Icon && (
            <span className={styles.icon} aria-hidden>
              <Icon />
            </span>
          ))}
      </span>{" "}
      {pending ? (
        <>
          <span className={styles.value}>
            <Skeleton width="60%" />
          </span>
          <span className={styles.sub}>
            <Skeleton width="80%" />
          </span>
        </>
      ) : (
        <>
          <span className={styles.value} style={ink ? { color: ink } : undefined}>
            <RollingFigure>{value}</RollingFigure>
          </span>{" "}
          {sub && <span className={styles.sub}>{sub}</span>}
          {children}
        </>
      )}
    </>
  );
  const shared = { className: look, title, "aria-busy": pending || undefined };

  if (to)
    return (
      <Link to={to} aria-label={openLabel} {...shared}>
        {inside}
      </Link>
    );
  if (onOpen)
    return (
      <button type="button" onClick={onOpen} aria-label={openLabel} {...shared}>
        {inside}
      </button>
    );
  if (name)
    return (
      <section aria-label={name} {...shared}>
        {inside}
      </section>
    );
  return <div {...shared}>{inside}</div>;
}

/** The lines a tile's figure is made of, each amount to the right. */
export function MoneyTileRows({ rows }: { rows: { label: string; value: string; ink?: string }[] }) {
  return (
    <span className={styles.rows}>
      {rows.map((row) => (
        <span key={row.label}>
          <span>{row.label}</span>
          <span style={row.ink ? { color: row.ink } : undefined}>
            <RollingFigure>{row.value}</RollingFigure>
          </span>
        </span>
      ))}
    </span>
  );
}

/** The tiles' row: two by two on a phone, `across` in a line from a tablet up — from 1200px where they sit in a narrower column (`narrow`). */
export function MoneyTiles({ across = 4, narrow = false, className = "", children, ...rest }: { across?: 2 | 3 | 4; narrow?: boolean; className?: string; "data-tour"?: string; children: ReactNode }) {
  return (
    <div className={`${styles.tiles} ${styles[`across${across}`]} ${narrow ? styles.narrow : ""} ${className}`} {...rest}>
      {children}
    </div>
  );
}

/** The row while its page loads. */
export function MoneyTilesSkeleton({ count = 4, ...row }: { count?: number; across?: 2 | 3 | 4; className?: string }) {
  return (
    <MoneyTiles {...row}>
      {Array.from({ length: count }, (_, i) => (
        <MoneyTile key={i} label={<Skeleton width="4rem" />} pending />
      ))}
    </MoneyTiles>
  );
}

export default MoneyTile;
