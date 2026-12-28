import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { useTranslation } from "react-i18next";
import { FiEdit2 } from "react-icons/fi";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { firestoreToDate, formatDay } from "../../../shared/utils/dates";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { useAccountList } from "../../accounts/useMoneyAccounts";
import { storedCardName } from "../../accounts/accountsUtils";
import { FormCheck } from "../../../shared/components/FormCheck";
import { TRANSFER_CATEGORY_ID, VIRTUAL_CATEGORIES } from "../../../shared/utils/categories";

/**
 * A transfer opened from the list; edit and delete are both on the pair. Its halves are never offered as transactions of their own:
 * changing one alone would leave money that left one account and arrived nowhere.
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
        <FormCheck
          icon={VIRTUAL_CATEGORIES[TRANSFER_CATEGORY_ID].icon}
          title={`${name(out.accountId)} → ${name(inn?.accountId)}`}
          figure={formatCurrency(out.amount)}
          line={t("transactions.transfer.title")}
          rows={[
            { step: "from", title: name(out.accountId), sub: t("transactions.transfer.stepFrom") },
            { step: "to", title: name(inn?.accountId), sub: t("transactions.transfer.stepTo") },
            { step: "date", title: formatDay(firestoreToDate(out.date), i18n.resolvedLanguage ?? "en"), sub: t("common.date") },
            ...(out.notes ? [{ step: "date", title: out.notes, sub: t("common.notes") }] : []),
          ]}
        >
          <p className="small text-body-secondary mb-0">{t("transactions.transfer.neither")}</p>
        </FormCheck>
        {editBlocked && <p className="small text-body-secondary mt-2 mb-0">{editBlocked}</p>}
      </ModalBody>
      {/* The delete takes whichever halves are there. */}
      <DialogFooter remove={<DeleteButton onClick={onDelete} what={out.description} question={inn && t("transactions.transfer.deleteAsk", { name: out.description })} disabled={deleteGuard.locked} title={deleteGuard.reason} />}>
        <ActionButton intent="confirm" onClick={onEdit} disabled={!!editBlocked}>
          <FiEdit2 size={14} className="me-1" aria-hidden />
          {t("common.edit")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}
