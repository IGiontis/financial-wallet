import { useEffect, useRef, useState } from "react";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { Modal, ModalHeader, ModalBody, Badge } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { ActionList, ActionRow } from "../../shared/components/ActionList";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useTranslation } from "react-i18next";
import { toneChip } from "../../shared/utils/tone";
import { FiCheck, FiChevronLeft, FiChevronRight, FiEdit2, FiFastForward, FiFileText, FiPause, FiPlay, FiRotateCcw, FiX } from "react-icons/fi";
import type { BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate, parseISODay, toISODay, happenedDayError, dateFormat, formatDay, sameDay, startOfDay } from "../../shared/utils/dates";
import { DateField } from "../../shared/components/DateField";
import { amountOwedNow, billOverdue, clearablePeriods, expectedAmount, getFrequencyLabel, getIntervalCount, isInGracePeriod, mainPayment, monthlyEquivalent, paidThisPeriod, paymentToUndo, type MonthCell } from "./billsUtils";
import { billPauseText, billStartText } from "./billStartText";
import { forPeriods, paidThroughLabel, periodsLabel, settledSpans } from "./billPeriodText";
import { BillYearGrid } from "./BillYearGrid";
import styles from "./css/BillsPage.module.css";
import { DeleteButton } from "../../shared/components/DeleteButton";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { asNumber, sameValues } from "../../shared/utils/sameValues";
import { SpendNote } from "../accounts/SpendNote";
import { useMoneyAccounts } from "../accounts/useMoneyAccounts";
import { accountOf, mainAccount } from "../accounts/accountsUtils";
import { useSpendCheck } from "../accounts/useSpendCheck";
import { RollingFigure } from "../../shared/motion/RollingFigure";

/** The payments shown before «Όλες». */
const PAYMENTS_SHOWN = 3;

interface BillDetailModalProps {
  bill: BillWithStatus;
  categoryLabel: string;
  formatCurrency: (n: number) => string;
  isBusy: boolean;
  onClose: () => void;
  onMarkPaid: (bill: BillWithStatus) => void;
  onUndoPayment: (bill: BillWithStatus) => void;
  /** Correct one recorded payment - its amount, its date, or both. */
  onEditPayment: (payment: BillPayment, changes: { amount?: number; paidDate?: Date }) => void;
  /** Remove one recorded payment, and the expense it wrote. */
  onDeletePayment: (payment: BillPayment) => void;
  /** Settle a specific month, chosen from the year grid. */
  onPayPeriod: (bill: BillWithStatus, cell: MonthCell) => void;
  /** "I've paid these": mark the overdue periods paid without a transaction. */
  onSettleOverdue: (bill: BillWithStatus) => void;
  /** «Ήρθε εκκαθαριστικό»: one final figure for several unpaid months (`ClearBillModal`). Absent: not offered. */
  onClear?: (bill: BillWithStatus) => void;
  onEdit: (bill: BillWithStatus) => void;
  onDelete: (bill: BillWithStatus) => void;
  /** Off for now, or back on (the page's toggle, with its toast). */
  onToggle: (bill: BillWithStatus, active: boolean) => void;
  /** Opens on its actions: one of them was cancelled. */
  onActions?: boolean;
}

/**
 * One bill's window. It opens to be read: what it asks and until when, this year, its last payments. What can be done to it is
 * a second view of the same window, behind «Ενέργειες».
 */
export default function BillDetailModal({ bill, categoryLabel, formatCurrency, isBusy, onClose, onMarkPaid, onUndoPayment, onEditPayment, onDeletePayment, onPayPeriod, onSettleOverdue, onClear, onEdit, onDelete, onToggle, onActions = false }: BillDetailModalProps) {
  const { t, i18n } = useTranslation();
  const { baseCurrency } = useCurrencyConverter();
  const freq = getFrequencyLabel(bill);
  const deleteGuard = useOfflineGuard("delete");
  const paid = bill.isPaidThisPeriod;
  const paidDate = bill.payment ? firestoreToDate(bill.payment.paidDate) : undefined;
  // Behind on this period or an earlier one, the dialog says so in the card's own words, even when this period is paid.
  const overdue = billOverdue(bill);
  const behind = overdue.count > 0;
  const grace = isInGracePeriod(bill);
  const now = new Date();
  const lang = i18n.resolvedLanguage ?? "en";
  const paidSum = paidThisPeriod(bill);
  // The figure of the bill's card: what it asks now, what this period's payments came to, or what it usually is.
  const estimate = !!bill.isVariableAmount && (behind || !paid || paidSum === 0);
  const figure = behind ? amountOwedNow(bill, now) : paid && paidSum > 0 ? paidSum : expectedAmount(bill);
  const starts = billStartText(bill, now, t, lang);
  const paused = billPauseText(bill, t, lang);
  const monthly = bill.frequency === "monthly" && getIntervalCount(bill) === 1;
  // Less often than monthly, or more: what it comes to a month, off the amount above and not the year's average.
  const share = `${bill.isVariableAmount || bill.frequency === "weekly" ? "~" : ""}${formatCurrency(monthlyEquivalent(bill, expectedAmount(bill)))}`;
  const about = [categoryLabel, t(freq.key, { count: freq.count }), !monthly && t("bills.sharePerMonth", { amount: share })].filter(Boolean).join(" · ");

  const [actions, setActions] = useState(onActions);
  const [allPayments, setAllPayments] = useState(false);
  const wayBack = useRef<HTMLButtonElement>(null);
  const toActions = useRef<HTMLSpanElement>(null);
  const turned = useRef(false);
  // The keyboard follows to the other view.
  useEffect(() => {
    if (!turned.current) return;
    (actions ? wayBack.current : toActions.current?.closest("button"))?.focus();
  }, [actions]);
  const turnTo = (next: boolean) => {
    turned.current = true;
    setActions(next);
  };

  const dateFmt = dateFormat("day", lang);

  // Every payment, not a capped preview: a mistyped amount or a wrong date is corrected in this list. The months paid
  // together are one payment, and one row: it names them all.
  const history = bill.payments.filter((p) => !(p.together && p.coveredBy)).sort((a, b) => firestoreToDate(b.paidDate).getTime() - firestoreToDate(a.paidDate).getTime());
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
  // This period may have been paid with others: then the money is on their one payment.
  const paidWith = bill.payment && mainPayment(bill.payment, bill.payments);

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

  if (actions)
    return (
      <Modal isOpen toggle={onClose} centered size="md" scrollable zIndex={1060}>
        <ModalHeader toggle={onClose}>
          <button ref={wayBack} type="button" className={styles.viewBack} onClick={() => turnTo(false)} aria-label={t("common.back")} title={t("common.back")}>
            <FiChevronLeft aria-hidden />
          </button>
          {t("common.actions")}
        </ModalHeader>
        <ModalBody>
          {/* Whose they are: the title names the view. */}
          <p className="text-body-secondary mb-2">{bill.name}</p>
          <ActionList>
            {paid && (
              <ActionRow icon={<FiRotateCcw />} label={t("bills.undoPayment")} line={t(paymentToUndo(bill)?.transactionId ? "bills.undoLine" : "bills.undoLineNoExpense")} onClick={() => onUndoPayment(bill)} disabled={isBusy} />
            )}
            {/* Months the bank paid and the app was never told of: marked paid with no transaction, so the balance does not lose the money twice. */}
            {behind && <ActionRow icon={<FiCheck />} label={t("bills.settleOverdue")} line={t("bills.settleOverdueLine")} onClick={() => onSettleOverdue(bill)} disabled={isBusy} />}
            {/* Only with months owed and a bill paid in one go per period (`clearablePeriods`). */}
            {onClear && clearablePeriods(bill).length > 0 && (
              <ActionRow icon={<FiFileText />} label={t("bills.clear.action")} line={t("bills.clear.actionHint")} onClick={() => onClear(bill)} disabled={isBusy} />
            )}
            <ActionRow icon={<FiEdit2 />} label={t("common.edit")} line={t("bills.editLine")} onClick={() => onEdit(bill)} disabled={isBusy} />
            <ActionRow
              icon={bill.isActive ? <FiPause /> : <FiPlay />}
              label={t(bill.isActive ? "bills.actionPause" : "bills.actionResume")}
              line={t(bill.isActive ? "bills.pauseLine" : "bills.resumeLine")}
              onClick={() => onToggle(bill, !bill.isActive)}
              disabled={isBusy}
            />
            <DeleteButton row opensConfirm onClick={() => onDelete(bill)} disabled={isBusy || deleteGuard.locked} title={deleteGuard.reason} />
          </ActionList>
        </ModalBody>
      </Modal>
    );

  return (
    // A step above the default: it opens over the lists of bills (active,
    // late, a category, a "by …" figure), which stay open under it.
    <Modal isOpen toggle={onClose} centered size="md" scrollable zIndex={1060}>
      <ModalHeader toggle={onClose}>{bill.name}</ModalHeader>

      <ModalBody className={styles.detailBody}>
        {/* What it asks, and where it stands. */}
        <div className={styles.standing} style={toneChip(behind ? "expense" : paid ? "income" : "goal")}>
          <div className={styles.standingFigure}>
            {estimate ? "~" : ""}
            <RollingFigure>{formatCurrency(figure)}</RollingFigure>
            {estimate && <span className={styles.standingSub}>{t(bill.averagePaidAmount ? "bills.averageShort" : "bills.variesLabel")}</span>}
          </div>
          {behind && overdue.oldestDue && (
            <div className="fw-semibold">
              ⚠ {t("bills.unpaidSince", { count: overdue.count, date: dateFmt.format(overdue.oldestDue) })}
              {/* This period's own is in the figure too, once its day has come. */}
              {!sameValues(overdue.total, figure) && <> · {formatCurrency(overdue.total)}</>}
            </div>
          )}
          {paid && paidDate ? (
            <>
              <div className="fw-semibold">✓ {t("bills.paidOn", { date: dateFmt.format(paidDate) })}</div>
              <div className={styles.standingLine}>
                {paidWith?.together && paidWith.covers && <>{t("bills.amountPaid", { amount: `${formatCurrency(paidWith.amount)} ${forPeriods(bill, 1 + paidWith.covers.length, t)}` })} · </>}
                {bill.nextDueDate && t("bills.nextDue", { date: dateFmt.format(bill.nextDueDate) })}
              </div>
            </>
          ) : (
            <>
              {(grace || !behind) && <div className="fw-semibold">
                {grace && bill.deadline ? (
                  <>
                    {t("bills.stripWaiting")} · {t("bills.payableUntil", { date: dateFmt.format(bill.deadline) })}
                  </>
                ) : (
                  (starts ?? paused ?? t(bill.isActive ? "bills.notPaidYet" : "bills.offTag"))
                )}
              </div>}
              {/* Late on this very period: its day is in the line above. */}
              {!starts && (grace || !behind || (bill.nextDueDate && bill.nextDueDate >= startOfDay(now))) && (
                <div className={styles.standingLine}>
                  {!bill.nextDueDate ? t("bills.noDueDateSet") : grace && sameDay(bill.nextDueDate, now) ? t("bills.dueToday") : t(grace ? "bills.fellDueOn" : "bills.dueOn", { date: dateFmt.format(bill.nextDueDate) })}
                </div>
              )}
            </>
          )}
          {/* Paid beyond this period — say so, or the next due date looks
              like an ordinary one rather than an already-covered gap. */}
          {bill.paidThrough && <div className={styles.standingLine}>✓ {t("bills.ahead.paidThrough", { until: paidThroughLabel(bill.frequency, bill.paidThrough, lang) })}</div>}
        </div>

        <div className="text-body-secondary">{about}</div>

        {bill.notes && <p className="mb-0">{bill.notes}</p>}

        <BillYearGrid bill={bill} now={now} formatCurrency={formatCurrency} onPay={(cell) => onPayPeriod(bill, cell)} onOpenPayment={openPaymentFor} />

        <div>
        <div className={styles.partHead}>
          <span className={styles.partTitle}>{t(history.length > PAYMENTS_SHOWN ? "bills.lastPayments" : "bills.paymentHistory")}</span>
          {history.length > PAYMENTS_SHOWN && (
            <ActionButton intent="link" size="sm" className="p-0 text-decoration-none" aria-expanded={allPayments} onClick={() => setAllPayments(!allPayments)}>
              {allPayments ? t("bills.fewerPayments") : t("bills.allPayments", { count: history.length })}
            </ActionButton>
          )}
        </div>
        {history.length === 0 ? (
          <p className="text-body-secondary mb-0" style={{ fontSize: "var(--fs-text)" }}>
            {t("bills.noPaymentsYet")}
          </p>
        ) : (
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

              const row = (
                <>
                  <span className={styles.paymentDate}>{formatDay(firestoreToDate(p.paidDate), i18n.resolvedLanguage)}</span>
                  {/* Marked paid with no transaction — "I've paid these" — so the
                      history says why no expense matches it. */}
                  {/* A month a clearing closed: its money is on the clearing's own row, so it says so rather than «0,00 €», and is changed
                     only through that row; deleting the clearing reopens it. */}
                  {p.coveredBy ? (
                    <Badge pill color="secondary-subtle" className="text-secondary-emphasis fw-normal" style={{ fontSize: "var(--fs-caption)" }}>
                      {t("bills.clear.covered")}
                    </Badge>
                  ) : p.covers?.length ? (
                    <Badge pill color="secondary-subtle" className="text-secondary-emphasis fw-normal" style={{ fontSize: "var(--fs-caption)" }}>
                      {p.together ? `${forPeriods(bill, 1 + p.covers.length, t)}: ${periodsOf(p)}` : t("bills.clear.clearingFor", { count: 1 + p.covers.length })}
                    </Badge>
                  ) : (
                    !p.transactionId && (
                      <Badge pill color="secondary-subtle" className="text-secondary-emphasis fw-normal" style={{ fontSize: "var(--fs-caption)" }}>
                        {t("bills.noTransaction")}
                      </Badge>
                    )
                  )}
                  <span className={styles.paymentAmount}>{p.coveredBy ? "—" : formatCurrency(p.amount)}</span>
                </>
              );
              const look = `${styles.paymentRow} ${focusedPayment === p.id ? styles.paymentRowFocused : ""}`;
              // One a clearing closed has nothing of its own to change.
              return p.coveredBy ? (
                <div key={p.id} id={`payment-${p.id}`} className={look}>
                  {row}
                </div>
              ) : (
                <button key={p.id} id={`payment-${p.id}`} type="button" className={look} title={t("bills.changePayment")} onClick={() => startEdit(p)}>
                  {row}
                  <FiChevronRight className={styles.paymentMore} aria-hidden />
                </button>
              );
            })}
          </div>
        )}
        </div>
      </ModalBody>

      <DialogFooter main>
        <ActionButton intent="secondary" onClick={() => turnTo(true)}>
          <span ref={toActions}>{t("common.actions")}</span>
        </ActionButton>
        {/* Settled for now, the next one can still be paid early. No figure on the button: the form lets you change it. */}
        <ActionButton intent="confirm" onClick={() => onMarkPaid(bill)} disabled={isBusy}>
          {paid ? <FiFastForward size={15} className="me-1" aria-hidden /> : <FiCheck size={16} className="me-1" aria-hidden />}
          {t(paid ? "bills.payAhead" : "bills.payShort")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}
