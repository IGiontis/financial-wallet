import { Skeleton } from "../../shared/components/Skeletons";
import styles from "./css/Legal.module.css";

/** The terms and the privacy policy until their code comes: the page's own band, then its title and its sections. */
export function LegalSkeleton() {
  return (
    <div className={styles.page} aria-busy>
      <header className={styles.header}>
        <span className={styles.brand}>MyFiWallet</span>
      </header>
      <main className={styles.body}>
        <h1 className={styles.title}>
          <Skeleton width="60%" />
        </h1>
        <p className={styles.updated}>
          <Skeleton width={160} />
        </p>
        <p className={styles.intro}>
          <Skeleton count={3} />
        </p>
        {[0, 1, 2, 3].map((i) => (
          <section key={i} className={styles.section}>
            <h2 className={styles.heading}>
              <Skeleton width={`${40 + ((i * 13) % 30)}%`} />
            </h2>
            <p>
              <Skeleton count={3} />
            </p>
          </section>
        ))}
      </main>
    </div>
  );
}
