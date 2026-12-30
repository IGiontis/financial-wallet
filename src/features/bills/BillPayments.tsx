import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiCheck, FiEdit2, FiX } from "react-icons/fi";
import type { BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";
import { ActionButton } from "../../shared/buttons";
import { DateField } from "../../shared/components/DateField";
import { DeleteButton } from "../../shared/components/DeleteButton";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { firestoreToDate, happenedDayError, parseISODay, toISODay } from "../../shared/utils/dates";
import { asNumber, sameValues } from "../../shared/utils/sameValues";
import { SpendNote } from "../accounts/SpendNote";
import { accountOf, mainAccount } from "../accounts/accountsUtils";
import { useMoneyAccounts } from "../accounts/useMoneyAccounts";
import { useSpendCheck } from "../accounts/useSpendCheck";
import { BillPaymentLine } from "./BillPaymentLine";
import { BillPaymentsHead } from "./BillPaymentsHead";
import { BillYearGrid } from "./BillYearGrid";
import { periodsLabel, settledSpans } from "./billPeriodText";
import { billHistory, mainPayment, type MonthCell } from "./billsUtils";
import styles from "./css/BillsPage.module.css";

/** The payments shown before «Όλες»: as many as leave the window near the height it opened at. */
const PAYMENTS_SHOWN = 6;

interface BillPaymentsProps {
  bill: BillWithStatus;
  formatCurrency: (n: number) => string;
  /** Leaves the window, for the card that is short. */
  onClose: () => void;
  onPayPeriod: (bill: BillWithStatus, cell: MonthCell) => void;
  onEditPayment: (payment: BillPayment, changes: { amount?: number; paidDate?: Date }) => void;
  onDeletePayment: (payment: BillPayment) => void;
}

/** What changes a bill's payments: its months, each pressed to be paid or to open its payment, and every payment to be corrected. */
export function BillPayments({ bill, formatCurrency, onClose, onPayPeriod, onEditPayment, onDeletePayment }: BillPaymentsProps) {
  const { t, i18n } = useTranslation();
  const { baseCurrency } = useCurrencyConverter();
  const deleteGuard = useOfflineGuard("delete");
  const lang = i18n.resolvedLanguage ?? "en";
  const history = billHistory(bill);
  const [allPayments, setAllPayments] = useState(false);
  const payments = allPayments ? history : history.slice(0, PAYMENTS_SHOWN);

  // One row at a time is editable or confirming. Two half-finished corrections
  // open at once is a way to save the wrong one.
  const [editing, setEditing] = useState<{ id: string; amount: string; date: string } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  // Tapping a settled month brings you to that payment rather than making you
  // find it: the grid says which one, the list is where it can be changed.
  const [focusedPayment, setFocusedPayment] = useState<string | null>(null);
  useEffect(() => {
    if (focusedPayment) document.getElementById(`payment-${focusedPayment}`)?.scrollIntoView({ block: "nearest" });
  }, [focusedPayment]);

  const periodsOf = (payment: BillPayment) => periodsLabel(bill.frequency, settledSpans(bill, payment, bill.payments), t, lang);

  const startEdit = (payment: BillPayment) => {
    setConfirmingDelete(null);
    setEditing({ id: payment.id, amount: String(payment.amount), date: toISODay(firestoreToDate(payment.paidDate)) });
  };

  const openPaymentFor = (cell: MonthCell) => {
    if (!cell.payment) return;
    // A month settled by a payment for many opens that payment: its own row holds no money.
    const payment = mainPayment(cell.payment, bill.payments);
    setConfirmingDelete(null);
    if (!payments.some((p) => p.id === payment.id)) setAllPayments(true);
    setFocusedPayment(payment.id);
    startEdit(payment);
  };

  // «No change, no Save»: the ✓ waits until the amount or the day really
  // differs from the payment as stored (same day at another hour is no change).
  const editedPayment = editing ? bill.payments.find((p) => p.id === editing.id) : undefined;
  const { unchanged: paymentUnchanged } = useFormChanged(
    editedPayment ? { amount: editedPayment.amount, date: toISODay(firestoreToDate(editedPayment.paidDate)) } : undefined,
    { amount: asNumber(editing?.amount), date: editing?.date },
  );

  // A payment happened: today or earlier — the day it already had may stay.
  const dateError = editing && editedPayment ? happenedDayError(editing.date, new Date(), toISODay(firestoreToDate(editedPayment.paidDate))) : undefined;

  // The expense it wrote names the card, and only the difference is asked of it (rule 22). Settled without one, no card moves.
  const { accounts, transactions } = useMoneyAccounts();
  const expense = editedPayment?.transactionId ? transactions.find((tx) => tx.id === editedPayment.transactionId) : undefined;
  const cardOf = expense && accountOf(expense, accounts, mainAccount(accounts));
  const spend = useSpendCheck(cardOf, Number(editing?.amount), { day: editing ? parseISODay(editing.date) : undefined, replaces: expense });

  const saveEdit = (payment: BillPayment) => {
    if (!editing || paymentUnchanged || dateError || spend.blocked) return;
    const amount = parseFloat(editing.amount);
    const paidDate = parseISODay(editing.date) ?? undefined;

    onEditPayment(payment, {
      // Only what actually moved: an untouched field should not be rewritten.
      amount: Number.isFinite(amount) && amount > 0 && !sameValues(amount, payment.amount) ? amount : undefined,
      paidDate: paidDate && !sameValues(paidDate, payment.paidDate) ? paidDate : undefined,
    });
    setEditing(null);
  };

  return (
    <>
      <BillYearGrid bill={bill} now={new Date()} formatCurrency={formatCurrency} onPay={(cell) => onPayPeriod(bill, cell)} onOpenPayment={openPaymentFor} />
      {payments.length > 0 && (
        <div>
          <BillPaymentsHead total={history.length} few={PAYMENTS_SHOWN} all={allPayments} onAll={setAllPayments} />
          <div className={styles.paymentList}>
            {payments.map((p) => {
              if (editing?.id === p.id) {
                return (
                  // Two lines, so nothing is squeezed on a phone: the day on its own, then the amount with ✓ and ✕ beside it.
                  <div key={p.id} id={`payment-${p.id}`} className={`${styles.paymentRowEditing} ${focusedPayment === p.id ? styles.paymentRowFocused : ""}`}>
                    <div className={styles.paymentEditLabel}>{t("common.date")}</div>
                    <DateField small happened value={editing.date} onChange={(date) => setEditing({ ...editing, date })} invalid={!!dateError} />
                    {dateError && <div className="invalid-feedback d-block">{t(dateError)}</div>}
                    <div className={styles.paymentEditLabel}>{t("common.amount")}</div>
                    <div className={styles.paymentEditAmount}>
                      {/* What was paid is stored as typed, in the base currency. */}
                      <MoneyInput size="sm" min={0} currency={baseCurrency} value={editing.amount} invalid={spend.blocked} onChange={(amount) => setEditing({ ...editing, amount })} ariaLabel={t("common.amount")} />
                      <ActionButton intent="save" size="sm" onClick={() => saveEdit(p)} disabled={paymentUnchanged || !!dateError || spend.blocked} aria-label={t("common.save")} title={paymentUnchanged ? t("common.nothingChanged") : t("common.save")}>
                        <FiCheck size={14} />
                      </ActionButton>
                      <ActionButton intent="cancel" size="sm" onClick={() => setEditing(null)} aria-label={t("common.cancel")} title={t("common.cancel")}>
                        <FiX size={14} />
                      </ActionButton>
                    </div>
                    <SpendNote check={spend} onLeave={onClose} />
                    <UnchangedHint show={paymentUnchanged} />
                    <DeleteButton
                      opensConfirm
                      size="sm"
                      className="align-self-start"
                      onClick={() => {
                        setEditing(null);
                        setConfirmingDelete(p.id);
                      }}
                    />
                  </div>
                );
              }

              if (confirmingDelete === p.id) {
                return (
                  /* Confirmed in place: it also deletes the expense the payment wrote, but a modal is not stacked on a modal. */
                  <div key={p.id} id={`payment-${p.id}`} className={styles.paymentRow}>
                    {/* A payment with no expense behind it deletes nothing else —
                        say so, since the usual warning names an expense. */}
                    <span className={styles.paymentWarn}>
                      {p.together
                        ? t("bills.ahead.deleteConfirm", { periods: periodsOf(p) })
                        : p.covers?.length
                        ? t("bills.clear.deleteConfirm", { count: p.covers.length })
                        : t(p.transactionId ? "bills.deletePaymentConfirm" : "bills.deletePaymentNoTxConfirm")}
                      {deleteGuard.locked && <span className="d-block text-body-secondary">{deleteGuard.reason}</span>}
                    </span>
                    <ActionButton
                      intent="destroy"
                      size="sm"
                      disabled={deleteGuard.locked}
                      onClick={() => {
                        onDeletePayment(p);
                        setConfirmingDelete(null);
                      }}
                    >
                      {t("common.delete")}
                    </ActionButton>
                    <ActionButton intent="cancel" size="sm" onClick={() => setConfirmingDelete(null)}>
                      {t("common.cancel")}
                    </ActionButton>
                  </div>
                );
              }

              const row = <BillPaymentLine bill={bill} payment={p} formatCurrency={formatCurrency} />;
              const look = `${styles.paymentRow} ${focusedPayment === p.id ? styles.paymentRowFocused : ""}`;
              // One a clearing closed has nothing of its own to change.
              return p.coveredBy ? (
                <div key={p.id} id={`payment-${p.id}`} className={look}>
                  {row}
                </div>
              ) : (
                <button key={p.id} id={`payment-${p.id}`} type="button" className={look} title={t("bills.changePayment")} onClick={() => startEdit(p)}>
                  {row}
                  <FiEdit2 className={styles.paymentMore} aria-hidden />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
