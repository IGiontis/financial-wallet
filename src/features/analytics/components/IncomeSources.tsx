import { useTranslation } from "react-i18next";
import type { Payee } from "../../transactions/transactionInsights";
import columns from "../../../shared/css/WideColumns.module.css";
import styles from "./css/Analytics.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/** Where the money comes from, largest first. A list, not a ring: most people's income is one part and a rounding error. */
export default function IncomeSources({ rows, total, formatCurrency }: { rows: Payee[]; total: number; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const across = useGrow("across");
  const top = rows[0]?.amount ?? 0;

  return (
    <div className={columns.columns}>
      {rows.map((row) => {
        const share = total > 0 ? Math.round((row.amount / total) * 100) : 0;
        return (
          <div key={row.name}>
            <div className="d-flex justify-content-between gap-2 mb-1" style={{ fontSize: "var(--fs-small)" }}>
              <span className={styles.sourceName}>{row.name}</span>
              <span className="flex-shrink-0">
                <span className="fw-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                  <RollingFigure>{formatCurrency(row.amount)}</RollingFigure>
                </span>
                <span className="text-body-secondary"> · {t("analytics.income.shareOfAll", { percent: share })}</span>
              </span>
            </div>
            {/* Against the biggest source rather than the total, so the smaller
                ones are still visible when one source is almost everything. */}
            <div className={styles.sourceTrack}>
              <div ref={across} className={styles.sourceFill} style={{ width: top > 0 ? `${(row.amount / top) * 100}%` : "0%" }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
