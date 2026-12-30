import { Badge } from "reactstrap";
import { useTranslation } from "react-i18next";
import type { BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate, formatDay } from "../../shared/utils/dates";
import { forPeriods, periodsLabel, settledSpans } from "./billPeriodText";
import styles from "./css/BillsPage.module.css";

/** What a payment's row says: its day, what sets it apart from a plain one, its amount. */
export function BillPaymentLine({ bill, payment, formatCurrency }: { bill: BillWithStatus; payment: BillPayment; formatCurrency: (n: number) => string }) {
  const { t, i18n } = useTranslation();
  const mark = payment.coveredBy
    ? // Its money is on the row of the clearing that closed it, and is changed only there.
      t("bills.clear.covered")
    : payment.covers?.length
      ? payment.together
        ? `${forPeriods(bill, 1 + payment.covers.length, t)}: ${periodsLabel(bill.frequency, settledSpans(bill, payment, bill.payments), t, i18n.resolvedLanguage ?? "en")}`
        : t("bills.clear.clearingFor", { count: 1 + payment.covers.length })
      : // «Τα έχω πληρώσει»: why no expense matches it.
        !payment.transactionId && t("bills.noTransaction");
  return (
    <>
      <span className={styles.paymentDate}>{formatDay(firestoreToDate(payment.paidDate), i18n.resolvedLanguage)}</span>
      {mark && (
        <Badge pill color="secondary-subtle" className="text-secondary-emphasis fw-normal" style={{ fontSize: "var(--fs-caption)" }}>
          {mark}
        </Badge>
      )}
      <span className={styles.paymentAmount}>{payment.coveredBy ? "—" : formatCurrency(payment.amount)}</span>
    </>
  );
}
