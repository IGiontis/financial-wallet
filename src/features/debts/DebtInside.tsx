import { useTranslation } from "react-i18next";
import { FiMoreHorizontal, FiPlus } from "react-icons/fi";
import { ActionButton } from "../../shared/buttons";
import { HeroCard } from "../../shared/components/HeroCard";
import { MoneyTile } from "../../shared/components/MoneyTile";
import { usePendingRecords } from "../../shared/hooks/usePendingRecords";
import { dateFormat, firestoreToDate } from "../../shared/utils/dates";
import type { DebtWithStatus } from "../../shared/types/IndexTypes";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { DebtPayments } from "./DebtPayments";
import { PayMore, RateWatch } from "./DebtWhatIf";
import { wholePercent } from "../../shared/utils/rounding";
import { clearedPercent, currentRate, debtName, forgivenTag, isFloating, loanPayoff, loanReceipt, loanState, type ReceiptLine } from "./debtsUtils";
import { moneyMovedName } from "./moneyMovedName";
import styles from "./css/DebtsPage.module.css";
import { RollingFigure } from "../../shared/motion/RollingFigure";

export interface DebtActions {
  /** Record a repayment, the wizard opening on this figure. */
  onRecord: (amount: number) => void;
  onActions: () => void;
}

/** «+ Επιστροφή» — or «Ήρθε» for money owed to you — and «Ενέργειες»: what a debt's hero and its card end with. */
export function DebtButtons({ debt, formatCurrency, onRecord, onActions }: { debt: DebtWithStatus; formatCurrency: (n: number) => string } & DebtActions) {
  const { t } = useTranslation();
  const { busy } = usePendingRecords();
  const pending = busy("debts", debt.id);
  const borrowed = debt.direction === "owed_by_me";
  const loan = loanState(debt);
  // On a loan the month's payment — the thing actually being paid — or what is left, if that is less.
  const due = loan && !debt.isSettled ? Math.min(loan.instalment, debt.remaining) : undefined;
  return (
    <div className={styles.debtButtons}>
      {!debt.isSettled && (
        <ActionButton intent="confirm" onClick={() => onRecord(due ?? debt.remaining)} disabled={pending} className={styles.ctaMain}>
          <FiPlus size={16} aria-hidden /> {due !== undefined ? t(borrowed ? "debts.ctaBackAmount" : "debts.ctaArrivedAmount", { amount: formatCurrency(due) }) : t(borrowed ? "debts.ctaBack" : "debts.ctaArrived")}
        </ActionButton>
      )}
      <ActionButton intent="secondary" onClick={onActions} disabled={pending} className={styles.ctaActions} aria-label={`${t("debts.actions")} — ${debtName(debt, t)}`}>
        <FiMoreHorizontal size={16} aria-hidden /> {t("debts.actions")}
      </ActionButton>
    </div>
  );
}

/** The debt as a receipt — what started it, what came back, what is left: a sum that adds up (`loanReceipt`) — and a loan's terms. */
function Receipt({ debt, formatCurrency, locale }: { debt: DebtWithStatus; formatCurrency: (n: number) => string; locale: string }) {
  const { t } = useTranslation();
  const borrowed = debt.direction === "owed_by_me";
  const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const label = (key: ReceiptLine["key"]) =>
    key === "started"
      ? `${t(borrowed ? "debts.took" : "debts.gave")}, ${dateFormat("day", locale).format(firestoreToDate(debt.date))}`
      : key === "handedBack"
        ? t(borrowed ? "debts.repaidOut" : "debts.repaidIn")
        : key === "interest"
          ? t("debts.statInterest")
          : key === "over"
            ? t("debts.receiptOver")
            : t(forgivenTag(debt));
  const terms = loanState(debt)
    ? [
        { label: t("debts.termMonths"), value: `${debt.termMonths} ${t("debts.monthsUnit")}` },
        ...((debt.interestFreeMonths ?? 0) > 0 ? [{ label: t("debts.interestFree"), value: `${debt.interestFreeMonths} ${t("debts.monthsUnit")}` }] : []),
        ...(isFloating(debt) ? [{ label: t("debts.interestRate"), value: t("debts.rateParts", { base: pct.format(debt.baseRate ?? 0), margin: pct.format(debt.margin ?? 0) }) }] : []),
      ]
    : [];

  return (
    <details className={styles.block}>
      <summary className={styles.fold}>{t("debts.howAmount")}</summary>
      <div className={styles.receipt}>
        {loanReceipt(debt).map((line) => (
          <div key={line.key} className={styles.receiptRow}>
            <span>{label(line.key)}</span>
            {/* The sign by the line, not the figure: nothing handed back is −0. */}
            <span>
              {line.key === "started" ? "" : line.key === "handedBack" || line.key === "forgiven" ? "− " : "+ "}
              <RollingFigure>{formatCurrency(Math.abs(line.amount))}</RollingFigure>
            </span>
          </div>
        ))}
        <div className={styles.receiptTotal}>
          <span>{t(borrowed ? "debts.leftToGive" : "debts.leftToGet")}</span>
          <span><RollingFigure>{formatCurrency(debt.remaining)}</RollingFigure></span>
        </div>
      </div>
      {terms.length > 0 && (
        <dl className={styles.details}>
          {terms.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}

/**
 * One debt, whole: what is left and the one thing to do about it, a bank loan's instalment and rate, how the amount comes out,
 * its payments, and what paying more would do. A closed one says how it closed instead.
 */
export function DebtInside({ debt, formatCurrency, locale, named = false, className = "", ...actions }: { debt: DebtWithStatus; formatCurrency: (n: number) => string; locale: string; /** Under a person's name: what the debt is for, said on the hero. */ named?: boolean; /** The saved flash / pending mark of the record (`useSavedFlash`). */ className?: string } & DebtActions) {
  const { t } = useTranslation();
  const accounts = useAccountList();
  const borrowed = debt.direction === "owed_by_me";
  const loan = loanState(debt);
  const payoff = loan && !debt.isSettled ? loanPayoff(debt) : undefined;
  const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const dateFmt = dateFormat("day", locale);
  const last = debt.payments[0];
  const rate = currentRate(debt);

  return (
    <article className={`${styles.inside} ${className}`} aria-label={debtName(debt, t)}>
      <div className={styles.insideCol}>
        {debt.isSettled ? (
          <div className={styles.block}>
            <div className={styles.debtHead}>
              <span className={styles.blockTitle}>{debtName(debt, t)}</span>
              <span className={styles.settledTag}>{t(debt.forgiven ? forgivenTag(debt) : "debts.settled")}</span>
            </div>
            {/* Paid off: the day of the last payment, and where it went. Let go: when, and why. */}
            {debt.forgiven ? (
              <div className={styles.debtLine}>
                {t(debt.forgiven.refund ? "debts.cancelledLine" : "debts.forgivenLine", { amount: formatCurrency(debt.forgiven.amount), date: dateFmt.format(firestoreToDate(debt.forgiven.date)) })}
                {debt.forgiven.note && <span className="d-block fst-italic">«{debt.forgiven.note}»</span>}
              </div>
            ) : (
              last && <div className={styles.debtLine}>{t("debts.settledLine", { date: dateFmt.format(firestoreToDate(last.date)), how: moneyMovedName(last.accountId, accounts, t) })}</div>
            )}
          </div>
        ) : (
          <HeroCard
            tone={borrowed ? "expense" : "income"}
            label={
              <>
                <span>{t(borrowed ? "debts.leftToGive" : "debts.leftToGet")}</span>
                {named && debt.label && <> · {debt.label}</>}
              </>
            }
            value={formatCurrency(debt.remaining)}
            percent={clearedPercent(debt)}
            start={t("debts.receiptCleared", { percent: wholePercent(clearedPercent(debt)) })}
            end={payoff ? t("debts.endsOn", { date: dateFormat("monthYearShort", locale).format(payoff.finishDate) }) : debt.dueDate ? t("debts.receiptBy", { date: dateFmt.format(firestoreToDate(debt.dueDate)) }) : undefined}
          />
        )}
        <DebtButtons debt={debt} formatCurrency={formatCurrency} {...actions} />
        {loan && !debt.isSettled && (
          <div className={styles.facts}>
            <MoneyTile label={t("debts.statInstalment")} value={formatCurrency(loan.instalment)} />
            <MoneyTile label={t("debts.statPaymentsLeft")} value={payoff ? payoff.months : "—"} />
            <MoneyTile label={t("debts.statRate")} value={rate <= 0 ? t("debts.interestFreeLoan") : `${pct.format(rate)}%`} sub={rate > 0 ? t(isFloating(debt) ? "debts.rateFloating" : "debts.rateFixed") : undefined} />
          </div>
        )}
        <Receipt debt={debt} formatCurrency={formatCurrency} locale={locale} />
      </div>
      <div className={styles.insideCol}>
        <DebtPayments debt={debt} formatCurrency={formatCurrency} locale={locale} />
        {loan && !debt.isSettled && <PayMore debt={debt} formatCurrency={formatCurrency} locale={locale} />}
        {loan && !debt.isSettled && isFloating(debt) && <RateWatch debt={debt} formatCurrency={formatCurrency} locale={locale} />}
      </div>
    </article>
  );
}
