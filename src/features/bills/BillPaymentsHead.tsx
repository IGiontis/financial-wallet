import { useTranslation } from "react-i18next";
import { ActionButton } from "../../shared/buttons";
import styles from "./css/BillsPage.module.css";

/** Over a bill's payments: what they are, and the way to all of them when only the last few show. */
export function BillPaymentsHead({ total, few, all, onAll }: { total: number; /** How many show before «Όλες». */ few: number; all: boolean; onAll: (all: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div className={styles.partHead}>
      <span className={styles.partTitle}>{t(total > few ? "bills.lastPayments" : "bills.paymentHistory")}</span>
      {total > few && (
        <ActionButton intent="link" size="sm" className="p-0 text-decoration-none" aria-expanded={all} onClick={() => onAll(!all)}>
          {all ? t("bills.fewerPayments") : t("bills.allPayments", { count: total })}
        </ActionButton>
      )}
    </div>
  );
}
