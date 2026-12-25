import { useState } from "react";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { Modal, ModalHeader, ModalBody, Badge, Row, Col } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { ActionList, ActionRow } from "../../shared/components/ActionList";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useTranslation } from "react-i18next";
import { toneChip } from "../../shared/utils/tone";
import { FiCheck, FiEdit2, FiFastForward, FiFileText, FiPause, FiPlay, FiRotateCcw, FiX } from "react-icons/fi";
import type { BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";
import { firestoreToDate, parseISODay, toISODay, happenedDayError, dateFormat, formatDay } from "../../shared/utils/dates";
import { DateField } from "../../shared/components/DateField";
import { billOverdue, clearablePeriods, daysUntilDeadline, expectedAmount, getFrequencyLabel, getFrequencyToken, getIntervalCount, mainPayment, monthlyEquivalent, paidThisPeriod, paymentToUndo, sinkingFund, type MonthCell } from "./billsUtils";
import { billStartText } from "./billStartText";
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
}

/** Read-only fact, e.g. "Amount — €25.50". `sub` adds a small qualifier below,
 * e.g. "avg" when a variable bill's amount is a forecast, not a fixed figure. */
function Fact({ label, value, accent, sub }: { label: string; value: string; accent?: string; sub?: string }) {
  return (
    <div className="p-2" style={{ background: "var(--color-background-secondary)", borderRadius: "var(--radius-tile)" }}>
      <div className="text-uppercase text-body-secondary" style={{ fontSize: "var(--fs-caption)", fontWeight: 600, letterSpacing: "0.05em" }}>
        {label}
      </div>
      <div className="fw-semibold" style={{ fontSize: "var(--fs-lead)", color: accent ?? "var(--color-text-primary)" }}>
        {value}
        {sub && (
          <span className="text-body-secondary fw-normal ms-1" style={{ fontSize: "var(--fs-caption)" }}>
            {sub}
          </span>
        )}
      </div>
    </div>
  );
}

export default function BillDetailModal({ bill, categoryLabel, formatCurrency, isBusy, onClose, onMarkPaid, onUndoPayment, onEditPayment, onDeletePayment, onPayPeriod, onSettleOverdue, onClear, onEdit, onDelete, onToggle }: BillDetailModalProps) {
  const { t, i18n } = useTranslation();
  const { baseCurrency } = useCurrencyConverter();
  const freq = getFrequencyLabel(bill);
  const deleteGuard = useOfflineGuard("delete");
  const paid = bill.isPaidThisPeriod;
  const paidDate = bill.payment ? firestoreToDate(bill.payment.paidDate) : undefined;
  // Behind on anything, this period's or an earlier one's, the dialog says so
  // in the card's own words: a grey "Unpaid" over three unpaid months, or a
  // green "Paid" because October happens to be settled, both hid the debt.
  const overdue = billOverdue(bill);
  const behind = overdue.count > 0;
  const tone = behind ? "--color-expense" : paid ? "--color-income" : "--color-goal";
  const fund = sinkingFund(bill);

  const dateFmt = dateFormat("day", i18n.resolvedLanguage ?? "en");

  // Every payment, not a capped preview: this list is now where a mistyped
  // amount or a wrong date gets corrected, so the one you need has to be in it.
  // The months paid together are one payment, and one row: it names them all.
  const history = bill.payments.filter((p) => !(p.together && p.coveredBy)).sort((a, b) => firestoreToDate(b.paidDate).getTime() - firestoreToDate(a.paidDate).getTime());

  // One row at a time is editable or confirming. Two half-finished corrections
  // open at once is a way to save the wrong one.
  const [editing, setEditing] = useState<{ id: string; amount: string; date: string } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  // Tapping a settled month brings you to that payment rather than making you
  // find it: the grid says which one, the list is where it can be changed.
  const [focusedPayment, setFocusedPayment] = useState<string | null>(null);

  const lang = i18n.resolvedLanguage ?? "en";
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
    setFocusedPayment(payment.id);
    startEdit(payment);
    document.getElementById(`payment-${payment.id}`)?.scrollIntoView({ block: "nearest" });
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

  const paidThrough = bill.paidThrough && (
    <div className="fw-semibold mt-1" style={{ fontSize: "var(--fs-small)", color: "var(--color-income-text)" }}>
      ✓ {t("bills.ahead.paidThrough", { until: paidThroughLabel(bill.frequency, bill.paidThrough, lang) })}
    </div>
  );

  return (
    // A step above the default: it opens over the lists of bills (active,
    // late, a category, a "by …" figure), which stay open under it.
    <Modal isOpen toggle={onClose} centered size="md" scrollable zIndex={1060}>
      <ModalHeader toggle={onClose}>
        <span className="d-flex align-items-center gap-2">
          {bill.name}
          <Badge
            color={behind ? "danger" : paid ? "success" : "none"}
            pill
            // Unpaid in the same orange as its pill on the page.
            style={{ fontSize: "var(--fs-caption)", ...(behind || paid ? {} : toneChip("pending")) }}
          >
            {behind
              ? overdue.count > 1
                ? t("bills.chipOverdue", { count: overdue.count, amount: formatCurrency(overdue.total) })
                : t("bills.lateByDays", { count: Math.abs(daysUntilDeadline(bill) ?? 0) })
              : paid
                ? t("bills.paidThisPeriodShort")
                : (billStartText(bill, new Date(), t, i18n.resolvedLanguage ?? "en") ?? t("bills.unpaid"))}
          </Badge>
        </span>
      </ModalHeader>

      <ModalBody>
        <Row className="g-2 mb-3">
          <Col xs={6}>
            {/* Same figure as the list row — the recent average once a variable
                bill has real payments, never the stale original estimate. */}
            <Fact
              label={t("common.amount")}
              value={formatCurrency(expectedAmount(bill))}
              sub={bill.isVariableAmount ? (bill.averagePaidAmount ? t("bills.averageShort") : t("bills.variesLabel")) : undefined}
            />
          </Col>
          <Col xs={6}>
            {/* Same colour scale as the list, so cadence stays recognisable */}
            <Fact label={t("bills.repeats")} value={t(freq.key, { count: freq.count })} accent={`var(${getFrequencyToken(bill)})`} />
          </Col>
          <Col xs={6}>
            <Fact label={t("common.category")} value={categoryLabel} />
          </Col>
          <Col xs={6}>
            {/* Monthly: when it starts, if later — the per-month figure would be the
                amount typed again. Less often: the month's share of it, called that
                (not the year's average with its months off in it, which contradicted
                the amount above). */}
            {bill.frequency === "monthly" && getIntervalCount(bill) === 1 ? (
              <Fact label={t("bills.labelNextDue")} value={bill.nextDueDate ? dateFormat("day", i18n.resolvedLanguage ?? "en").format(bill.nextDueDate) : "—"} />
            ) : (
              <Fact label={t("bills.monthlyShareLabel")} value={formatCurrency(monthlyEquivalent(bill, expectedAmount(bill)))} />
            )}
          </Col>
        </Row>

        {/* Where this bill stands right now */}
        <div
          className="p-3 mb-3"
          style={{
            borderRadius: "var(--radius-card)",
            background: `color-mix(in srgb, var(${tone}) 10%, transparent)`,
            border: `1px solid color-mix(in srgb, var(${tone}) 30%, transparent)`,
          }}
        >
          {/* What is overdue, before this period's own line: how many, since
              when, and what they come to — the late tile's figure for it. */}
          {behind && overdue.oldestDue && (
            <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-1">
              <span className="fw-semibold" style={{ fontSize: "var(--fs-text)", color: "var(--color-expense)" }}>
                ⚠ {t("bills.unpaidSince", { count: overdue.count, date: dateFmt.format(overdue.oldestDue) })} · {formatCurrency(overdue.total)}
              </span>
            </div>
          )}
          {paid && paidDate ? (
            <>
              <div className="fw-semibold mb-1" style={{ fontSize: "var(--fs-text)", color: "var(--color-income)" }}>
                ✓ {t("bills.paidOn", { date: dateFmt.format(paidDate) })}
              </div>
              <div className="text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
                {/* Every part of the period, not the last one: a gym year paid in
                    three was "paid €120". */}
                {t("bills.amountPaid", {
                  amount: paidWith?.together && paidWith.covers ? `${formatCurrency(paidWith.amount)} ${forPeriods(bill, 1 + paidWith.covers.length, t)}` : formatCurrency(paidThisPeriod(bill)),
                })}
                {bill.nextDueDate && <> · {t("bills.nextDue", { date: dateFmt.format(bill.nextDueDate) })}</>}
              </div>
              {/* Paid beyond this period — say so, or the next due date looks
                  like an ordinary one rather than an already-covered gap. */}
              {paidThrough}
            </>
          ) : (
            <>
              <div className="fw-semibold mb-1" style={{ fontSize: "var(--fs-text)", color: "var(--color-goal)" }}>
                {t("bills.notPaidYet")}
              </div>
              <div className="text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
                {bill.nextDueDate ? t("bills.dueOn", { date: dateFmt.format(bill.nextDueDate) }) : t("bills.noDueDateSet")}
                {bill.lastPaidDate && <> · {t("bills.lastPaid", { date: dateFmt.format(bill.lastPaidDate) })}</>}
              </div>
              {paidThrough}
            </>
          )}
        </div>

        {/* What to put by, for bills spaced far enough apart that it matters.
            Strictly a suggestion: the app has no record of anyone's savings, so
            it states a rate and a deadline and claims nothing about a balance.
            It used to show time-elapsed as money-already-saved, which was an
            invented figure. */}
        {fund && !paid && (
          <div className="p-3 mb-3" style={{ borderRadius: "var(--radius-card)", background: "var(--color-background-secondary)" }}>
            <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
              <span className="fw-semibold" style={{ fontSize: "var(--fs-text)" }}>
                🐷 {t("bills.setAsideTitle")}
              </span>
              <span className="fw-semibold" style={{ fontSize: "var(--fs-lead)", fontVariantNumeric: "tabular-nums", color: "var(--color-goal)" }}>
                {t("bills.setAsidePerMonth", { amount: formatCurrency(fund.perMonth) })}
              </span>
            </div>

            {/* Time left, not money put by — and labelled as such. */}
            <div style={{ height: 6, borderRadius: "var(--radius-pill)", background: "var(--color-border-tertiary)", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${Math.round(fund.elapsed * 100)}%`, background: "var(--color-goal)", borderRadius: "var(--radius-mark)", transition: "width 0.3s ease" }} />
            </div>

            <div className="text-body-secondary mt-2" style={{ fontSize: "var(--fs-small)" }}>
              {fund.monthsLeft === 0
                ? t("bills.setAsideThisMonth", { amount: formatCurrency(fund.target), date: dateFmt.format(fund.dueDate) })
                : t("bills.setAsideUntil", { amount: formatCurrency(fund.target), date: dateFmt.format(fund.dueDate), months: fund.monthsLeft })}
            </div>
          </div>
        )}

        {bill.notes && (
          <p className="text-body-secondary mb-3" style={{ fontSize: "var(--fs-text)" }}>
            {bill.notes}
          </p>
        )}

        {/* What can be done to it, before its year and its history: the money ones open their own form. */}
        <ActionList className="mb-3">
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

        <BillYearGrid bill={bill} now={new Date()} formatCurrency={formatCurrency} onPay={(cell) => onPayPeriod(bill, cell)} onOpenPayment={openPaymentFor} />

        {/* Payment history */}
        <div className="text-uppercase text-body-secondary mb-2" style={{ fontSize: "var(--fs-caption)", fontWeight: 600, letterSpacing: "0.06em" }}>
          {t("bills.paymentHistory")}
        </div>

        {history.length === 0 ? (
          <p className="text-body-secondary mb-0" style={{ fontSize: "var(--fs-text)" }}>
            {t("bills.noPaymentsYet")}
          </p>
        ) : (
          <div className={styles.paymentList}>
            {history.map((p) => {
              if (editing?.id === p.id) {
                return (
                  // Two lines (owner's pick «Β», 2026-11-30, R04): the day on its own,
                  // then the amount — the app's one amount field, sign cell and all —
                  // with ✓ and ✕ beside it. Nothing is squeezed on a phone.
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
                  </div>
                );
              }

              if (confirmingDelete === p.id) {
                return (
                  /* Confirmed in place rather than in a second dialog: this also
                     deletes the expense the payment wrote, so it deserves a
                     stop - but not a modal stacked on a modal. */
                  <div key={p.id} id={`payment-${p.id}`} className={styles.paymentRow}>
                    {/* A payment with no expense behind it deletes nothing else —
                        say so, since the usual warning names an expense. */}
                    <span className={styles.paymentWarn}>
                      {p.together
                        ? t("bills.ahead.deleteConfirm", { periods: periodsOf(p) })
                        : p.covers?.length
                        ? t("bills.clear.deleteConfirm", { count: p.covers.length })
                        : t(p.transactionId ? "bills.deletePaymentConfirm" : "bills.deletePaymentNoTxConfirm")}
                    </span>
                    <ActionButton
                      intent="destroy"
                      size="sm"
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

              return (
                <div key={p.id} id={`payment-${p.id}`} className={`${styles.paymentRow} ${focusedPayment === p.id ? styles.paymentRowFocused : ""}`}>
                  <span className={styles.paymentDate}>{formatDay(firestoreToDate(p.paidDate), i18n.resolvedLanguage)}</span>
                  {/* Marked paid with no transaction — "I've paid these" — so the
                      history says why no expense matches it. */}
                  {/* A month a clearing closed (owner, 2026-11-26): its money is on
                      the clearing's own row, so it says so rather than «0,00 €»,
                      and is changed only through that row — deleting the
                      clearing reopens it. */}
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
                  {!p.coveredBy && (
                    <>
                      <button type="button" className={styles.paymentAction} onClick={() => startEdit(p)} aria-label={t("common.edit")} title={t("common.edit")}>
                        <FiEdit2 size={14} />
                      </button>
                      <DeleteButton opensConfirm
                        iconOnly
                        size="sm"
                        onClick={() => {
                          setEditing(null);
                          setConfirmingDelete(p.id);
                        }}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </ModalBody>

      <DialogFooter main>
        {/* Settled for now, the next one can still be paid early. No figure on the button: the form lets you change it. */}
        <ActionButton intent="confirm" onClick={() => onMarkPaid(bill)} disabled={isBusy}>
          {paid ? <FiFastForward size={15} className="me-1" aria-hidden /> : <FiCheck size={16} className="me-1" aria-hidden />}
          {t(paid ? "bills.payAhead" : "bills.payNow")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}
