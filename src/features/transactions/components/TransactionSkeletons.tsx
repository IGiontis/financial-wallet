import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Table } from "reactstrap";
import { FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { MoneyTilesSkeleton } from "../../../shared/components/MoneyTile";
import { Skeleton, SkeletonCard, SkeletonControl } from "../../../shared/components/Skeletons";
import { localeUpperCase } from "../../../shared/utils/upperCase";
import styles from "../pages/css/TransactionPage.module.css";

// The Transactions list until its records come, in the list's own classes: the page draws the parts where its filters
// already stand; the route loader draws the whole body.

const headCell: CSSProperties = { fontSize: "var(--fs-caption)", fontWeight: 600, color: "var(--color-text-secondary)" };

/** The table's headings: five columns, three on a laptop (the category is then under the payee). */
export function TransactionsTableHead() {
  const { t, i18n } = useTranslation();
  const caps = (key: string) => localeUpperCase(t(key), i18n.resolvedLanguage);
  return (
    <thead>
      <tr>
        <th className="ps-3" style={headCell}>
          {caps("common.date")}
        </th>
        <th style={headCell}>{caps("transactions.payee")}</th>
        <th className="d-none d-xl-table-cell" style={headCell}>
          {caps("common.category")}
        </th>
        <th className="text-end" style={headCell}>
          {caps("common.amount")}
        </th>
        <th className="text-end pe-3 d-none d-xl-table-cell" style={headCell}>
          {caps("common.actions")}
        </th>
      </tr>
    </thead>
  );
}

/** The desk's table, a page of rows. */
export function TransactionsTableSkeleton({ rows = 12 }: { rows?: number }) {
  return (
    <div className={styles.tableScroll} aria-busy>
      <Table className="mb-0">
        <TransactionsTableHead />
        <tbody>
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i}>
              <td className="ps-3" style={{ fontSize: "var(--fs-text)" }}>
                <Skeleton width={80} />
              </td>
              <td>
                <Skeleton width={`${45 + ((i * 13) % 35)}%`} />
                <span className="d-block d-xl-none small">
                  <Skeleton width="35%" />
                </span>
              </td>
              <td className="d-none d-xl-table-cell">
                <Skeleton width={90} />
              </td>
              <td className="text-end">
                <Skeleton width={72} />
              </td>
              <td className="text-end pe-3 d-none d-xl-table-cell">
                <Skeleton width={110} height="1.9rem" />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

/** The desk's line of totals, under the filters. */
export function FilterSummarySkeleton() {
  const { t } = useTranslation();
  return (
    <div className={styles.summaryBar} aria-busy>
      {["transactions.totalSpent", "transactions.totalEarned", "transactions.net"].map((key) => (
        <span key={key} className={styles.summaryItem}>
          <span className={styles.summaryLabel}>{t(key)}</span>
          <span className={styles.summaryValue}>
            <Skeleton width={72} />
          </span>
        </span>
      ))}
    </div>
  );
}

/** The phone's two tiles, and the line under them. */
export function MobileSummarySkeleton() {
  const { t } = useTranslation();
  return (
    <div className="mb-3" aria-busy>
      <MoneyTilesSkeleton
        across={2}
        tiles={[
          { label: t("transactions.totalSpent"), icon: FiTrendingDown, bars: { sub: false } },
          { label: t("transactions.totalEarned"), icon: FiTrendingUp, bars: { sub: false } },
        ]}
      />
      <div className={styles.sumLine}>
        <span>
          {t("transactions.net")} <Skeleton inline width={72} />
        </span>
        <span>
          <Skeleton width={84} />
        </span>
      </div>
    </div>
  );
}

/** Records as cards under each other. */
export function TransactionCardsSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className={styles.dayCards}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={styles.txCard}>
          <Skeleton circle width={40} height={40} />
          <span className={styles.txBody}>
            <span className={styles.txName}>
              <Skeleton width={`${55 + ((i * 17) % 30)}%`} />
            </span>
            <span className={styles.txMeta}>
              <Skeleton width={80} />
            </span>
          </span>
          <span className={styles.txAmount}>
            <Skeleton width={64} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** The phone's list: a few days, each with its records. */
export function DayGroupsSkeleton() {
  return (
    <div aria-busy>
      {[2, 3, 1].map((count, i) => (
        <div key={i} className={styles.dayGroup}>
          <div className={styles.dayHead}>
            <span className={styles.dayName}>
              <Skeleton width={96} />
            </span>
            <span>
              <Skeleton width={64} />
            </span>
          </div>
          <TransactionCardsSkeleton count={count} />
        </div>
      ))}
    </div>
  );
}

/** The whole body, for the route loader: the filters have no code yet, so they are bars of their own size. */
export function TransactionsSkeleton() {
  return (
    <div aria-busy>
      <div className="d-none d-lg-block">
        <div className="row g-4">
          <div className="col-lg-4">
            <SkeletonCard>
              <Skeleton height={330} style={{ borderRadius: "var(--radius-tile)" }} />
            </SkeletonCard>
          </div>
          <div className="col-lg-8">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-body py-2">
                <div className="d-flex gap-2">
                  <div style={{ flex: "0 1 20rem" }}><SkeletonControl /></div>
                  <div style={{ flex: "0 1 16rem" }}><SkeletonControl /></div>
                </div>
                <div className="mt-2">
                  <FilterSummarySkeleton />
                </div>
              </div>
            </div>
            <div className="mb-2"><SkeletonControl /></div>
            <div className="card border-0 shadow-sm">
              <TransactionsTableSkeleton />
            </div>
          </div>
        </div>
      </div>
      <div className="d-lg-none">
        <MobileSummarySkeleton />
        <div className="card border-0 shadow-sm mb-3">
          <div className="card-body p-3">
            <SkeletonControl />
            <div className="mt-2"><SkeletonControl /></div>
          </div>
        </div>
        <div className="mb-2"><SkeletonControl /></div>
        <div className="mb-3"><SkeletonControl /></div>
        <DayGroupsSkeleton />
      </div>
    </div>
  );
}
