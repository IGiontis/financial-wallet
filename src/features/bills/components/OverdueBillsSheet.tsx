import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { dateFormat } from "../../../shared/utils/dates";
import { billOverdue, daysUntilDeadline, type overdueBills } from "../billsUtils";
import CategoryBillsModal from "../CategoryBillsModal";

type SheetProps = ComponentProps<typeof CategoryBillsModal>;

/** The late bills, from the count that says how many: how late each is, and what it comes to. */
export function OverdueBillsSheet({ late, formatCurrency, onClose, onOpenBill }: { late: ReturnType<typeof overdueBills> } & Pick<SheetProps, "formatCurrency" | "onClose" | "onOpenBill">) {
  const { t, i18n } = useTranslation();
  const shortDateFmt = dateFormat("dayShort", i18n.resolvedLanguage ?? "en");
  return (
    <CategoryBillsModal
      label={t("bills.overdueCount")}
      icon="⏰"
      bills={late.bills}
      formatCurrency={formatCurrency}
      summary={{ left: t("bills.billsInCategory", { count: late.bills.length }), right: t("bills.owedTotal", { amount: formatCurrency(late.total) }), tone: "var(--color-expense-text)" }}
      describeRow={(bill) => {
        // Counted from the oldest payment still owed, and the amount is all of it, so the rows add up to the total above.
        const overdue = billOverdue(bill);
        const days = daysUntilDeadline(bill) ?? 0;
        return {
          meta: t("bills.lateByDays", { count: Math.abs(days) }),
          amount: `${bill.isVariableAmount ? "~" : ""}${formatCurrency(overdue.total)}`,
          sub:
            overdue.count > 1 && overdue.oldestDue
              ? t("bills.unpaidSince", { count: overdue.count, date: shortDateFmt.format(overdue.oldestDue) })
              : overdue.oldestDeadline
                ? t("bills.wasDueOn", { date: shortDateFmt.format(overdue.oldestDeadline) })
                : "",
          tone: "var(--color-expense-text)",
        };
      }}
      onClose={onClose}
      onOpenBill={onOpenBill}
    />
  );
}
