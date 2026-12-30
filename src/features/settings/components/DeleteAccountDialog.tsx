import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { Alert, FormGroup, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { AccountDeletionError, deleteMyAccount } from "../../../firebase/accountDeletion";
import { ActionButton } from "../../../shared/buttons";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";
import { deleteErrorKey } from "../accountErrors";
import DownloadFirst from "./DownloadFirst";

/** The question before the account goes: the password (or Google's window), and what went wrong if it stopped half-way. */
export function DeleteAccountDialog({ isOpen, uid, googleUser, onClose }: { isOpen: boolean; uid: string; googleUser: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const deleteGuard = useOfflineGuard("delete");
  const [deletePassword, setDeletePassword] = useState("");
  // Runs once — a ref refuses a second press before the button is drawn disabled.
  const [runDelete, deleteLoading] = useRunOnce();
  const [deleteError, setDeleteError] = useState("");

  // Who it is first (password, or Google's window), then the data, then the sign-in, then this device forgets it and loads
  // again on the sign-in form (see `accountDeletion`). What the message says depends on where it stopped.
  const handleDeleteAccount = () =>
    runDelete(async () => {
      setDeleteError("");
      try {
        await deleteMyAccount({ uid, google: googleUser, password: deletePassword });
      } catch (err) {
        const key = deleteErrorKey(err);
        setDeleteError(key);
        // Stopped with only the sign-in left, the device has signed out and this page is on its way to the sign-in form: the dialog
        // goes with it, the toast stays until read. Anywhere else: said beside the button, and as a toast.
        if (err instanceof AccountDeletionError && err.stage === "sign-in") toast.error(t(key), { autoClose: false });
        else toast.error(t(key));
      }
    });
  const closeDeleteModal = () => {
    if (deleteLoading) return;
    onClose();
    setDeleteError("");
    setDeletePassword("");
  };

  return (
    <Modal isOpen={isOpen} toggle={closeDeleteModal} backdrop={deleteLoading ? "static" : true} keyboard={!deleteLoading} size="sm">
      <ModalHeader toggle={deleteLoading ? undefined : closeDeleteModal}>
        {t("settings.deleteAccount")}
      </ModalHeader>
      <ModalBody>
        <p style={{ fontSize: "var(--fs-lead)", margin: "0 0 1rem" }}>{t("settings.deleteConfirmBody")}</p>
        <DownloadFirst />
        {googleUser && <p className="small text-body-secondary mb-0">{t("settings.deleteGoogleConfirm")}</p>}
        {!googleUser && (
          <FormGroup className="mb-0">
            <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
              {t("settings.enterPasswordConfirm")}
              <RequiredMark />
            </Label>
            <Input type="password" aria-required placeholder={t("settings.yourCurrentPassword")} value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
          </FormGroup>
        )}
        {deleteError && (
          <Alert color="danger" style={{ fontSize: "var(--fs-text)", marginTop: "0.75rem", marginBottom: 0 }}>
            {t(deleteError)}
          </Alert>
        )}
      </ModalBody>
      <ModalFooter>
        <ActionButton intent="cancel" onClick={closeDeleteModal} disabled={deleteLoading}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton intent="destroy" onClick={() => void handleDeleteAccount()} aria-busy={deleteLoading || undefined} disabled={deleteLoading || (!googleUser && !deletePassword) || deleteGuard.locked} title={deleteGuard.reason}>
          {deleteLoading ? t("common.deleting") : t("settings.deleteMyAccount")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}
