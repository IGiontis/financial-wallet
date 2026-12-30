import { useState } from "react";
import { Modal, ModalHeader, ModalBody } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { ActionList, ActionRow } from "../../shared/components/ActionList";
import { ActionsButton } from "../../shared/components/ActionsButton";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { SteadyScreens } from "../../shared/components/SteadyScreens";
import { ViewBack } from "../../shared/components/ViewBack";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useWindowViews } from "../../shared/hooks/useWindowViews";
import { useTranslation } from "react-i18next";
import { toneChip } from "../../shared/utils/tone";
import { FiCalendar, FiCheck, FiEdit2, FiFastForward, FiFileText, FiPause, FiPlay, FiRotateCcw } from "react-icons/fi";
import type { BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate, dateFormat, sameDay, startOfDay } from "../../shared/utils/dates";
import { amountOwedNow, billOverdue, clearablePeriods, expectedAmount, getFrequencyLabel, getIntervalCount, isInGracePeriod, mainPayment, monthlyEquivalent, paidThisPeriod, paymentToUndo, billHistory, supportsMonthStrip, type MonthCell } from "./billsUtils";
import { billPauseText, billStartText } from "./billStartText";
import { forPeriods, paidThroughLabel } from "./billPeriodText";
import { BillPaymentLine } from "./BillPaymentLine";
import { BillPayments } from "./BillPayments";
import { BillPaymentsHead } from "./BillPaymentsHead";
import { BillYearGrid } from "./BillYearGrid";
import styles from "./css/BillsPage.module.css";
import { DeleteButton } from "../../shared/components/DeleteButton";
import { sameValues } from "../../shared/utils/sameValues";
import { RollingFigure } from "../../shared/motion/RollingFigure";

/** The payments shown before «Όλες». */
const PAYMENTS_SHOWN = 3;

/** To read, what can be done, and its payments to pay or correct: each one press further in. */
const VIEWS = ["bill", "actions", "payments"] as const;
export type BillWindowView = (typeof VIEWS)[number];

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
  /** The view it opens on: something pressed there was cancelled. */
  opensOn?: BillWindowView;
}

/**
 * One bill's window. It opens to be read and nothing in it changes anything: what it asks and until when, this year, its last
 * payments. What can be done to it is another view of the same window, behind «Ενέργειες», and its payments one more behind that.
 */
export default function BillDetailModal({ bill, categoryLabel, formatCurrency, isBusy, onClose, onMarkPaid, onUndoPayment, onEditPayment, onDeletePayment, onPayPeriod, onSettleOverdue, onClear, onEdit, onDelete, onToggle, opensOn = "bill" }: BillDetailModalProps) {
  const { t, i18n } = useTranslation();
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

  const { view, depth, turnTo, back, toActions } = useWindowViews(VIEWS, opensOn);
  const [allPayments, setAllPayments] = useState(false);

  const dateFmt = dateFormat("day", lang);

  const history = billHistory(bill);
  const payments = allPayments ? history : history.slice(0, PAYMENTS_SHOWN);
  // This period may have been paid with others: then the money is on their one payment.
  const paidWith = bill.payment && mainPayment(bill.payment, bill.payments);
  const hasMonths = supportsMonthStrip(bill);

  return (
    // A step above the default: it opens over the lists of bills (active,
    // late, a category, a "by …" figure), which stay open under it.
    <Modal isOpen toggle={onClose} centered size="md" scrollable zIndex={1060}>
      <SteadyScreens step={view} depth={depth} />
      {view === "bill" ? (
        <ModalHeader toggle={onClose}>{bill.name}</ModalHeader>
      ) : (
        <ModalHeader toggle={onClose}>
          <ViewBack {...back} />
          {t(view === "payments" ? "bills.paymentsView" : "common.actions")}
        </ModalHeader>
      )}

      {view === "actions" && (
        <ModalBody key="actions">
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
            {(hasMonths || history.length > 0) && (
              <ActionRow icon={<FiCalendar />} label={t("bills.paymentsView")} line={t(hasMonths ? "bills.paymentsLine" : "bills.paymentsFixLine")} onClick={() => turnTo("payments")} disabled={isBusy} />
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
      )}

      {view === "payments" && (
        <ModalBody key="payments" className={styles.detailBody}>
          <p className="text-body-secondary mb-0">{bill.name}</p>
          <BillPayments bill={bill} formatCurrency={formatCurrency} onClose={onClose} onPayPeriod={onPayPeriod} onEditPayment={onEditPayment} onDeletePayment={onDeletePayment} />
        </ModalBody>
      )}

      {view === "bill" && (
        <>
        <ModalBody key="bill" className={styles.detailBody}>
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

          <BillYearGrid bill={bill} now={now} formatCurrency={formatCurrency} />

          <div>
          <BillPaymentsHead total={history.length} few={PAYMENTS_SHOWN} all={allPayments} onAll={setAllPayments} />
          {history.length === 0 ? (
            <p className="text-body-secondary mb-0" style={{ fontSize: "var(--fs-text)" }}>
              {t("bills.noPaymentsYet")}
            </p>
          ) : (
            <div className={styles.paymentList}>
              {payments.map((p) => (
                <div key={p.id} id={`payment-${p.id}`} className={styles.paymentRow}>
                  <BillPaymentLine bill={bill} payment={p} formatCurrency={formatCurrency} />
                </div>
              ))}
            </div>
          )}
          </div>
        </ModalBody>

        <DialogFooter main>
          <ActionsButton {...toActions} />
          {/* Settled for now, the next one can still be paid early. No figure on the button: the form lets you change it. */}
          <ActionButton intent="confirm" onClick={() => onMarkPaid(bill)} disabled={isBusy}>
            {paid ? <FiFastForward size={15} className="me-1" aria-hidden /> : <FiCheck size={16} className="me-1" aria-hidden />}
            {t(paid ? "bills.payAhead" : "bills.payShort")}
          </ActionButton>
        </DialogFooter>
        </>
      )}
    </Modal>
  );
}
