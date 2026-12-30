import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import type { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import BillDeleteMessage from "../BillDeleteMessage";

interface DeleteBillDialogProps {
  bill: BillWithStatus | null;
  guard: ReturnType<typeof useOfflineGuard>;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** Deleting a bill, confirmed. Locked while the answer is awaited. */
export function DeleteBillDialog({ bill, guard, deleting, onClose, onConfirm }: DeleteBillDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal isOpen={!!bill} toggle={onClose} centered size="sm" backdrop={deleting ? "static" : true} keyboard={!deleting}>
      <ModalHeader toggle={deleting ? undefined : onClose}>{t("bills.deleteBill")}</ModalHeader>
      <ModalBody>
        {bill && <BillDeleteMessage bill={bill} />}
        {guard.locked && (
          <p className="mb-0 mt-2" style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)" }}>
            {guard.reason}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        <ActionButton intent="cancel" onClick={onClose} disabled={deleting}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton intent="destroy" onClick={onConfirm} disabled={deleting || guard.locked} aria-busy={deleting || undefined}>
          {deleting ? t("common.deleting") : t("common.delete")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}
