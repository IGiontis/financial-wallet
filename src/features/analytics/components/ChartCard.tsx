import { startTransition, useEffect, useRef, useState, type ReactNode } from "react";
import Skeleton from "react-loading-skeleton";
import { useTranslation } from "react-i18next";
import { ZoomButton, ZoomModal } from "../../../shared/components/ChartZoom";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import styles from "./css/Analytics.module.css";

interface ChartCardProps {
  title: string;
  hint?: string;
  /** Headline figure shown top-right — the one number the chart is about. */
  value?: ReactNode;
  valueTone?: "income" | "expense" | "neutral";
  /** Spans the full grid width. Use for anything with a long time axis. */
  wide?: boolean;
  /** Taller chart box — for the two long time series that need the vertical room. */
  tall?: boolean;
  /** Taller still, for a plot of many lines: only height separates categories a few euros apart. */
  xtall?: boolean;
  /** Let the content set its own height, for cards that draw rows not plots. */
  auto?: boolean;
  /** A fixed height in px, for a chart borrowed from another page that draws itself at one size. */
  height?: number;
  /** Shown instead of the chart when there isn't enough data to plot. */
  empty?: string;
  /** Opt out of the magnify button, for anything a bigger box would not help. */
  zoomable?: boolean;
  /** Sits below the chart box — legends, scales. Outside the fixed height. */
  footer?: ReactNode;
  /** Sits between the title and the chart box — a picker that changes what is drawn. Shown even when the card is empty, so the choice can be changed back. */
  toolbar?: ReactNode;
  /** A fuller view the sheet shows in place of the card's drawing. Only the eye opens it: a tap on the drawing belongs to the chart. */
  details?: { content: ReactNode; hint?: string };
  children: ReactNode;
}

/** A plot that has not come: the whole of its box. `inline`, or the line it would end adds a scrollbar. */
export const PlotSkeleton = () => <Skeleton inline height="100%" containerClassName={styles.chartSkeleton} />;

/**
 * Card shell for every chart on the page. The chart mounts only near the viewport, as a transition, behind a
 * skeleton of its own size: laying out every chart at once stalls a phone. `auto` cards are lists of a height only
 * they know, so they render straight away. The full-screen sheet shows the same `children` unless `details` is given.
 */
export function ChartCard({ title, hint, value, valueTone = "neutral", wide, tall, xtall, auto, height, empty, zoomable = true, footer, toolbar, details, children }: ChartCardProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  // Without IntersectionObserver (jsdom, very old browsers) there is nothing to
  // defer against, so start visible rather than never rendering the chart.
  const [visible, setVisible] = useState(() => !!auto || typeof IntersectionObserver === "undefined");
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || visible) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) startTransition(() => setVisible(true));
      },
      // Start loading a screenful early so the chart is ready on arrival.
      { rootMargin: "300px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  const toneColor = valueTone === "income" ? "var(--color-income-text)" : valueTone === "expense" ? "var(--color-expense-text)" : "var(--color-text-primary)";
  const canZoom = zoomable && !empty;
  const openable = canZoom && !!details;

  return (
    <section ref={ref} className={`${styles.card} ${wide ? styles.wide : ""}`}>
      <div className={styles.cardHead}>
        <div className={styles.cardHeadText}>
          <h2 className={styles.cardTitle}>{title}</h2>
          {hint && <p className={styles.cardHint}>{hint}</p>}
        </div>
        {/* Together on the right: loose in the header, the figure drifts to the middle of a wide card. */}
        {(value !== undefined || canZoom) && (
          <div className={styles.cardMeta}>
            {value !== undefined && (
              <div className={styles.cardValue} style={{ color: toneColor }}>
                <RollingFigure>{value}</RollingFigure>
              </div>
            )}
            {value !== undefined && canZoom && <span className={styles.cardDivide} aria-hidden />}
            {/* A button, not a clickable card: several cards already answer taps inside the plot. */}
            {canZoom && <ZoomButton onClick={() => setZoomed(true)} label={openable ? t("analytics.openDetails", { title }) : undefined} />}
          </div>
        )}
      </div>

      {toolbar}

      <div
        className={`${styles.chartArea} ${tall ? styles.tall : ""} ${xtall ? styles.xtall : ""} ${auto ? styles.auto : ""}`}
        style={height ? { height } : undefined}
      >
        {empty ? (
          <p className={styles.emptyNote}>{empty}</p>
        ) : visible ? (
          children
        ) : (
          <PlotSkeleton />
        )}
      </div>

      {footer && !empty && footer}

      {/* Mounted only while open, so the page never carries two copies of a
          chart it isn't showing. */}
      {canZoom && zoomed && (
        <ZoomModal open onClose={() => setZoomed(false)} title={title} hint={details ? details.hint : hint} footer={details ? undefined : footer} fit={!!details}>
          {details ? details.content : children}
        </ZoomModal>
      )}
    </section>
  );
}
