import { useTranslation } from "react-i18next";
import { FiChevronDown, FiRepeat, FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { MoneyTilesSkeleton } from "../../../shared/components/MoneyTile";
import { Skeleton, SkeletonControl } from "../../../shared/components/Skeletons";
import styles from "../pages/css/Ledger.module.css";

// The ledger until its records come: the page draws the parts under its real filters, the route loader the whole body.

/** The stretch's four figures. */
export function LedgerTilesSkeleton() {
  const { t } = useTranslation();
  return (
    <MoneyTilesSkeleton
      className="mb-3"
      tiles={[
        { label: t("ledger.in"), icon: FiTrendingUp, bars: { sub: false } },
        { label: t("ledger.out"), icon: FiTrendingDown, bars: { sub: false } },
        { label: t("ledger.net"), icon: FiRepeat, bars: { sub: false } },
        { label: t("ledger.perDay") },
      ]}
    />
  );
}

/** The days, each a card with its records as rows. */
export function LedgerListSkeleton() {
  const { t } = useTranslation();
  return (
    <div aria-busy>
      <div className={styles.legend}>
        <span>{t("ledger.legendTime")}</span>
        <span>{t("ledger.legendRunning")}</span>
      </div>
      {[2, 4, 1, 3].map((rows, i) => (
        <div key={i} className={styles.day}>
          <div className={styles.dayHead}>
            <span className={styles.dayName}>
              <Skeleton width={88} />
            </span>
            <span className={styles.dayTotals}>
              <Skeleton width={64} />
            </span>
          </div>
          {Array.from({ length: rows }, (_, r) => (
            <div key={r} className={styles.row}>
              <span className={styles.time}>
                <Skeleton />
              </span>
              <Skeleton circle width={22} height={22} />
              <span className={styles.what}>
                <span className={styles.desc}>
                  <Skeleton width={`${50 + ((r * 17 + i * 11) % 35)}%`} />
                </span>
                <span className={styles.meta}>
                  <Skeleton width={84} />
                </span>
              </span>
              <span className={styles.amounts}>
                <span className={styles.amount}>
                  <Skeleton width={68} />
                </span>
                <span className={styles.running}>
                  <Skeleton width={52} />
                </span>
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** «Where it went» and «where it came from»: on a phone they stand above the list. */
export function LedgerSideSkeleton() {
  const { t } = useTranslation();
  const section = (title: string, rows: number) => (
    <section className={styles.catSection} aria-busy>
      <div className={styles.sideHead}>
        <span className={styles.sideTitle}>{title}</span>
        <span className={styles.sideTotal}>
          <Skeleton width={76} />
        </span>
        <FiChevronDown aria-hidden className={`${styles.sideChevron} ${styles.sideChevronOpen}`} />
      </div>
      <div className={styles.sideList}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.cat}>
            <div className={styles.catHead}>
              <span className={styles.catName}>
                <Skeleton width={90 + ((i * 23) % 50)} />
              </span>
              <span className={styles.catAmount}>
                <Skeleton width={64} />
              </span>
            </div>
            <div className={styles.catTrack} />
          </div>
        ))}
      </div>
    </section>
  );
  return (
    <>
      {section(t("ledger.whereOut"), 6)}
      {section(t("ledger.whereIn"), 2)}
    </>
  );
}

export function LedgerSkeleton() {
  return (
    <div aria-busy>
      <div className={styles.controls}>
        <div className={styles.kinds}><SkeletonControl /></div>
      </div>
      <div className={styles.filters}>
        <div className={styles.kinds}><SkeletonControl /></div>
        <div className={styles.cardSelect}><SkeletonControl /></div>
        <div className={styles.cardSelect}><SkeletonControl /></div>
        <div className={styles.search}><SkeletonControl /></div>
      </div>
      <LedgerTilesSkeleton />
      <div className={styles.body}>
        <div className={styles.list}>
          <LedgerListSkeleton />
        </div>
        <aside className={styles.side}>
          <LedgerSideSkeleton />
        </aside>
      </div>
    </div>
  );
}
