import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { useTranslation } from "react-i18next";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { firestoreToDate, formatRecordDay } from "../../../shared/utils/dates";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { useAccountList } from "../../accounts/useMoneyAccounts";
import { storedCardName } from "../../accounts/accountsUtils";
import styles from "./css/TransactionWizard.module.css";

/**
 * A transfer opened from the list: from, to, how much, when — and the two
 * things done to it, edit and delete, both on the pair. Its halves are never
 * offered as transactions of their own: changing one alone would leave money
 * that left one account and arrived nowhere.
 */
export default function TransferSheet({
  out,
  inn,
  formatCurrency,
  onEdit,
  onDelete,
  onClose,
  editBlocked,
}: {
  out: Transaction;
  inn?: Transaction;
  formatCurrency: (n: number) => string;
  onEdit: () => void;
  /** The pair's delete; return its promise and the question waits, locked, for the answer. */
  onDelete: () => void | Promise<unknown>;
  onClose: () => void;
  /** Why the pair can't be corrected here (one half is missing), or nothing. */
  editBlocked?: string;
}) {
  const { t, i18n } = useTranslation();
  const accounts = useAccountList();
  const deleteGuard = useOfflineGuard("delete");
  const name = (id?: string) => storedCardName(id, accounts, t) ?? "—";

  return (
    <Modal isOpen toggle={onClose} centered>
      <ModalHeader toggle={onClose}>{t("transactions.transfer.title")}</ModalHeader>
      <ModalBody>
        <div className={styles.reviewRows}>
          <div>
            <span>{t("transactions.transfer.stepFrom")}</span>
            <strong>{name(out.accountId)}</strong>
          </div>
          <div>
            <span>{t("transactions.transfer.stepTo")}</span>
            <strong>{name(inn?.accountId)}</strong>
          </div>
          <div>
            <span>{t("common.amount")}</span>
            <strong>{formatCurrency(out.amount)}</strong>
          </div>
          <div>
            <span>{t("common.date")}</span>
            <strong>{formatRecordDay(firestoreToDate(out.date), i18n.resolvedLanguage ?? "en")}</strong>
          </div>
          {out.notes && (
            <div>
              <span>{t("transactions.transfer.note")}</span>
              <strong>{out.notes}</strong>
            </div>
          )}
        </div>
        <p className="small text-body-secondary mt-3 mb-0">{t("transactions.transfer.neither")}</p>
        {editBlocked && <p className="small text-body-secondary mt-2 mb-0">{editBlocked}</p>}
      </ModalBody>
      {/* Delete far left, alone — nothing on the left to keep it from (rule 15b,
          `DialogFooter`); it asks first, as every delete does, and takes
          whichever halves are there. */}
      <DialogFooter remove={<DeleteButton iconOnly onClick={onDelete} what={out.description} disabled={deleteGuard.locked} title={deleteGuard.reason} />}>
        <ActionButton intent="confirm" onClick={onEdit} disabled={!!editBlocked}>
          {t("common.edit")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}
