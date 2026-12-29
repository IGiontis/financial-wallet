import { useTranslation } from "react-i18next";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { MoneyTreeSkeleton } from "../../../shared/components/MoneyTree";
import { Skeleton } from "../../../shared/components/Skeletons";
import { dateFormat } from "../../../shared/utils/dates";
import type { TimelineSide } from "./MoneyTimeline";
import styles from "../css/MoneyTimeline.module.css";

/** `MoneyTimeline` until its lists come: its own card, title and month, bars for the totals and the leaves. */
export function TimelineSkeleton({ side }: { side: TimelineSide }) {
  const { t, i18n } = useTranslation();
  const total = (label: string) => (
    <span>
      {label} <Skeleton width={72} inline />
    </span>
  );
  return (
    <section className={`card p-3 p-lg-4 ${styles.card}`} aria-busy>
      <div className="stat-head">{t(`timeline.title_${side}`)}</div>
      <div className={styles.nav}>
        <span className={styles.step} aria-hidden>
          <FiChevronLeft />
        </span>
        <span className={styles.range}>{dateFormat("monthYear", i18n.resolvedLanguage ?? "en").format(new Date())}</span>
        <span className={styles.step} aria-hidden>
          <FiChevronRight />
        </span>
      </div>
      <div className={styles.totals}>
        {side !== "out" && total(t("timeline.in"))}
        {side !== "in" && total(t("timeline.out"))}
      </div>
      <MoneyTreeSkeleton side={side} />
    </section>
  );
}
