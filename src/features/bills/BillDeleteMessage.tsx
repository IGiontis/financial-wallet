import { useTranslation } from "react-i18next";
import type { BillWithStatus } from "../../shared/types/IndexTypes";

/**
 * What the delete dialog says about a bill, with how many of its payments go too; the expenses they wrote stay in
 * Transactions (see `deleteBill`). Counted from the bills on screen; the delete itself asks the server which are there.
 */
export default function BillDeleteMessage({ bill }: { bill: Pick<BillWithStatus, "name" | "payments"> }) {
  const { t } = useTranslation();
  // The payments made: a row covered by another one is not a payment of its own.
  const count = bill.payments.filter((p) => !p.coveredBy).length;
  return (
    <>
      <p className="mb-0" style={{ fontSize: "var(--fs-lead)" }}>
        {t("bills.deleteAsk", { name: bill.name })}
      </p>
      {count > 0 && (
        <p className="mb-0 mt-2" style={{ fontSize: "var(--fs-text)" }}>
          {t("bills.deletePayments", { count })}
        </p>
      )}
    </>
  );
}
