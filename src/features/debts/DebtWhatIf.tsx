import { useId, useState } from "react";
import { InputGroup, InputGroupText } from "reactstrap";
import { useTranslation } from "react-i18next";
import { differenceInCalendarMonths } from "date-fns";
import { toast } from "react-toastify";
import { ActionButton } from "../../shared/buttons";
import { DecimalInput } from "../../shared/components/DecimalInput";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { dateFormat, firestoreToDate } from "../../shared/utils/dates";
import { asNumber } from "../../shared/utils/sameValues";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import type { DebtWithStatus } from "../../shared/types/IndexTypes";
import { RateHelpButton } from "./RateExplainer";
import { loanState, payoffSaving, rateOutlook } from "./debtsUtils";
import { useUpdateDebt } from "./useDebts";
import segmented from "../../shared/css/Segmented.module.css";
import styles from "./css/DebtsPage.module.css";
import { round2 } from "../../shared/utils/rounding";

/** How far the slider goes: up to about twice the instalment, in steps a thumb can land on. */
export function extraRange(instalment: number): { max: number; step: number } {
  const step = instalment <= 250 ? 10 : instalment <= 1000 ? 25 : 50;
  return { max: Math.max(100, Math.ceil(instalment / 100) * 100), step };
}

/**
 * What paying a little more each month would do. Every euro above the interest goes at the principal, so a small
 * regular addition takes months off the end; dragged, the answer changes with the thumb.
 */
export function PayMore({ debt, formatCurrency, locale }: { debt: DebtWithStatus; formatCurrency: (n: number) => string; locale: string }) {
  const { t } = useTranslation();
  const id = useId();
  const [extra, setExtra] = useState(0);
  const { max, step } = extraRange(loanState(debt)?.instalment ?? 0);
  const saving = extra > 0 ? payoffSaving(debt, extra) : undefined;

  return (
    <section className={styles.block}>
      <div className={styles.blockHead}>
        <h3 className={styles.blockTitle}>
          <label htmlFor={id}>{t("debts.payMoreTitle")}</label>
        </h3>
        <span className={styles.extra}>+{formatCurrency(extra)}</span>
      </div>
      <input id={id} type="range" className={styles.slider} min={0} max={max} step={step} value={extra} aria-valuetext={t("debts.payMoreValue", { amount: formatCurrency(extra) })} onChange={(e) => setExtra(Number(e.target.value))} />
      <p className={styles.answer} aria-live="polite">
        {saving === undefined
          ? t("debts.payMorePrompt")
          : saving.monthsSaved <= 0
            ? t("debts.payMoreNothing")
            : t("debts.payMoreResult", { count: saving.monthsSaved, date: dateFormat("monthYearShort", locale).format(saving.finishDate), amount: formatCurrency(saving.interestSaved) })}
      </p>
    </section>
  );
}

/** The moves worth trying. A cut, and the three rises a borrower is warned about. */
const RATE_MOVES = [-1, 0.5, 1, 2];

/**
 * What a move in the index would do — and the one field that keeps it honest.
 *
 * A floating loan is repriced rather than restarted: the bank keeps the end date
 * and recalculates the payment on what is still owed. So a point on the index is
 * not a point on the payment — on a mortgage with twenty years left it is nearer
 * a tenth of it — and that is the figure this answers.
 *
 * The index field is what stops the rest of the screen from lying. Every number
 * on this row is worked out from a rate that was true the day it was typed, and
 * a floating rate left alone for a year is a guess wearing two decimal places.
 */
export function RateWatch({ debt, formatCurrency, locale }: { debt: DebtWithStatus; formatCurrency: (n: number) => string; locale: string }) {
  const { t } = useTranslation();
  const update = useUpdateDebt();
  const [delta, setDelta] = useState<number | null>(null);
  const [index, setIndex] = useState(() => String(debt.baseRate ?? 0));

  const outlook = delta === null ? undefined : rateOutlook(debt, delta);
  // Greek writes 0,5 where English writes 0.5, and a rate is a number like any
  // other. The signed one is for the moves, which only read as a pair with it.
  const move = new Intl.NumberFormat(locale, { signDisplay: "always", maximumFractionDigits: 2 });
  const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const dateFmt = dateFormat("day", locale);

  const typed = parseFloat(index);
  // «No change, no Save»: the index as stored, by value (0,5 = 0.50 = 0.5).
  const { unchanged } = useFormChanged(debt.baseRate ?? 0, asNumber(index));
  const changed = Number.isFinite(typed) && typed >= 0 && !unchanged;
  // The hint only once a figure was typed: the panel is always open, and an
  // index nobody touched has nothing to explain.
  const [typedOnce, setTypedOnce] = useState(false);
  const reviewed = debt.rateReviewedAt ? firestoreToDate(debt.rateReviewedAt) : undefined;
  // Half a year is longer than every reset period a Greek mortgage uses, so by
  // then the figure on file is certainly not the one the bank is charging.
  const stale = reviewed ? differenceInCalendarMonths(new Date(), reviewed) >= 6 : false;

  // Runs once and never waits for the server (`saveWithoutWaiting`): the new
  // rate is on screen at once with the toast; a refusal puts it back and
  // `useUpdateDebt` says so.
  const [runIndex, savingIndex] = useRunOnce();
  const saveIndex = () =>
    runIndex(() => {
      if (!changed) return;
      // The stored rate stays the sum of the parts. Writing one without the other
      // would leave the payment and the rate beside it disagreeing.
      const allIn = round2(typed + (debt.margin ?? 0));
      void saveWithoutWaiting(update, { debtId: debt.id, data: { baseRate: typed, interestRate: allIn, rateReviewedAt: new Date() } }, undefined, [["debts", debt.id]]);
      toast.success(t("toasts.rateUpdated"));
    });

  return (
    <div className={styles.payMore}>
      <div className={styles.payMoreHead}>
        {t("debts.rateWatchTitle")}
        <RateHelpButton debt={debt} formatCurrency={formatCurrency} locale={locale} />
      </div>

      <div className={segmented.group} role="group" aria-label={t("debts.rateWatchTitle")}>
        {RATE_MOVES.map((step) => (
          <button
            key={step}
            type="button"
            className={`${segmented.item} ${delta === step ? segmented.active : ""}`}
            aria-pressed={delta === step}
            onClick={() => setDelta(delta === step ? null : step)}
          >
            {move.format(step)}%
          </button>
        ))}
      </div>

      {outlook === undefined ? (
        <div className={styles.payMoreIdle}>{t("debts.rateWatchPrompt")}</div>
      ) : outlook.instalmentDelta === 0 ? (
        <div className={styles.payMoreIdle}>{t("debts.rateWatchSame")}</div>
      ) : (
        <>
          <div className={outlook.instalmentDelta > 0 ? styles.rateWatchUp : styles.payMoreResult}>
            {t(outlook.instalmentDelta > 0 ? "debts.rateWatchMore" : "debts.rateWatchLess", {
              amount: formatCurrency(outlook.instalment),
              delta: formatCurrency(Math.abs(outlook.instalmentDelta)),
            })}
          </div>
          <div className={styles.payMoreIdle}>
            {t(outlook.interestDelta > 0 ? "debts.rateWatchInterestMore" : "debts.rateWatchInterestLess", {
              amount: formatCurrency(Math.abs(outlook.interestDelta)),
            })}
          </div>
        </>
      )}

      <div className={styles.rateIndex}>
        <span className={styles.rateIndexLabel}>{t("debts.baseRate")}</span>
        <InputGroup size="sm" style={{ width: 120 }}>
          <DecimalInput
            allowNegative
            value={index}
            onChange={(v) => {
              setIndex(v);
              setTypedOnce(true);
            }}
            aria-label={t("debts.baseRate")}
          />
          <InputGroupText>%</InputGroupText>
        </InputGroup>
        <ActionButton intent="secondary" size="sm" disabled={!changed || savingIndex} onClick={() => void saveIndex()} aria-busy={savingIndex || undefined}>
          {savingIndex ? t("common.saving") : t("debts.updateIndex")}
        </ActionButton>
        <UnchangedHint show={typedOnce && unchanged} />
      </div>

      <div className={stale ? styles.rateWatchUp : styles.payMoreIdle}>
        {t("debts.rateParts", { base: pct.format(debt.baseRate ?? 0), margin: pct.format(debt.margin ?? 0) })}
        {reviewed ? ` · ${t(stale ? "debts.rateStale" : "debts.rateAsOf", { date: dateFmt.format(reviewed) })}` : ""}
      </div>
    </div>
  );
}
