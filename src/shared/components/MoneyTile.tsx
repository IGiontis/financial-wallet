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
  /** Pending, what will stand under the figure: its line (unless `sub` is false), so many rows, a small chart this tall. */
  bars?: { sub?: boolean; rows?: number; spark?: number };
  /** A figure of the user's own, not the money there is: a dashed edge. */
  dashed?: boolean;
  className?: string;
}

/** One figure as a tile, the same on every page: in on a soft green, out on a soft red, anything else on the card's white. */
export function MoneyTile({ label, value, tone, ink, icon: Icon, corner, sub, children, to, onOpen, openLabel, name, title, pending, bars, dashed, className = "" }: MoneyTileProps) {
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
          {bars?.sub !== false && (
            <span className={styles.sub}>
              <Skeleton width="80%" />
            </span>
          )}
          {!!bars?.rows && (
            <span className={styles.rows}>
              {Array.from({ length: bars.rows }, (_, i) => (
                <span key={i}>
                  <Skeleton width="3.5rem" />
                  <Skeleton width="2.5rem" />
                </span>
              ))}
            </span>
          )}
          {bars?.spark && <Skeleton height={bars.spark} style={{ marginTop: "0.4rem" }} />}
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

/** The row while its page loads, under the tiles' own labels and icons: they need no data. */
export function MoneyTilesSkeleton({ tiles, ...row }: { tiles: Pick<MoneyTileProps, "label" | "icon" | "bars" | "to">[]; across?: 2 | 3 | 4; narrow?: boolean; className?: string }) {
  return (
    <MoneyTiles {...row}>
      {tiles.map((tile, i) => (
        <MoneyTile key={i} {...tile} pending />
      ))}
    </MoneyTiles>
  );
}

export default MoneyTile;
