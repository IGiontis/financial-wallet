import type { ReactNode } from "react";
import styles from "./css/Names.module.css";

/** The top of Payees and Categories: what the page lists, and its search (or the search's skeleton) opposite; one under the other where both don't fit. */
export function NamesHead({ intro, children }: { intro: string; children?: ReactNode }) {
  return (
    <div className={styles.head}>
      <p className={styles.intro}>{intro}</p>
      {children && <div className={styles.search}>{children}</div>}
    </div>
  );
}
