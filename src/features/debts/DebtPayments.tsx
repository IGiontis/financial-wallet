import { useId, useState } from "react";
import { FormFeedback } from "reactstrap";
import { useTranslation } from "react-i18next";
import { FiArrowDownLeft, FiArrowUpRight, FiEdit2, FiGift, FiRotateCcw, FiSlash, FiX } from "react-icons/fi";
import { toast } from "react-toastify";
import { ActionButton, DeleteButton } from "../../shared/buttons";
import { DateField } from "../../shared/components/DateField";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { usePendingRecords } from "../../shared/hooks/usePendingRecords";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { dateFormat, firestoreToDate, happenedDayError, parseISODay, toISODay, todayISO } from "../../shared/utils/dates";
import { answerOrLetGo } from "../../shared/utils/pendingRecords";
import { asNumber } from "../../shared/utils/sameValues";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import type { DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";
import { accountMissing, chosenAccount } from "../accounts/accountsUtils";
import { SpendNote } from "../accounts/SpendNote";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { useSpendCheck, type ReplacedRecord } from "../accounts/useSpendCheck";
import { MoneyMovedPicker } from "./MoneyMovedPicker";
import { PaymentNote } from "./PaymentNote";
import { forgivenTag, loanSplits } from "./debtsUtils";
import { moneyMovedName } from "./moneyMovedName";
import { useDeleteRepayment, useUpdateRepayment } from "./useDebts";
import styles from "./css/DebtsPage.module.css";
import { toastDeleted } from "../../shared/feedback/toastDeleted";

// The local calendar day: `toISOString()` is still yesterday in Greece until three in the morning.

/** How many payments show before «Δες και τις N». One more than that is shown rather than asked for. */
const LATEST = 3;

/**
 * The amount and the day of one repayment — for a new one, or for correcting
 * one typed wrong.
 *
 * One panel for both, so that recording and correcting look and behave the
 * same. Delete lives in here rather than on the row: it used to be a small ✕
 * beside every amount, one mis-tap from gone with nothing to confirm it.
 * Opening the payment first is the confirmation.
 */
function PaymentPanel({
  amount,
  date,
  saving,
  onAmount,
  onDate,
  onSave,
  onCancel,
  onDelete,
  account,
  onAccount,
  income,
  notes,
  onNotes,
  unchanged = false,
  storedDate,
  stored,
}: {
  amount: string;
  date: string;
  /** The repayment's day as stored ("yyyy-MM-dd"): kept, it is never refused, even if in the future. */
  storedDate?: string;
  /** The repayment as it stands, when its money went through a card. */
  stored?: ReplacedRecord;
  notes: string;
  /** A correction that would save nothing new (`useFormChanged`): Save waits, with the hint. */
  unchanged?: boolean;
  onNotes: (value: string) => void;
  /** The card or cash it went through; "" for no particular one. Undefined: an older repayment that names none. */
  account: string | undefined;
  onAccount: (id: string | undefined) => void;
  /** Money coming in (repaid to me) rather than going out — the picker words itself to match. */
  income: boolean;
  saving: boolean;
  onAmount: (value: string) => void;
  onDate: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const { baseCurrency } = useCurrencyConverter();
  const deleteGuard = useOfflineGuard("delete");
  const dateId = useId();
  const value = parseFloat(amount);
  const amountValid = Number.isFinite(value) && value > 0;
  // A repayment happened: today or earlier — the day it already had may stay.
  const dateError = happenedDayError(date, new Date(), storedDate);
  const valid = amountValid && parseISODay(date) !== null && !dateError;
  // «Ναι» needs its card (item 97a) — an older repayment that names none is asked for one.
  const places = useAccountList();
  const cardMissing = account !== undefined && accountMissing(places, account, stored?.accountId);
  const [tried, setTried] = useState(false);
  // Only money I pay leaves a card, and only the difference is asked of it (rule 22).
  const spend = useSpendCheck(income || account === undefined ? undefined : chosenAccount(places, account, stored?.accountId), value, { day: parseISODay(date), replaces: stored });

  return (
    <div className={styles.paymentPanel}>
      {/* WHERE before HOW MUCH (owner, 2026-11-12). Which card it left or
          reached, as on any transaction — it moves that card. Or none: settled
          without money changing hands. The picker asks that as its own question. */}
      <div className={styles.paymentAccount}>
        <MoneyMovedPicker value={account} onChange={onAccount} income={income} invalid={tried} replaces={stored} />
      </div>
      {/* Two fields to a row: at 375px a third squeezes the amount out of sight. */}
      <div className={styles.paymentFields}>
        <MoneyInput size="sm" min={0} currency={baseCurrency} value={amount} invalid={((tried || amount !== "") && !amountValid) || spend.blocked} onChange={onAmount} ariaLabel={t("common.amount")} required>
          {!amountValid && <FormFeedback>{t(amount === "" ? "validation.amountRequired" : "validation.amountPositive")}</FormFeedback>}
        </MoneyInput>
        {/* The app's own calendar, like every other date in it — not the
            browser's, which opens from a small icon and looks different on
            every phone. */}
        <div>
          <label htmlFor={dateId} className="visually-hidden">
            {t("debts.when")}
          </label>
          <DateField id={dateId} small happened value={date} onChange={onDate} placeholder={t("debts.when")} invalid={!!dateError || (tried && !parseISODay(date))} />
          {dateError ? <div className="invalid-feedback d-block">{t(dateError)}</div> : tried && !parseISODay(date) && <div className="invalid-feedback d-block">{t("validation.dateRequired")}</div>}
        </div>
      </div>
      <SpendNote check={spend} className="mb-2" />
      <PaymentNote value={notes} onChange={onNotes} className="mb-2" small />
      <div className={styles.paymentButtons}>
        <ActionButton
          intent="save"
          size="sm"
          onClick={() => {
            // Always pressable (R45): with something missing it refuses and the field says what.
            if (cardMissing || !valid) return setTried(true);
            if (spend.blocked) return;
            onSave();
          }}
          disabled={saving || unchanged}
        >
          {t("common.save")}
        </ActionButton>
        {/* Asks first («Διαγραφή;»), on the page — the one dialog there is. */}
        {onDelete && (
          <DeleteButton size="sm" onClick={onDelete} disabled={deleteGuard.locked} title={deleteGuard.reason} />
        )}
        {/* A cross rather than a word: at 375px "Cancel" beside the other two
            fell onto a line of its own. Tapping the row again closes it too. */}
        <ActionButton intent="cancel" size="sm" onClick={onCancel} className={styles.paymentClose} aria-label={t("common.cancel")} title={t("common.cancel")}>
          <FiX size={15} aria-hidden />
        </ActionButton>
      </div>
      <UnchangedHint show={unchanged} className="d-block mt-1" />
      {onDelete && deleteGuard.reason && <div className={styles.paymentHint}>{deleteGuard.reason}</div>}
    </div>
  );
}

/**
 * A debt's repayments, newest first: the last three, the rest on a tap, down to where it began. A bank loan's say what
 * of each came off the debt and what was interest, in words and on a thin bar. A tap on one opens its correction in
 * place, one at a time, with the delete inside it.
 */
export function DebtPayments({ debt, formatCurrency, locale }: { debt: DebtWithStatus; formatCurrency: (n: number) => string; locale: string }) {
  const { t } = useTranslation();
  const updateRepayment = useUpdateRepayment();
  const removeRepayment = useDeleteRepayment();
  const accounts = useAccountList();
  const { busy } = usePendingRecords();
  const pending = busy("debts", debt.id);
  const headId = useId();
  const [all, setAll] = useState(false);
  // A correction, saved and deleted once at a time.
  const [runPanel, panelBusy] = useRunOnce();
  // One correction open at a time: two half-finished forms and no way to tell which Save is which.
  const [panel, setPanel] = useState<DebtPayment | null>(null);
  const [panelAmount, setPanelAmount] = useState("");
  const [panelDate, setPanelDate] = useState(todayISO);
  // Which card a repayment went through: an older one's own — or none at all, which it keeps unless one is chosen.
  const [panelAccount, setPanelAccount] = useState<string | undefined>("");
  const [panelNotes, setPanelNotes] = useState("");
  // «No change, no Save»: a correction that changes nothing is not offered. The
  // card answer keeps «none named» apart from «Ναι» with or without a card.
  const cardAnswer = (id: string | undefined) => (id === undefined ? "none" : `card:${id}`);
  const { unchanged: panelUnchanged } = useFormChanged(
    panel ? { amount: panel.amount, date: toISODay(panel.date), account: cardAnswer(panel.accountId), notes: panel.notes } : undefined,
    { amount: asNumber(panelAmount), date: panelDate, account: cardAnswer(panelAccount), notes: panelNotes },
  );

  const dateFmt = dateFormat("day", locale);
  const shortFmt = dateFormat("dayShort", locale);
  const borrowed = debt.direction === "owed_by_me";
  const splits = loanSplits(debt);
  const folds = debt.payments.length > LATEST + 1;
  const whole = all || !folds;
  const shown = whole ? debt.payments : debt.payments.slice(0, LATEST);

  const openEdit = (payment: DebtPayment) => {
    // Tapping the open one again closes it, like any other row that expands.
    if (panel?.id === payment.id) return setPanel(null);
    setPanel(payment);
    setPanelAmount(String(payment.amount));
    setPanelDate(toISODay(payment.date));
    setPanelAccount(payment.accountId);
    setPanelNotes(payment.notes ?? "");
  };

  const savePanel = () => {
    if (panelUnchanged || !panel) return;
    const value = parseFloat(panelAmount);
    const when = parseISODay(panelDate);
    if (!Number.isFinite(value) || value <= 0 || !when) return;
    if (happenedDayError(panelDate, new Date(), toISODay(panel.date))) return;
    if (panelAccount !== undefined && accountMissing(accounts, panelAccount, panel.accountId)) return;
    // As written: the card chosen, or the only place there is. With no places at all, as before.
    const written = panelAccount === undefined || accounts.length === 0 ? panelAccount : chosenAccount(accounts, panelAccount, panel.accountId);
    // `null` when switched off, so the card it had is taken off rather than kept.
    // Never waits for the server (`saveWithoutWaiting`): corrected on screen at
    // once, the panel closes with the toast; a refusal puts it back and
    // `useUpdateRepayment` says so.
    const vars = { paymentId: panel.id, debtId: debt.id, amount: value, date: when, accountId: written ?? null, notes: panelNotes.trim() || null, storedDate: firestoreToDate(panel.date) };
    void runPanel(() => {
      void saveWithoutWaiting(updateRepayment, vars, undefined, [["debts", debt.id]]);
      setPanel(null);
      toast.success(t("toasts.repaymentUpdated"));
    });
  };

  // Online only: returned to `DeleteButton`, which keeps its question up,
  // locked, until the answer — 7 s at most (`answerOrLetGo`); then it lets go,
  // the debt stays disabled and the toast comes with the answer. A failure is
  // said by `useDeleteRepayment`.
  const deletePanelPayment = () =>
    runPanel(() => {
      if (!panel) return;
      const paymentId = panel.id;
      return answerOrLetGo(() => removeRepayment.mutateAsync({ paymentId, debtId: debt.id }), {
        records: [["debts", debt.id]],
        close: () => setPanel((open) => (open?.id === paymentId ? null : open)),
        succeeded: () => toastDeleted(t("toasts.repaymentDeleted")),
      });
    });

  return (
    <section className={styles.block} aria-labelledby={headId}>
      <div className={styles.blockHead}>
        <h3 id={headId} className={styles.blockTitle}>
          {t("debts.tabPayments")}
          {debt.payments.length > 0 && ` · ${debt.payments.length}`}
        </h3>
        {splits && debt.payments.length > 0 && (
          <span className={styles.payKey}>
            <span>
              <i className={styles.keyPrincipal} aria-hidden /> {t("debts.keyPrincipal")}
            </span>
            <span>
              <i className={styles.keyInterest} aria-hidden /> {t("debts.keyInterest")}
            </span>
          </span>
        )}
      </div>
      <ul className={styles.payList} aria-label={t("debts.tabPayments")}>
        {shown.map((payment) => {
          const open = panel?.id === payment.id;
          const split = splits?.get(payment.id);
          // What the money did: out for a debt of mine, in for one owed to me, and neither when none moved.
          const sign = payment.accountId === undefined ? "" : borrowed ? "−" : "+";
          return (
            <li key={payment.id}>
              <button type="button" className={styles.payRow} onClick={() => openEdit(payment)} aria-expanded={open} disabled={pending}>
                <span className={styles.payWhen}>
                  <span>{shortFmt.format(firestoreToDate(payment.date))}</span>
                  <span className={styles.payHow}>
                    {payment.accountId === undefined ? <FiSlash size={11} aria-hidden /> : borrowed ? <FiArrowUpRight size={11} aria-hidden /> : <FiArrowDownLeft size={11} aria-hidden />}
                    {moneyMovedName(payment.accountId, accounts, t)}
                  </span>
                  {payment.notes && <span className={styles.payNote}>«{payment.notes}»</span>}
                </span>
                <span className={`${styles.payAmount} ${sign === "+" ? styles.payIn : ""}`}>
                  {sign}
                  {formatCurrency(payment.amount)}
                </span>
                <FiEdit2 size={13} aria-hidden className={styles.payEdit} />
                {split && payment.amount > 0 && (
                  <>
                    <span className={styles.splitBar} aria-hidden>
                      <span style={{ width: `${(split.principal / payment.amount) * 100}%` }} />
                    </span>
                    <span className={`${styles.paySplit} w-100`}>{t("debts.splitRow", { principal: formatCurrency(split.principal), interest: formatCurrency(split.interest) })}</span>
                  </>
                )}
              </button>
              {open && (
                <PaymentPanel
                  amount={panelAmount}
                  date={panelDate}
                  saving={panelBusy}
                  onAmount={setPanelAmount}
                  onDate={setPanelDate}
                  onSave={savePanel}
                  onCancel={() => setPanel(null)}
                  onDelete={deletePanelPayment}
                  account={panelAccount}
                  onAccount={setPanelAccount}
                  notes={panelNotes}
                  onNotes={setPanelNotes}
                  income={!borrowed}
                  unchanged={panelUnchanged}
                  storedDate={toISODay(payment.date)}
                  stored={payment.accountId === undefined ? undefined : payment}
                />
              )}
            </li>
          );
        })}
        {/* Let go of: in the history like a payment, but not one — no money moved. */}
        {whole && debt.forgiven && (
          <li className={`${styles.payRow} ${styles.payOrigin}`}>
            <span className={styles.payWhen}>
              <span className="d-inline-flex align-items-center gap-1">
                {debt.forgiven.refund ? <FiRotateCcw size={13} aria-hidden /> : <FiGift size={13} aria-hidden />} {t(forgivenTag(debt))}
              </span>
              <span className={styles.paySplit}>
                {dateFmt.format(firestoreToDate(debt.forgiven.date))}
                {debt.forgiven.note ? ` · «${debt.forgiven.note}»` : ""}
              </span>
            </span>
            <span className={styles.payAmount}>{formatCurrency(debt.forgiven.amount)}</span>
          </li>
        )}
        {/* Where it started. Changed through the debt itself, in «Ενέργειες». */}
        {whole && (
          <li className={`${styles.payRow} ${styles.payOrigin}`}>
            <span className={styles.payWhen}>
              <span>{t(borrowed ? "debts.took" : "debts.gave")}</span>
              <span className={styles.paySplit}>{dateFmt.format(firestoreToDate(debt.date))}</span>
            </span>
            <span className={styles.payAmount}>{formatCurrency(debt.amount)}</span>
          </li>
        )}
      </ul>
      {debt.payments.length === 0 && <p className={styles.payEmpty}>{t("debts.noPayments")}</p>}
      {folds && (
        <ActionButton intent="link" className={styles.payAll} aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? t("debts.paymentsLatest", { count: LATEST }) : t("debts.paymentsAll", { count: debt.payments.length })}
        </ActionButton>
      )}
    </section>
  );
}
