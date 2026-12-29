import { useTranslation } from "react-i18next";
import { SkeletonControl } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import styles from "./css/BudgetsPage.module.css";

// The month's limits until the records come: the month's total, then a card per limit. The route loader draws it too
// (`lib/routeSkeletons`), so nothing here may load the page.

/** `monthNav`: with the ‹ month › as a bar too, before the page can draw its own. */
export function BudgetsSkeleton({ monthNav = false }: { monthNav?: boolean }) {
  const { t } = useTranslation();
  const track = <span className={styles.track} aria-hidden />;
  return (
    <div aria-busy>
      {monthNav && <SkeletonControl height={44} className="mb-3" />}
      <section className={`card mb-3 ${styles.total}`}>
        <div className="card-body">
          <div className={styles.totalLabel}>{t("budgets.spent")}</div>
          <div className={styles.totalFigure}>{bar(170)}</div>
          {track}
          <div className={styles.totalFoot}>{bar(150)}</div>
        </div>
      </section>
      <ul className={styles.list}>
        {[0, 1, 2, 3].map((i) => (
          <li key={i}>
            <div className={styles.card}>
              <span className={styles.cardTop}>
                <span className={styles.name}>{bar(90 + ((i * 23) % 50))}</span>
                <span className={styles.left}>{bar(84)}</span>
              </span>
              {track}
              <span className={styles.cardFoot}>
                {bar(150)}
                {bar(48)}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
