import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { toastDeleted } from "../../../shared/feedback/toastDeleted";
import type { CountedChange } from "../../accounts/accountsUtils";
import type { Transaction, UpdateTransactionDTO } from "../../../shared/types/IndexTypes";
import { answerOrLetGo } from "../../../shared/utils/pendingRecords";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { useDeleteTransaction, useUpdateTransaction } from "./useTransactions";

/** What `EditTransactionModal` and `DeleteTransactionModal` do with their answer, wherever they open. */
export function useTransactionChanges() {
  const { t } = useTranslation();
  const updateRecord = useUpdateTransaction();
  const deleteRecord = useDeleteTransaction();
  return {
    update: (transactionId: string, data: UpdateTransactionDTO, counted?: CountedChange) => saveWithoutWaiting(updateRecord, { transactionId, data, counted }, () => toast.error(t("transactions.updateFailed"))),
    /** The whole row, not just its id: a bill's expense takes its payment with it. */
    remove: (tx: Transaction, close: () => void) =>
      answerOrLetGo(() => deleteRecord.mutateAsync(tx), {
        records: [["transactions", tx.id]],
        close,
        succeeded: () => toastDeleted(t("transactions.deleteSuccess")),
        failed: () => toast.error(t("transactions.deleteFailed")),
      }),
  };
}
