import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import type { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import type { BillPayment, BillWithStatus } from "../../../shared/types/IndexTypes";
import { dateFormat, firestoreToDate } from "../../../shared/utils/dates";
import { periodsLabel, settledSpans } from "../billPeriodText";

interface UndoPaymentDialogProps {
  target: { bill: BillWithStatus; payment: BillPayment } | null;
  guard: ReturnType<typeof useOfflineGuard>;
  formatCurrency: (n: number) => string;
  onClose: () => void;
  onConfirm: (payment: BillPayment) => void;
}

/** Undoing a payment, confirmed: which one, how much, paid when, and that its expense goes with it. */
export function UndoPaymentDialog({ target, guard, formatCurrency, onClose, onConfirm }: UndoPaymentDialogProps) {
  const { t, i18n } = useTranslation();
  return (
    <Modal isOpen={!!target} toggle={onClose} centered size="sm">
      <ModalHeader toggle={onClose}>{t("bills.undoConfirmTitle")}</ModalHeader>
      <ModalBody>
        {target && (
          <>
            <p className="mb-2" style={{ fontSize: "var(--fs-lead)" }}>
              {t("bills.undoConfirmBody", {
                name: target.bill.name,
                amount: formatCurrency(target.payment.amount),
                date: dateFormat("day", i18n.resolvedLanguage ?? "en").format(firestoreToDate(target.payment.paidDate)),
              })}
            </p>
            <p className="mb-0 text-body-secondary" style={{ fontSize: "var(--fs-text)" }}>
              {target.payment.covers?.length
                ? t("bills.ahead.undoConfirm", { periods: periodsLabel(target.bill.frequency, settledSpans(target.bill, target.payment, target.bill.payments), t, i18n.resolvedLanguage ?? "en") })
                : target.payment.transactionId ? t("bills.undoConfirmExpense") : t("bills.undoConfirmNoExpense")}
            </p>
            {guard.locked && (
              <p className="mb-0 mt-2" style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)" }}>
                {guard.reason}
              </p>
            )}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <ActionButton intent="cancel" onClick={onClose}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton
          intent="caution"
          // Optimistic: the dialog closes on the first press, so there is no second.
          onClick={() => target && onConfirm(target.payment)}
          disabled={!target || guard.locked}
        >
          {t("bills.undoPayment")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}
