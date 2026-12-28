import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";
import type { Transaction } from "../../../shared/types/IndexTypes";
import type { LockState } from "../hooks/useRecordLocks";
import { LockNote } from "./LockNote";

/** «Να σβηστεί;», wherever a transaction is deleted from. */
export function DeleteTransactionModal({ transaction, isDeleting, onConfirm, onClose, lock }: { transaction: Transaction; isDeleting: boolean; onConfirm: () => void | Promise<unknown>; onClose: () => void; lock?: LockState }) {
  const { t } = useTranslation();
  const deleteGuard = useOfflineGuard("delete");
  // Half of a linked set goes only with the rest of it, from where it was written.
  const held = !!lock?.pending || (!!lock?.lock && lock.lock.kind !== "goalPaid");
  // Runs once; nothing here closes or presses again until the delete answers.
  const [run, running] = useRunOnce();
  const working = running || isDeleting;
  const close = () => {
    if (!working) onClose();
  };

  return (
    <Modal isOpen toggle={close} centered size="sm" backdrop={working ? "static" : true} keyboard={!working}>
      <ModalHeader toggle={working ? undefined : close}>{t("transactions.deleteTransaction")}</ModalHeader>
      <ModalBody>
        <p style={{ fontSize: "var(--fs-lead)", margin: 0 }}>
          {t("transactions.deleteConfirm", { defaultValue: "Are you sure you want to delete {{name}}?", name: transaction.description })}
        </p>
        <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{t("transactions.deleteUndoneWarning", { defaultValue: "This cannot be undone." })}</p>
        {deleteGuard.locked && <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{deleteGuard.reason}</p>}
        <LockNote state={lock} onLeave={close} deleting />
      </ModalBody>
      <ModalFooter>
        <ActionButton intent="cancel" onClick={close} disabled={working}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton intent="destroy" onClick={() => void run(onConfirm)} disabled={working || deleteGuard.locked || held} aria-busy={working || undefined}>
          {working ? t("common.deleting") : t("common.delete")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}
