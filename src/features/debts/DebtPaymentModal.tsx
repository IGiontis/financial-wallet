import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton, DeleteButton } from "../../shared/buttons";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { CheckLines, type CheckLine } from "../../shared/components/FormCheck";
import { FORM_MODAL, moneyToneHead } from "../../shared/components/formModal";
import { RecordTop } from "../../shared/components/RecordTop";
import { SteadyScreens } from "../../shared/components/SteadyScreens";
import { ViewBack } from "../../shared/components/ViewBack";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { useWindowViews } from "../../shared/hooks/useWindowViews";
import type { DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";
import { DEBT_CATEGORY_ID, VIRTUAL_CATEGORIES } from "../../shared/utils/categories";
import { dateFormat, firestoreToDate, formatDayNear } from "../../shared/utils/dates";
import { answerOrLetGo } from "../../shared/utils/pendingRecords";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { DebtPaymentForm } from "./DebtPaymentForm";
import { loanSplits } from "./debtsUtils";
import { moneyMovedName } from "./moneyMovedName";
import { useDeleteRepayment } from "./useDebts";

const VIEWS = ["read", "edit"] as const;

/** One repayment in its window: what it was, with its delete, and its correction further in. */
export function DebtPaymentModal({ debt, payment, formatCurrency, locale, onClose }: { debt: DebtWithStatus; payment: DebtPayment; formatCurrency: (n: number) => string; locale: string; onClose: () => void }) {
  const { t } = useTranslation();
  const accounts = useAccountList();
  const removeRepayment = useDeleteRepayment();
  const deleteGuard = useOfflineGuard("delete");
  const [run, deleting] = useRunOnce();
  const { view, depth, turnTo, back } = useWindowViews(VIEWS);
  const editing = view === "edit";

  const borrowed = debt.direction === "owed_by_me";
  const moved = payment.accountId !== undefined;
  const happened = firestoreToDate(payment.date);
  const split = loanSplits(debt)?.get(payment.id);
  const facts: CheckLine[] = [
    { label: t(borrowed ? "transactions.view.outOf" : "transactions.view.into"), value: moneyMovedName(payment.accountId, accounts, t) },
    ...(split
      ? [
          { label: t("transactions.view.principal"), value: formatCurrency(split.principal) },
          { label: t("transactions.view.interest"), value: formatCurrency(split.interest) },
        ]
      : []),
    ...(payment.notes ? [{ label: t("debts.note"), value: payment.notes }] : []),
  ];

  // Online only: `DeleteButton` stays up, locked, until the answer, 7 s at most (`answerOrLetGo`); then the debt stays
  // disabled and the toast comes with the answer. A failure is said by `useDeleteRepayment`.
  const remove = () =>
    run(() =>
      answerOrLetGo(() => removeRepayment.mutateAsync({ paymentId: payment.id, debtId: debt.id }), {
        records: [["debts", debt.id]],
        close: onClose,
        succeeded: () => toastDeleted(t("toasts.repaymentDeleted")),
      }),
    );

  const toggle = deleting ? undefined : onClose;
  return (
    <Modal {...(editing ? FORM_MODAL : {})} isOpen toggle={toggle} centered scrollable>
      <SteadyScreens step={view} depth={depth} />
      <ModalHeader className={moneyToneHead(borrowed ? "expense" : "income")} toggle={toggle}>
        {editing && <ViewBack {...back} />}
        {t("debts.paymentOf", { date: formatDayNear(happened, locale) })}
      </ModalHeader>
      {editing ? (
        <DebtPaymentForm debt={debt} payment={payment} onCancel={back.onClick} onClose={onClose} />
      ) : (
        <>
          <ModalBody className="d-flex flex-column gap-3">
            <RecordTop
              icon={VIRTUAL_CATEGORIES[DEBT_CATEGORY_ID].icon}
              name={debt.person}
              meta={debt.label}
              figure={`${!moved ? "" : borrowed ? "−" : "+"}${formatCurrency(payment.amount)}`}
              tone={!moved ? undefined : borrowed ? "expense" : "income"}
            />
            <CheckLines lines={facts} />
          </ModalBody>
          <DialogFooter
            remove={
              <DeleteButton
                onClick={remove}
                question={t(moved ? "debts.deletePaymentAskCard" : "debts.deletePaymentAsk", { amount: formatCurrency(payment.amount), date: dateFormat("day", locale).format(happened) })}
                disabled={deleting || deleteGuard.locked}
                title={deleteGuard.reason}
              />
            }
          >
            <ActionButton intent="edit" onClick={() => turnTo("edit")} disabled={deleting}>
              {t("common.edit")}
            </ActionButton>
          </DialogFooter>
        </>
      )}
    </Modal>
  );
}
