import { useCallback, useMemo, useState } from "react";
import { Collapse } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiChevronDown, FiChevronUp } from "react-icons/fi";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { categoryLabel } from "../../../shared/utils/categories";
import { useLocalStorage } from "../../../shared/hooks/useLocalStorage";
import { ZoomButton, ZoomModal } from "../../../shared/components/ChartZoom";
import {
  bucketOverTime,
  categorySplit,
  compareWithPrevious,
  computeStats,
  pickBucket,
  spanInDays,
  topPayees,
  OTHER_CATEGORY_ID,
  sliceTransactions,
  type Bucket,
} from "../transactionInsights";
import SliceTransactionsModal from "./SliceTransactionsModal";
import { DetailsTable } from "../../analytics/components/DetailsTable";
import { signedPercent } from "../../analytics/components/chartTheme";
import columns from "../../../shared/css/WideColumns.module.css";
import styles from "./css/TransactionInsights.module.css";
import { findCategory } from "../../../shared/utils/categories";
import { dateFormat } from "../../../shared/utils/dates";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/** Slice colours reuse the semantic accents so the panel matches the app. */
const SLICE_COLORS = ["var(--bs-primary)", "var(--color-expense)", "var(--color-income)", "var(--color-invest)", "var(--color-goal)", "var(--color-text-secondary)"];

const DONUT_RADIUS = 15.9155; // circumference ≈ 100, so dasharray reads as %

interface InsightsProps {
  /** Rows currently shown by the filter. */
  transactions: Transaction[];
  /** Every row, needed to look at the stretch *before* the filter. */
  allTransactions: Transaction[];
  categories: Category[];
  formatCurrency: (n: number) => string;
  fromDate: Date | null;
  toDate: Date | null;
}

export function TransactionInsights({ transactions, allTransactions, categories, formatCurrency, fromDate, toDate }: InsightsProps) {
  const across = useGrow("across");
  const up = useGrow("up");
  const ring = useGrow("ring");
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useLocalStorage("transactions-insights-open", true);
  // Expenses only: income has its own section at the foot of the analytics page.
  const mode = "expense" as const;

  const lang = i18n.resolvedLanguage ?? "en";
  const span = useMemo(() => spanInDays(fromDate, toDate, transactions), [fromDate, toDate, transactions]);
  const bucket = pickBucket(span);

  const bucketLabel = useMemo(() => {
    const dayFmt = dateFormat("dayShort", lang);
    const monthFmt = dateFormat("monthShort", lang);
    return (start: Date, b: Bucket) => (b === "month" ? monthFmt.format(start) : dayFmt.format(start));
  }, [lang]);

  const stats = useMemo(() => computeStats(transactions, mode, span), [transactions, mode, span]);
  const slices = useMemo(() => categorySplit(transactions, mode), [transactions, mode]);
  const buckets = useMemo(() => bucketOverTime(transactions, mode, bucket, bucketLabel), [transactions, mode, bucket, bucketLabel]);
  const payees = useMemo(() => topPayees(transactions, mode), [transactions, mode]);

  const comparison = useMemo(
    () => (fromDate && toDate ? compareWithPrevious(allTransactions, mode, fromDate, toDate, stats.total) : undefined),
    [allTransactions, mode, fromDate, toDate, stats.total],
  );

  const nameFor = (categoryId: string): string => {
    if (categoryId === OTHER_CATEGORY_ID) return t("transactions.otherCategories", { count: slices.find((s) => s.categoryId === categoryId)?.count ?? 0 });
    if (categoryId === "__investment__") return categoryLabel("Investments", t);
    const category = findCategory(categories, categoryId);
    return category ? `${category.icon ?? ""} ${categoryLabel(category.name, t)}`.trim() : "—";
  };

  /** A single row's own category, so a slice with no name of its own can still say what is in it. */
  const categoryFor = useCallback(
    (tx: Transaction) => {
      if (tx.isInvestmentTransaction || tx.isGoalTransaction) return { icon: "\u{1F4C8}", name: categoryLabel("Investments", t) };
      const category = findCategory(categories, tx.categoryId);
      return { icon: category?.icon ?? "\u{1F9FE}", name: category ? categoryLabel(category.name, t) : t("analytics.unknownCategory") };
    },
    [categories, t],
  );

  const maxBucket = Math.max(...buckets.map((b) => b.amount), 0);
  const maxPayee = payees[0]?.amount ?? 0;

  // Which bar the reader has tapped, if any.
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedSlice, setPickedSlice] = useState<string | null>(null);
  // Which of the two charts is open full-screen, if either.
  const [zoom, setZoom] = useState<"split" | "time" | null>(null);

  const sliceRows = useMemo(() => (pickedSlice ? sliceTransactions(transactions, mode, slices, pickedSlice) : []), [pickedSlice, transactions, mode, slices]);
  const sliceTotal = useMemo(() => sliceRows.reduce((sum, tx) => sum + Math.abs(tx.amount), 0), [sliceRows]);
  const pickedBucket = buckets.find((b) => b.key === picked);
  const dateFmt = dateFormat("dayShort", lang);

  const splitTitle = t("transactions.whereItWent");
  const timeHint = t(bucket === "day" ? "transactions.byDay" : bucket === "week" ? "transactions.byWeek" : "transactions.byMonth");

  // The same code draws both charts in the card and in the sheet; the flag decides the sizes.
  const renderSplit = (zoomed: boolean) => (
    <div className={`${styles.donutWrap} ${zoomed ? styles.zoomed : "mt-3"}`}>
      <div className={styles.donutBox}>
        <svg viewBox="0 0 42 42" className={styles.donut} role="img" aria-label={t("transactions.categorySplit")}>
          <circle cx="21" cy="21" r={DONUT_RADIUS} fill="none" stroke="var(--color-background-secondary)" strokeWidth="6" />
          {slices.reduce<{ nodes: React.ReactNode[]; offset: number }>(
            (acc, slice, i) => {
              acc.nodes.push(
                <circle
                  key={slice.categoryId}
                  cx="21"
                  cy="21"
                  r={DONUT_RADIUS}
                  fill="none"
                  stroke={SLICE_COLORS[i % SLICE_COLORS.length]}
                  strokeWidth="6"
                  strokeDasharray={`${slice.percentage} ${100 - slice.percentage}`}
                  strokeDashoffset={-acc.offset}
                />,
              );
              return { nodes: acc.nodes, offset: acc.offset + slice.percentage };
            },
            { nodes: [], offset: 0 },
          ).nodes}
          {/* The empty ring again, over the slices: it draws back and is gone at rest. */}
          <circle ref={ring} cx="21" cy="21" r={DONUT_RADIUS} fill="none" stroke="var(--color-background-secondary)" strokeWidth="6.4" strokeDasharray="100 100" strokeDashoffset={-100} />
        </svg>
        {slices.length > 0 && (
          <div className={styles.donutHole}>
            <span className={styles.donutTotal}><RollingFigure>{`${Math.round(slices[0].percentage)}%`}</RollingFigure></span>
            <span className={styles.donutCaption}>{t("transactions.topShare")}</span>
          </div>
        )}
      </div>

      <div className={styles.legend}>
        {slices.map((slice, i) => (
          <button
            key={slice.categoryId}
            type="button"
            className={styles.legendRow}
            onClick={() => setPickedSlice(slice.categoryId)}
            title={t("transactions.showSliceRows", { name: nameFor(slice.categoryId) })}
          >
            <span className={styles.swatch} style={{ background: SLICE_COLORS[i % SLICE_COLORS.length] }} />
            <span className={styles.legendName}>{nameFor(slice.categoryId)}</span>
            <span className={styles.legendAmount}><RollingFigure>{formatCurrency(slice.amount)}</RollingFigure></span>
            <span className={styles.legendPct}>
              <RollingFigure>{`${Math.round(slice.percentage)}%`}</RollingFigure>
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  const renderTime = (zoomed: boolean) => {
    // Aim for at most ~8 visible captions in a card. The sheet has room for far
    // more, which is half the reason for opening it.
    const labelEvery = Math.max(1, Math.ceil(buckets.length / (zoomed ? 20 : 8)));

    return (
      <div className={zoomed ? styles.zoomed : undefined}>
        {/* A title attribute is a desktop hover: on a phone, tapping a bar names it above the chart, not under the finger. In the sheet only;
           the card is a glance. */}
        {zoomed && (
        <div className={styles.barReadout} aria-live="polite">
          {pickedBucket ? (
            <>
              <span className={styles.barReadoutLabel}>{pickedBucket.label}</span>
              <span className={styles.barReadoutAmount} style={{ color: "var(--color-expense)" }}>
                <RollingFigure>{formatCurrency(pickedBucket.amount)}</RollingFigure>
              </span>
            </>
          ) : (
            <span className={styles.barReadoutHint}>{t("transactions.tapBarHint")}</span>
          )}
        </div>
        )}

        <div className={styles.bars}>
          {buckets.map((b, i) => {
            const bar = (
              <>
                <div ref={up} className={styles.bar} style={{ height: maxBucket > 0 ? `${(b.amount / maxBucket) * 100}%` : "2px" }} />
                {/* A month of daily bars would collide, so only every nth
                    label is drawn — the rest are reachable by tap. */}
                <span className={styles.barLabel}>{i % labelEvery === 0 ? b.label : " "}</span>
              </>
            );
            return zoomed ? (
              <button
                key={b.key}
                type="button"
                className={`${styles.barCol} ${picked === b.key ? styles.barColActive : ""}`}
                aria-pressed={picked === b.key}
                aria-label={`${b.label} · ${formatCurrency(b.amount)}`}
                onClick={() => setPicked((current) => (current === b.key ? null : b.key))}
              >
                {bar}
              </button>
            ) : (
              <div key={b.key} className={styles.barCol} aria-hidden>
                {bar}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="mb-3">
      <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
        <ActionButton intent="link" className="p-0 text-decoration-none d-flex align-items-center gap-1 text-body-emphasis" style={{ fontSize: "var(--fs-text)", fontWeight: 600 }} onClick={() => setOpen((v) => !v)}>
          {t("transactions.insights")}
          {open ? <FiChevronUp size={15} /> : <FiChevronDown size={15} />}
        </ActionButton>

      </div>

      <Collapse isOpen={open}>
        {stats.count === 0 ? (
          <p className="text-body-secondary mb-0" style={{ fontSize: "var(--fs-text)" }}>
            {t("transactions.noneFound")}
          </p>
        ) : (
          <div className={styles.panel}>
            {/* ── Headline figures ── */}
            <div className={styles.card}>
              <div className={`${styles.cardTitle} mb-2`}>{t("transactions.summary")}</div>
              <div className={styles.statGrid}>
              <div className={styles.stat}>
                <div className={styles.statLabel}>{t("transactions.perDay")}</div>
                <div className={styles.statValue}><RollingFigure>{formatCurrency(stats.perDay)}</RollingFigure></div>
                <div className={styles.statSub}>{t("transactions.onAverage")}</div>
              </div>

              <div className={styles.stat}>
                <div className={styles.statLabel}>{t("transactions.largest")}</div>
                <div className={styles.statValue}><RollingFigure>{stats.largest ? formatCurrency(stats.largest.amount) : "—"}</RollingFigure></div>
                <div className={styles.statSub}>{stats.largest ? `${stats.largest.description} · ${dateFmt.format(stats.largest.date)}` : "—"}</div>
              </div>

              <div className={styles.stat}>
                <div className={styles.statLabel}>{t("transactions.typical")}</div>
                <div className={styles.statValue}><RollingFigure>{formatCurrency(stats.median)}</RollingFigure></div>
                <div className={styles.statSub}>{t("transactions.medianPayment")}</div>
              </div>

              <div className={styles.stat}>
                <div className={styles.statLabel}>{t("transactions.vsPrevious")}</div>
                {comparison?.percentage === undefined ? (
                  <>
                    <div className={styles.statValue}>—</div>
                    <div className={styles.statSub}>{t("transactions.noPriorData")}</div>
                  </>
                ) : (
                  <>
                    {/* More spending is bad, more income is good — the colour
                        has to follow the mode, not the sign alone. */}
                    <div
                      className={styles.statValue}
                      style={{ color: comparison.difference === 0 ? undefined : comparison.difference > 0 ? "var(--color-expense)" : "var(--color-income)" }}
                    >
                      <RollingFigure>{signedPercent(comparison.percentage)}</RollingFigure>
                    </div>
                    <div className={styles.statSub}>
                      {t(comparison.difference >= 0 ? "transactions.moreThanBefore" : "transactions.lessThanBefore", { amount: formatCurrency(Math.abs(comparison.difference)) })}
                    </div>
                  </>
                )}
                </div>
              </div>
            </div>

            <div className={styles.chartRow}>
              {/* ── Where it went ── */}
              <div className={styles.card}>
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <div style={{ minWidth: 0 }}>
                    <div className={styles.cardTitle}>{splitTitle}</div>
                  </div>
                  {/* Headline sits here rather than inside the ring — a five- or
                      six-figure total simply doesn't fit in the hole. */}
                  <div className="text-end flex-shrink-0">
                    <div className={styles.headlineAmount} style={{ color: "var(--color-expense)" }}>
                      <RollingFigure>{formatCurrency(stats.total)}</RollingFigure>
                    </div>
                    <div className={styles.statSub}>{t("transactions.transactionCount", { count: stats.count })}</div>
                  </div>
                  <ZoomButton onClick={() => setZoom("split")} />
                </div>

                {renderSplit(false)}
              </div>

              {/* ── Over time ── */}
              <div className={styles.card}>
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <div style={{ minWidth: 0 }}>
                    <div className={`${styles.cardTitle} mb-3`}>{t("transactions.overTime")}</div>
                  </div>
                  <ZoomButton onClick={() => setZoom("time")} label={t("analytics.openDetails", { title: t("transactions.overTime") })} />
                </div>

                {renderTime(false)}
              </div>
            </div>

            {/* ── Top payees ── */}
            {payees.length > 0 && (
              <div className={styles.card}>
                <div className={`${styles.cardTitle} mb-3`}>{t("transactions.whoYouPayMost")}</div>
                <div className={columns.columns}>
                  {payees.map((p) => (
                    <div key={p.name}>
                      <div className="d-flex justify-content-between gap-2 mb-1" style={{ fontSize: "var(--fs-small)" }}>
                        <span className={styles.payeeName}>{p.name}</span>
                        <span className="flex-shrink-0">
                          <span className="fw-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                            <RollingFigure>{formatCurrency(p.amount)}</RollingFigure>
                          </span>
                          <span className="text-body-secondary"> · {t("transactions.timesCount", { count: p.count })}</span>
                        </span>
                      </div>
                      <div className={styles.payeeTrack}>
                        <div ref={across} className={styles.payeeFill} style={{ width: maxPayee > 0 ? `${(p.amount / maxPayee) * 100}%` : "0%" }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Collapse>

      {zoom === "split" && (
        <ZoomModal open onClose={() => setZoom(null)} title={splitTitle} hint={t("transactions.tapSliceToOpen")}>
          {renderSplit(true)}
        </ZoomModal>
      )}
      {zoom === "time" && (
        <ZoomModal open fit onClose={() => setZoom(null)} title={t("transactions.overTime")} hint={timeHint}>
          {renderTime(true)}
          <div className="mt-3">
            <DetailsTable
              rows={[...buckets].reverse()}
              rowKey={(b) => b.key}
              footLabel={t("common.total")}
              columns={[
                { key: "when", label: timeHint, cell: (b) => b.label },
                { key: "amount", label: t("analytics.details.amount"), numeric: true, cell: (b) => formatCurrency(b.amount), foot: formatCurrency(stats.total) },
                { key: "share", label: t("analytics.details.share"), numeric: true, cell: (b) => (stats.total > 0 ? `${Math.round((b.amount / stats.total) * 100)}%` : "—") },
              ]}
            />
          </div>
        </ZoomModal>
      )}

      <SliceTransactionsModal
        title={pickedSlice ? nameFor(pickedSlice) : null}
        transactions={sliceRows}
        total={sliceTotal}
        categoryFor={categoryFor}
        formatCurrency={formatCurrency}
        locale={lang}
        onClose={() => setPickedSlice(null)}
      />
    </div>
  );
}
