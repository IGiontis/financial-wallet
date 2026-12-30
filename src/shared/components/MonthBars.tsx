import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import styles from "../css/MonthBars.module.css";
import { Skeleton } from "./Skeletons";
import { dateFormat } from "../utils/dates";
import { useNarrowScreen } from "../hooks/useNarrowScreen";
import { useGrow } from "../motion/onArrival";
import { RollingFigure } from "../motion/RollingFigure";

/** One month of a run, as a bar: what lands in it, and of that what is already behind you. */
export interface MonthBar {
  /** First day of the month. */
  start: Date;
  total: number;
  /** Of `total`, the part already done — drawn striped. */
  paid?: number;
  /** What a pointer over the bar says. */
  title?: string;
}

/** The colour a month that stands out is drawn in — the meaning, not a hue. */
export type MonthBarTone = "income" | "expense" | "goal" | "invest";

/** Whether each figure has room over its own column, as printed there (caption size, bold): a digit 6.4px, a mark or a space 3. */
export function columnsFit(width: number, figures: readonly string[]): boolean {
  const widest = Math.max(0, ...figures.map((figure) => [...figure].reduce((px, sign) => px + (/[.,\s]/.test(sign) ? 3 : 6.4), 0)));
  return width >= figures.length * widest;
}

/** Rows or columns, by the room the card has: beside other cards a wide screen's card can be as narrow as a phone. */
function useLying(figures: readonly string[]) {
  const phone = useNarrowScreen();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return { box, lying: phone || (width > 0 && !columnsFit(width, figures)) };
}

/**
 * A run of months, each as long as its figure: rows on a phone or in a narrow card, columns where every figure fits over its own. The highest and lowest month are drawn
 * in the caller's tones; what they mean — dear or easy, rich or thin — is the caller's to say.
 */
export function MonthBars({
  months,
  formatCurrency,
  locale,
  label,
  highs = [],
  lows = [],
  highTone,
  lowTone,
  onOpen,
  paidLegend,
}: {
  months: MonthBar[];
  formatCurrency: (n: number) => string;
  locale: string;
  label: string;
  /** The months that stand out at the top — several when they are tied. */
  highs?: MonthBar[];
  lows?: MonthBar[];
  highTone: MonthBarTone;
  lowTone: MonthBarTone;
  /** Opens that month's own breakdown; without it the bars are to read only. */
  onOpen?: (offset: number) => void;
  /** Said beside a striped swatch, when any month has a part already done. */
  paidLegend?: string;
}) {
  const monthFmt = dateFormat("monthShort", locale);
  const figures = months.map((month) => (month.total > 0 ? formatCurrency(month.total) : "—"));
  const { box, lying } = useLying(figures);
  const across = useGrow("across");
  const up = useGrow("up");
  const peak = months.reduce((most, month) => Math.max(most, month.total), 0);
  const anyPaid = months.some((month) => (month.paid ?? 0) > 0);
  // By the month, not the object: a caller may hand in copies with a title added.
  const isIn = (month: MonthBar, list: MonthBar[]) => list.some((m) => m.start.getTime() === month.start.getTime());
  const toneOf = (tone: MonthBarTone) => ({ ["--mark" as string]: `var(--color-${tone})`, ["--mark-text" as string]: `var(--color-${tone}-text)` }) as CSSProperties;

  return (
    <>
      <div ref={box} className={`${styles.bars} ${lying ? "" : styles.columns}`} role="group" aria-label={label}>
        {months.map((month, offset) => {
          const share = peak > 0 ? Math.max((month.total / peak) * 100, month.total > 0 ? 4 : 0) : 0;
          const paidShare = month.total > 0 ? Math.min(((month.paid ?? 0) / month.total) * 100, 100) : 0;
          const isHigh = isIn(month, highs);
          const isLow = !isHigh && isIn(month, lows);
          const mark = isHigh || isLow ? styles.marked : "";
          const style = { ["--fill" as string]: `${share}%`, ["--paid" as string]: `${paidShare}%`, ...(isHigh ? toneOf(highTone) : isLow ? toneOf(lowTone) : {}) } as CSSProperties;
          const body = (
            <>
              <span className={styles.month}>{monthFmt.format(month.start)}</span>
              <span className={styles.track}>
                <span ref={lying ? across : up} className={styles.fill}>{paidShare > 0 && <span className={styles.paid} />}</span>
              </span>
              <span className={styles.amount}>{month.total > 0 ? <RollingFigure>{figures[offset]}</RollingFigure> : figures[offset]}</span>
            </>
          );
          return onOpen ? (
            <button key={month.start.toISOString()} type="button" className={`${styles.item} ${styles.pressable} ${mark}`} style={style} title={month.title} onClick={() => onOpen(offset)}>
              {body}
            </button>
          ) : (
            <div key={month.start.toISOString()} className={`${styles.item} ${mark}`} style={style} title={month.title}>
              {body}
            </div>
          );
        })}
      </div>

      {anyPaid && paidLegend && (
        <div className={styles.legend}>
          <span className={styles.swatch} aria-hidden />
          {paidLegend}
        </div>
      )}
    </>
  );
}

/** The run while its figures come: its months from `first`, each on an empty track. `figure`: one as long as those to come, measured and never shown. */
export function MonthBarsSkeleton({ first, months = 12, figure = "2.000,00 ¤" }: { first: Date; months?: number; figure?: string }) {
  const { i18n } = useTranslation();
  const monthFmt = dateFormat("monthShort", i18n.resolvedLanguage ?? "en");
  const { box, lying } = useLying(Array.from({ length: months }, () => figure));
  return (
    <div ref={box} className={`${styles.bars} ${lying ? "" : styles.columns}`} aria-hidden>
      {Array.from({ length: months }, (_, i) => (
        <div key={i} className={styles.item}>
          <span className={styles.month}>{monthFmt.format(new Date(first.getFullYear(), first.getMonth() + i, 1))}</span>
          <span className={styles.track} />
          <span className={styles.amount}>
            <Skeleton width={36} />
          </span>
        </div>
      ))}
    </div>
  );
}

export default MonthBars;
