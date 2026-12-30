import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiArrowDownLeft, FiArrowUpRight, FiEdit2, FiGift, FiRotateCcw, FiSlash } from "react-icons/fi";
import { ActionButton } from "../../shared/buttons";
import { usePendingRecords } from "../../shared/hooks/usePendingRecords";
import { useGrow } from "../../shared/motion/onArrival";
import type { DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";
import { dateFormat, firestoreToDate, formatDayNear } from "../../shared/utils/dates";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { DebtPaymentModal } from "./DebtPaymentModal";
import { forgivenTag, loanSplits } from "./debtsUtils";
import { moneyMovedName } from "./moneyMovedName";
import styles from "./css/DebtsPage.module.css";

/** How many payments show before «Δες και τις N». One more than that is shown rather than asked for. */
const LATEST = 3;

/**
 * A debt's repayments, newest first: the last three, the rest on a tap. A bank loan's say what of each came off the debt and what
 * was interest. A tap on one opens it in its window (`DebtPaymentModal`).
 */
export function DebtPayments({ debt, formatCurrency, locale }: { debt: DebtWithStatus; formatCurrency: (n: number) => string; locale: string }) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const accounts = useAccountList();
  const { busy } = usePendingRecords();
  const pending = busy("debts", debt.id);
  const headId = useId();
  const [all, setAll] = useState(false);
  // The one repayment open in its window.
  const [open, setOpen] = useState<DebtPayment | null>(null);

  const dateFmt = dateFormat("day", locale);
  const borrowed = debt.direction === "owed_by_me";
  const splits = loanSplits(debt);
  const folds = debt.payments.length > LATEST + 1;
  const whole = all || !folds;
  const shown = whole ? debt.payments : debt.payments.slice(0, LATEST);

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
          const split = splits?.get(payment.id);
          // What the money did: out for a debt of mine, in for one owed to me, and neither when none moved.
          const sign = payment.accountId === undefined ? "" : borrowed ? "−" : "+";
          return (
            <li key={payment.id}>
              <button type="button" className={styles.payRow} onClick={() => setOpen(payment)} aria-haspopup="dialog" disabled={pending}>
                <span className={styles.payWhen}>
                  <span>{formatDayNear(firestoreToDate(payment.date), locale)}</span>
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
                      <span ref={across} style={{ width: `${(split.principal / payment.amount) * 100}%` }} />
                    </span>
                    <span className={`${styles.paySplit} w-100`}>{t("debts.splitRow", { principal: formatCurrency(split.principal), interest: formatCurrency(split.interest) })}</span>
                  </>
                )}
              </button>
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
      {open && <DebtPaymentModal debt={debt} payment={open} formatCurrency={formatCurrency} locale={locale} onClose={() => setOpen(null)} />}
    </section>
  );
}
