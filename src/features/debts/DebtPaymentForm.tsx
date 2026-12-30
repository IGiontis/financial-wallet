import { useId, useState } from "react";
import { FormFeedback, FormGroup, Label, ModalBody } from "reactstrap";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { ActionButton } from "../../shared/buttons";
import { DateField } from "../../shared/components/DateField";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import type { DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate, happenedDayError, parseISODay, toISODay } from "../../shared/utils/dates";
import { asNumber } from "../../shared/utils/sameValues";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { accountMissing, chosenAccount } from "../accounts/accountsUtils";
import { SpendNote } from "../accounts/SpendNote";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { useSpendCheck } from "../accounts/useSpendCheck";
import { MoneyMovedPicker } from "./MoneyMovedPicker";
import { PaymentNote } from "./PaymentNote";
import { useUpdateRepayment } from "./useDebts";

/** The correction of one repayment: its body and foot, in the window that shows it (`DebtPaymentModal`). */
export function DebtPaymentForm({ debt, payment, onCancel, onClose }: { debt: DebtWithStatus; payment: DebtPayment; onCancel: () => void; /** Saved, or gone to fix a card. */ onClose: () => void }) {
  const { t } = useTranslation();
  const { baseCurrency } = useCurrencyConverter();
  const updateRepayment = useUpdateRepayment();
  const accounts = useAccountList();
  const [run, saving] = useRunOnce();
  const fieldId = useId();
  const borrowed = debt.direction === "owed_by_me";
  const storedDay = toISODay(payment.date);

  const [amount, setAmount] = useState(String(payment.amount));
  const [day, setDay] = useState(storedDay);
  // The card or cash it went through; undefined: no money moved, or an older repayment that names none.
  const [account, setAccount] = useState(payment.accountId);
  const [notes, setNotes] = useState(payment.notes ?? "");
  const [tried, setTried] = useState(false);

  // The card answer keeps «none named» apart from «Ναι» with no card chosen.
  const cardAnswer = (id: string | undefined) => (id === undefined ? "none" : `card:${id}`);
  const { unchanged } = useFormChanged(
    { amount: payment.amount, date: storedDay, account: cardAnswer(payment.accountId), notes: payment.notes },
    { amount: asNumber(amount), date: day, account: cardAnswer(account), notes },
  );

  const value = parseFloat(amount);
  const amountOk = Number.isFinite(value) && value > 0;
  const when = parseISODay(day);
  // It happened today or earlier; the day it already had may stay.
  const dayError = happenedDayError(day, new Date(), storedDay) ?? (tried && !when ? "validation.dateRequired" : undefined);
  const cardMissing = account !== undefined && accountMissing(accounts, account, payment.accountId);
  const stored = payment.accountId === undefined ? undefined : payment;
  // Only money I pay leaves a card, and only the difference is asked of it.
  const spend = useSpendCheck(!borrowed || account === undefined ? undefined : chosenAccount(accounts, account, payment.accountId), value, { day: when, replaces: stored });

  const save = () => {
    if (unchanged) return;
    // Always pressable: with something missing it refuses, and the field says what.
    if (cardMissing || !amountOk || !when || dayError) return setTried(true);
    if (spend.blocked) return;
    // With no places at all, as it was.
    const written = account === undefined || accounts.length === 0 ? account : chosenAccount(accounts, account, payment.accountId);
    // `null` when switched off, so the card it had is taken off rather than kept.
    const vars = { paymentId: payment.id, debtId: debt.id, amount: value, date: when, accountId: written ?? null, notes: notes.trim() || null, storedDate: firestoreToDate(payment.date) };
    // Never waits for the server: a refusal puts it back and `useUpdateRepayment` says so.
    void run(() => {
      void saveWithoutWaiting(updateRepayment, vars, undefined, [["debts", debt.id]]);
      onClose();
      toast.success(t("toasts.repaymentUpdated"));
    });
  };

  return (
    <>
      <ModalBody>
        <div className="mb-3">
          <MoneyMovedPicker value={account} onChange={setAccount} income={!borrowed} invalid={tried} replaces={stored} />
        </div>
        <FormGroup>
          <Label htmlFor={`${fieldId}-day`} className="fw-medium">
            {t("debts.when")}
            <RequiredMark />
          </Label>
          <DateField id={`${fieldId}-day`} happened value={day} onChange={setDay} placeholder={t("debts.when")} invalid={!!dayError} />
          {dayError && <div className="invalid-feedback d-block">{t(dayError)}</div>}
        </FormGroup>
        <FormGroup>
          <Label htmlFor={`${fieldId}-amount`} className="fw-medium">
            {t("common.amount")}
            <RequiredMark />
          </Label>
          <MoneyInput id={`${fieldId}-amount`} required min={0} currency={baseCurrency} value={amount} invalid={(tried && !amountOk) || spend.blocked} wrong={!amountOk} onChange={setAmount}>
            {!amountOk && <FormFeedback>{t(amount === "" ? "validation.amountRequired" : "validation.amountPositive")}</FormFeedback>}
          </MoneyInput>
          <SpendNote check={spend} onLeave={onClose} />
        </FormGroup>
        <PaymentNote value={notes} onChange={setNotes} />
      </ModalBody>
      <DialogFooter
        back={
          <ActionButton intent="cancel" onClick={onCancel} disabled={saving}>
            {t("common.cancel")}
          </ActionButton>
        }
      >
        <UnchangedHint show={unchanged} />
        <ActionButton intent="save" onClick={save} disabled={saving || unchanged}>
          {t("common.save")}
        </ActionButton>
      </DialogFooter>
    </>
  );
}
