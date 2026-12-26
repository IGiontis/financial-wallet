import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiChevronRight } from "react-icons/fi";
import { STALE_AFTER_DAYS, type CheckInReading } from "../../accounts/accountsUtils";
import styles from "../pages/css/OverviewPage.module.css";

/**
 * How fresh the bank reading behind the figure is, and what it found. A new reading is taken on the Banks & cash page, so
 * the whole strip is the way there rather than a button.
 */
export default function BankStrip({
  inCard = false,
  hasAccounts,
  latest,
  age,
  formatCurrency,
}: {
  /** Inside the money card, under its figure, rather than on a line of its own. */
  inCard?: boolean;
  hasAccounts: boolean;
  latest?: CheckInReading;
  /** Whole days since the latest reading. */
  age?: number;
  formatCurrency: (n: number) => string;
}) {
  const { t } = useTranslation();

  if (!hasAccounts || !latest || age === undefined) {
    return (
      <Link to="/accounts" className={`${styles.strip} ${styles.stripNeutral} ${inCard ? styles.stripInCard : ""} text-decoration-none`}>
        <span className={styles.stripText}>{t("overview.stripNone")}</span>
        <FiChevronRight size={16} className="flex-shrink-0" aria-hidden />
      </Link>
    );
  }

  const stale = age >= STALE_AFTER_DAYS;
  // The first reading has nothing before it to compare with, so it finds nothing.
  const unlogged = latest.unlogged ?? 0;
  const found =
    Math.abs(unlogged) >= 0.01
      ? t(unlogged < 0 ? "overview.stripFoundOut" : "overview.stripFoundIn", { amount: formatCurrency(Math.abs(unlogged)) })
      : latest.expected !== undefined
        ? t("overview.stripAllLogged")
        : undefined;

  return (
    <Link to="/accounts" className={`${styles.strip} ${stale ? styles.stripStale : styles.stripFresh} ${inCard ? styles.stripInCard : ""} text-decoration-none`}>
      <span className={styles.stripText}>
        <span className="fw-semibold">{age === 0 ? t("overview.stripToday") : t("overview.stripAgo", { count: age })}</span>
        {found && (
          <>
            <span aria-hidden> · </span>
            {found}
          </>
        )}
      </span>
      <FiChevronRight size={16} className="flex-shrink-0" aria-hidden />
    </Link>
  );
}
