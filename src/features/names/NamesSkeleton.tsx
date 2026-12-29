import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SkeletonControl } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import { NamesHead } from "./NamesHead";
import styles from "./css/Names.module.css";

// The two lists of names until they come. The route loader draws them too (`lib/routeSkeletons`), so nothing here may load
// the pages.

/** The filter's three chips, each a third of the row. */
const Chips = ({ className = "" }: { className?: string }) => <SkeletonControl height={40} className={`mb-3 ${className}`} />;

/** «Δικαιούχοι»: two names to a row on a phone, up to four. `bare`: only the list, under a page's own words and search. */
export function PayeesSkeleton({ bare = false }: { bare?: boolean }) {
  const { t } = useTranslation();
  return (
    <div aria-busy>
      {!bare && (
        <NamesHead intro={t("names.payeesIntro")}>
          <SkeletonControl />
        </NamesHead>
      )}
      <Chips />
      <ul className={styles.grid}>
        {Array.from({ length: 12 }, (_, i) => (
          <li key={i} className={styles.card}>
            <span className={styles.cardTop}>
              <span className={styles.cardBody}>
                <span className={styles.name}>{bar(60 + ((i * 17) % 40))}</span>
                <span className={styles.cardMeta}>{bar(64)}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** «Κατηγορίες»: three columns of rows under their names, one of them under the chips on a phone. `search`: the page's own box, once its code is here. */
export function CategoriesSkeleton({ search }: { search?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div aria-busy>
      <NamesHead intro={t("names.categoriesIntro")}>{search ?? <SkeletonControl />}</NamesHead>
      <p className="mb-3" style={{ fontSize: "var(--fs-small)" }}>
        {bar(130)}
      </p>
      <Chips className="d-md-none" />
      <div className={styles.columns}>
        {(["names.colExpense", "names.colIncome", "names.colBoth"] as const).map((title, column) => (
          <section key={title} className={`${styles.column} ${column ? "d-none d-md-block" : ""}`}>
            <h2 className={`stat-head ${styles.columnHead} d-none d-md-flex`}>{t(title)}</h2>
            <ul className={styles.list}>
              {Array.from({ length: column === 2 ? 2 : 8 - column * 2 }, (_, i) => (
                <li key={i} className={styles.row}>
                  <span className={styles.icon}>{bar(20)}</span>
                  <span className={styles.name}>{bar(`${45 + ((i * 17) % 35)}%`)}</span>
                  <span className={styles.meta}>
                    {bar(58)}
                    <span className="d-block">{bar(44)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
