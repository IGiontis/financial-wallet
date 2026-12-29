import { useTranslation } from "react-i18next";
import { SkeletonControl } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import styles from "./css/Statement.module.css";

// The statement until its records come. The route loader draws it too (`lib/routeSkeletons`), so nothing here may load the page.

export type StatementKind = "personal" | "business";

/** The sheet's body: its sums, then its tables, under their own words. */
export function StatementSkeleton({ kind }: { kind: StatementKind }) {
  const { t } = useTranslation();
  const business = kind === "business";
  const sums = business ? ["business.turnover", "business.expenses", "business.profit", "statement.days"] : ["transactions.income", "transactions.expense", "statement.net"];
  const columns = [business ? "statement.line" : "common.category", business ? "statement.closings" : "statement.entries", "common.amount", "statement.share"];
  // As the page puts them: a person's expenses first, a business's takings.
  const tables = business
    ? [{ title: "statement.incomeByLine", rows: 3 }, { title: "statement.expensesByLine", rows: 6 }]
    : [{ title: "statement.expensesByCategory", rows: 8 }, { title: "statement.incomeByCategory", rows: 3 }];
  return (
    <div aria-busy>
      <div className={styles.summary}>
        {sums.map((label) => (
          <div key={label} className={styles.figure}>
            <div className={styles.figureLabel}>{t(label)}</div>
            <div className={styles.figureValue}>{bar(100)}</div>
          </div>
        ))}
      </div>
      {tables.map(({ title, rows }) => (
        <div key={title}>
          <h3 className={styles.sectionTitle}>{t(title)}</h3>
          <table className={styles.table}>
            <thead>
              <tr>
                {columns.map((column, i) => (
                  <th key={column} className={i ? styles.num : undefined}>
                    {t(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }, (_, r) => (
                <tr key={r}>
                  {columns.map((column, i) => (
                    <td key={column} className={i ? styles.num : undefined}>
                      {bar(i === 0 ? 90 + ((r * 23) % 60) : i === 2 ? 60 : 24)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** The whole page before its code has come: the months and the two buttons as bars, then the sheet. */
export function StatementPageSkeleton({ kind }: { kind: StatementKind }) {
  return (
    <div aria-busy>
      <div className="d-flex flex-wrap align-items-end gap-2 mb-4">
        <div className={styles.range}>
          <SkeletonControl height={40} className="mb-2" />
          <SkeletonControl height={128} />
          <div className="small mt-1">{bar(110)}</div>
        </div>
        <div className="ms-auto d-flex flex-wrap gap-2">
          <SkeletonControl height={31} width={244} />
          <SkeletonControl height={31} width={108} />
        </div>
      </div>
      <div className={styles.sheet}>
        <header className={styles.head}>
          <div>
            <p className={styles.brand}>MyFiWallet</p>
            <p className={styles.period}>{bar(150)}</p>
          </div>
        </header>
        <StatementSkeleton kind={kind} />
      </div>
    </div>
  );
}
