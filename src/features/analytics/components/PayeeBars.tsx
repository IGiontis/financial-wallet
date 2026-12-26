import type { Payee } from "../../transactions/transactionInsights";
import columns from "../../../shared/css/WideColumns.module.css";
import styles from "./css/Analytics.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/** Names with their amounts, largest first, each bar against the biggest: where the income comes from, or who is paid most. */
export default function PayeeBars({ rows, tone, noteFor, formatCurrency }: { rows: Payee[]; tone: "income" | "expense"; noteFor: (row: Payee) => string; formatCurrency: (n: number) => string }) {
  const across = useGrow("across");
  const top = rows[0]?.amount ?? 0;

  return (
    <div className={columns.columns}>
      {rows.map((row) => (
        <div key={row.name}>
          <div className="d-flex justify-content-between gap-2 mb-1" style={{ fontSize: "var(--fs-small)" }}>
            <span className={styles.payeeName}>{row.name}</span>
            <span className="flex-shrink-0">
              <span className="fw-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                <RollingFigure>{formatCurrency(row.amount)}</RollingFigure>
              </span>
              <span className="text-body-secondary"> · {noteFor(row)}</span>
            </span>
          </div>
          <div className={styles.payeeTrack}>
            <div ref={across} className={styles.payeeFill} style={{ width: top > 0 ? `${(row.amount / top) * 100}%` : "0%", background: `var(--color-${tone})` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
