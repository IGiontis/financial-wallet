import { useMemo, useState } from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { toast } from "react-toastify";
import { Modal, ModalHeader, ModalBody, FormGroup, Label, FormFeedback, FormText, Alert } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { DateField } from "../../shared/components/DateField";
import type { BillWithStatus } from "../../shared/types/IndexTypes";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { dayToDate, parseISODay, toISODay, isFutureDay, NOT_IN_FUTURE, formatRecordDay, dateFormat } from "../../shared/utils/dates";
import AccountPicker from "../accounts/AccountPicker";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { SelectField } from "../../shared/components/SelectField";
import { SpendNote } from "../accounts/SpendNote";
import { useSpendCheck } from "../accounts/useSpendCheck";
import { useMoneyAccounts } from "../accounts/useMoneyAccounts";
import { accountMissing, chosenAccount, expectedByAccount, mainAccount } from "../accounts/accountsUtils";
import { useStepTried } from "../../shared/hooks/useStepTried";
import { WizardSteps } from "../transactions/components/WizardSteps";
import wiz from "../../shared/css/Wizard.module.css";
import wizard from "../transactions/components/css/TransactionWizard.module.css";
import { billOverdue, clearablePeriods, getInstallmentCount, getPeriodOptions, installmentAmount, MAX_ARREARS_LOOKBACK, paidInstallments, type PeriodOption } from "./billsUtils";
import { FORM_MODAL, moneyToneHead } from "../../shared/components/formModal";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { RequiredMark } from "../../shared/components/RequiredMark";

interface MarkPaidModalProps {
  bill: BillWithStatus;
  isSaving: boolean;
  /**
   * A period already chosen from the year grid.
   *
   * Shown as a fact rather than a dropdown when set: the month was picked
   * deliberately a moment ago, and re-offering a list of four around today
   * would not even contain it for a payment being filed years back.
   */
  presetPeriodKey?: string;
  /** An instalment already chosen from the year grid. Otherwise the next one owed. */
  presetInstallmentIndex?: number;
  onClose: () => void;
  /**
   * Amount is in base currency; `periodKey` names the period being covered;
   * `accountId` is the card or cash it was paid from, absent for the main account.
   */
  onConfirm: (amountInBase: number, paidDate: Date, periodKey: string, installmentIndex?: number, accountId?: string) => void;
  /** Hands over to «Ήρθε εκκαθαριστικό» when several months are owed (`ClearBillModal`). Absent: not offered. */
  onClearing?: () => void;
}

/** How many periods forward the user may settle in one go. */
const PERIOD_CHOICES = 4;

/**
 * How many periods back can still be filed against — for recording history,
 * and for paying what is overdue. As far as the late figure itself looks back:
 * at six, water unpaid since ten months ago was counted as owed and could not
 * be chosen here, so the one thing that clears it was out of reach.
 */
const PERIOD_LOOKBACK = MAX_ARREARS_LOOKBACK;

// WHERE and WHEN before HOW MUCH: the amount is weighed against what that card held on that day (rule 22).
const STEPS = ["card", "when", "amount", "review"] as const;
type Step = (typeof STEPS)[number];

/**
 * "September 2026", "2027", "Week of 14 Sep" — and a range when one period
 * spans several months, as it does for a bill that repeats every 2.
 */
function usePeriodLabel(bill: BillWithStatus) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";

  return (option: PeriodOption) => {
    if (bill.frequency === "yearly") {
      const years = option.start.getFullYear() === option.end.getFullYear() ? `${option.start.getFullYear()}` : `${option.start.getFullYear()}–${option.end.getFullYear()}`;
      return years;
    }

    const short = dateFormat("dayShort", lang);
    if (bill.frequency === "weekly") return t("bills.weekOf", { date: short.format(option.start) });

    const month = dateFormat("monthYear", lang);
    const sameMonth = option.start.getMonth() === option.end.getMonth() && option.start.getFullYear() === option.end.getFullYear();
    return sameMonth ? month.format(option.start) : `${dateFormat("monthShort", lang).format(option.start)} – ${month.format(option.end)}`;
  };
}

/**
 * Paying a bill, in four steps — how much, when and for which period, from
 * which card, and the check — the only place Save is.
 *
 * The check says what is about to happen before it does: the expense that
 * will be written and the card it comes off, with that card's figure before
 * and after, and the period the bill will show as paid. A toast says what was
 * done once it is.
 *
 * Why the period is a field rather than simply "today's": money is often there
 * well before a bill is, and paying October's rent in September shouldn't have
 * to wait for the calendar to turn over.
 *
 * This is also how variable bills work: electricity might be €50 one month and
 * €120 the next, so the stored amount is only an estimate and the real figure
 * is entered here.
 */
export default function MarkPaidModal({ bill, isSaving, presetPeriodKey, presetInstallmentIndex, onClose, onConfirm, onClearing }: MarkPaidModalProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format, convert, convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();
  const periodLabel = usePeriodLabel(bill);
  // The cards, and what each holds now — from what is already loaded, without a read of its own.
  // Fetched: the Bills page loads no transactions of its own, and without
  // them each card's figure before and after is wrong.
  const { accounts, latest, transactions, isLoading: moneyLoading } = useMoneyAccounts();
  const holds = useMemo(() => expectedByAccount(accounts, latest, transactions), [accounts, latest, transactions]);

  const periods = useMemo(() => getPeriodOptions(bill, bill.payments, new Date(), PERIOD_CHOICES, PERIOD_LOOKBACK), [bill]);
  // How many unpaid months one final bill could close — the offer to switch shows from two.
  const clearableCount = useMemo(() => clearablePeriods(bill).length, [bill]);
  // Behind on anything, the oldest of it comes first. Utilities are settled
  // oldest first, and a payment filed against this month instead left July
  // to September overdue while the bill read as paid — the Overview's "€180
  // late" row opened onto a form for October's €60. Only what is actually
  // overdue is chosen for you this way: a past period that is merely unpaid
  // and not late is still never picked.
  const oldestOverdue = useMemo(() => (presetPeriodKey ? undefined : billOverdue(bill).items[0]), [bill, presetPeriodKey]);
  // Otherwise the first period that still owes something — for a bill already
  // settled this month that is next month, which is the whole point of opening
  // this modal a second time.
  // Only from the current period on: past ones are offered for back-filling,
  // never chosen for you, or an unpaid month from March would quietly become
  // the default in August.
  const defaultPeriodKey =
    presetPeriodKey ?? oldestOverdue?.periodKey ?? (periods.find((p) => p.offset >= 0 && !p.isPaid) ?? periods.find((p) => p.offset === 0) ?? periods[0]).key;

  const isVariable = !!bill.isVariableAmount;
  // Suggest the average of past payments for variable bills — it's a better
  // starting point than a stale estimate.
  const periodTotal = isVariable ? (bill.averagePaidAmount ?? bill.amount) : bill.amount;

  // Which part of the period this settles. Whatever the grid was pressed on,
  // or else the first one still owed — never simply "the first", which would
  // re-file a payment already made.
  const installmentTotal = getInstallmentCount(bill);
  const settledForPeriod = paidInstallments(bill.payments, defaultPeriodKey);
  const installmentIndex =
    presetInstallmentIndex ??
    oldestOverdue?.installmentIndex ??
    Array.from({ length: installmentTotal }, (_, i) => i).find((i) => !settledForPeriod.has(i)) ??
    installmentTotal - 1;

  // The overdue one at what it is owed for — the figure the late list showed
  // for it, which is the part's price unless an earlier part was overpaid.
  const suggestedBase = oldestOverdue ? oldestOverdue.amount : installmentAmount(bill, periodTotal, installmentIndex);
  const suggestedInDisplay = Number(convert(suggestedBase).toFixed(2));

  const validationSchema = useMemo(
    () =>
      Yup.object({
        amount: Yup.number()
          .typeError("validation.amountNumber")
          .required("validation.amountRequired")
          .positive("validation.amountPositive")
          .max(1_000_000, "validation.amountTooLarge"),
        // The day the money left: today or earlier (owner, 2026-11-14). Paying
        // AHEAD is a later period, not a later day.
        date: Yup.string().required("validation.dateRequired").test("not-future", NOT_IN_FUTURE, (v) => !v || !isFutureDay(v)),
        periodKey: Yup.string().required("validation.periodRequired"),
      }),
    [],
  );

  const [step, setStep] = useState<Step>(STEPS[0]);
  // The card or cash it was paid from — required (item 97a): nothing starts
  // chosen, except the one place when there is only one (`chosenAccount`).
  const [account, setAccount] = useState("");
  const picked = chosenAccount(accounts, account);
  const cardMissing = accountMissing(accounts, account);
  const { tried, mark: markTried } = useStepTried<Step>();

  const formik = useFormik({
    initialValues: { amount: suggestedInDisplay, date: toISODay(new Date()), periodKey: defaultPeriodKey },
    validationSchema,
    onSubmit: (values) => {
      if (cardMissing) {
        markTried("card");
        setStep("card");
        return;
      }
      if (spend.blocked) return setStep("amount");
      const typed = Number(values.amount);
      const amountInBase = baseCurrency === displayCurrency ? typed : convertToBase(typed);
      const when = dayToDate(values.date);
      const period = periods.find((p) => p.key === values.periodKey);
      onConfirm(amountInBase, when, values.periodKey, installmentTotal > 1 ? installmentIndex : undefined, picked || undefined);
      // Said once it is done, for what it is: the bill, how much, from where, for when.
      toast.success(t("bills.pay.done", { name: bill.name, amount: format(typed), card: cardName, period: period ? periodLabel(period) : values.periodKey }));
    },
  });

  const typedAmount = Number(formik.values.amount) || 0;
  // Paying a bill takes the money out of the card picked on the step before —
  // the one it will really go against, which is the main account when the
  // payment names none (rule 22).
  const spend = useSpendCheck(picked || mainAccount(accounts)?.id, baseCurrency === displayCurrency ? typedAmount : convertToBase(typedAmount), { day: parseISODay(formik.values.date) });
  const differsFromEstimate = isVariable && Math.abs(typedAmount - suggestedInDisplay) > 0.01;

  const selectedPeriod = periods.find((p) => p.key === formik.values.periodKey);
  const payingAhead = !!selectedPeriod && selectedPeriod.offset > 0;

  // A preset can name a period years outside the offered window, so its label
  // is built from the key itself rather than looked up.
  const presetLabel = presetPeriodKey ? (periods.find((p) => p.key === presetPeriodKey) ? periodLabel(periods.find((p) => p.key === presetPeriodKey)!) : presetPeriodKey) : "";
  const chosenPeriodLabel = selectedPeriod ? periodLabel(selectedPeriod) : presetPeriodKey ? presetLabel : formik.values.periodKey;

  // The trap this catches: a date from a past period filed against the current
  // one. Paying *ahead* also has a date outside its period, which is normal and
  // must not be flagged — so only a date landing in an earlier period counts.
  const chosenDate = parseISODay(formik.values.date);
  const periodForDate = chosenDate ? periods.find((p) => chosenDate >= p.start && chosenDate <= p.end) : undefined;
  const dateBelongsElsewhere = periodForDate && periodForDate.offset < 0 && periodForDate.key !== formik.values.periodKey ? periodForDate : undefined;

  // ── The card, said in words, and what it will hold ──
  const named = accounts.find((a) => a.id === picked);
  const main = mainAccount(accounts);
  const cardName = named ? named.name : main ? t("bills.pay.mainCard", { name: main.name }) : t("accounts.noCard");
  const effective = named ?? main;
  const cardNow = effective ? holds[effective.id] : undefined;
  const cardAfter = cardNow !== undefined ? Math.round((cardNow - typedAmount) * 100) / 100 : undefined;

  const index = STEPS.indexOf(step);

  /** Forward only as far as what is filled in allows; back is always free. */
  const goTo = async (target: Step) => {
    const to = STEPS.indexOf(target);
    if (to > 0) {
      const errors = await formik.validateForm();
      // Each step before the target, in the order they are asked.
      for (const before of STEPS.slice(0, to)) {
        if (before === "card" && cardMissing) {
          markTried("card");
          return setStep("card");
        }
        if (before === "amount" && errors.amount) {
          formik.setFieldTouched("amount", true);
          return setStep("amount");
        }
        // More than the card holds: the note under the amount says what to do first.
        if (before === "amount" && spend.blocked) return setStep("amount");
        if (before === "when" && (errors.date || errors.periodKey)) {
          formik.setFieldTouched("date", true);
          formik.setFieldTouched("periodKey", true);
          return setStep("when");
        }
      }
    }
    setStep(target);
  };

  const rows: { step: Step; label: string; value: string }[] = [
    { step: "card", label: t("bills.pay.rowCard"), value: cardName },
    { step: "when", label: t("common.date"), value: chosenDate ? formatRecordDay(chosenDate, lang) : "—" },
    { step: "when", label: t("bills.pay.rowPeriod"), value: chosenPeriodLabel },
    { step: "amount", label: t("bills.pay.rowAmount"), value: format(typedAmount) + (installmentTotal > 1 ? ` · ${t("bills.pay.partOf", { index: installmentIndex + 1, count: installmentTotal })}` : "") },
  ];

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      {/* Paying a bill is money going out: the red tone on the HEADER (rule 15a). */}
      <ModalHeader className={moneyToneHead("expense")} toggle={onClose}>
        {t("bills.pay.title")} · {bill.name}
      </ModalHeader>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "review") formik.submitForm();
          else void goTo(STEPS[index + 1]);
        }}
      >
        <ModalBody>
          <WizardSteps steps={STEPS} current={step} onGo={(s) => void goTo(s)} label={(s) => t(`bills.pay.step_${s}`)} large />
          <p className={wizard.prompt}>
            {t(`bills.pay.ask_${step}`)}
            {step === "card" && <RequiredMark />}
          </p>

          {step === "amount" && (
            <>
              {installmentTotal > 1 && (
                <Alert color="warning" className="py-2" style={{ fontSize: "var(--fs-small)" }}>
                  {t("bills.payingInstallment", {
                    index: installmentIndex + 1,
                    count: installmentTotal,
                    amount: format(installmentAmount(bill, periodTotal, installmentIndex)),
                    total: format(periodTotal),
                  })}
                </Alert>
              )}

              {isVariable && (
                <Alert color="info" className="py-2" style={{ fontSize: "var(--fs-small)" }}>
                  {bill.averagePaidAmount ? t("bills.variableHintWithAverage", { amount: format(bill.averagePaidAmount) }) : t("bills.variableHint", { amount: format(bill.amount) })}
                </Alert>
              )}

              <FormGroup className="mb-0">
                {/* The amount's label names the amount; the currency's sign sits at
                    the END of the field (`MoneyInput`) — «Ποσό (EUR)» broke onto
                    two lines on a phone (owner, 2026-11-26). */}
                <Label for="pay-amount" className="small fw-medium">
                  {t("common.amount")}
                  <RequiredMark />
                </Label>
                <MoneyInput
                  id="pay-amount"
                  name="amount"
                  required
                  autoFocus
                  value={formik.values.amount}
                  onChange={(v) => void formik.setFieldValue("amount", v)}
                  onBlur={() => void formik.setFieldTouched("amount", true)}
                  invalid={!!(formik.touched.amount && formik.errors.amount) || spend.blocked}
                >
                  {formik.errors.amount && <FormFeedback>{t(formik.errors.amount)}</FormFeedback>}
                </MoneyInput>
                {/* The card was chosen on the step before; this is where the
                    two meet (rule 22). */}
                <SpendNote check={spend} onLeave={onClose} />
                {differsFromEstimate && <FormText style={{ fontSize: "var(--fs-caption)" }}>{t("bills.differsFromEstimate")}</FormText>}
              </FormGroup>
            </>
          )}

          {step === "when" && (
            <>
              <FormGroup>
                <Label className="small fw-medium">
                  {t("common.date")}
                  <RequiredMark />
                </Label>
                <DateField
                  happened
                  name="date"
                  value={formik.values.date}
                  onChange={(v) => formik.setFieldValue("date", v)}
                  onBlur={() => formik.setFieldTouched("date", true)}
                  invalid={!!(formik.touched.date && formik.errors.date)}
                />
                {formik.touched.date && formik.errors.date && <FormFeedback className="d-block">{t(formik.errors.date)}</FormFeedback>}
              </FormGroup>

              {/* Which period the money settles — separate from the date it left
                  the account, so an early payment lands on the right month. */}
              {presetPeriodKey ? (
                <div className="p-2" style={{ borderRadius: "var(--radius-field)", background: "var(--color-background-secondary)", fontSize: "var(--fs-text)" }}>
                  {t("bills.payForPeriod", { period: presetLabel })}
                </div>
              ) : (
                <FormGroup className="mb-0">
                  <Label className="small fw-medium" for="bill-period">
                    {t("bills.paymentPeriod")}
                    <RequiredMark />
                  </Label>
                  <SelectField
                    id="bill-period"
                    label={t("bills.paymentPeriod")}
                    required
                    options={periods.map((option) => ({
                      value: option.key,
                      label: `${periodLabel(option)}${option.offset === 0 ? ` — ${t("bills.periodCurrent")}` : ""}${option.offset < 0 ? ` — ${t("bills.periodPast")}` : ""}${option.isPaid ? ` — ${t("bills.periodAlreadyPaid")}` : ""}`,
                      disabled: option.isPaid,
                    }))}
                    value={formik.values.periodKey}
                    onChange={(key) => formik.setFieldValue("periodKey", key)}
                    onBlur={() => formik.setFieldTouched("periodKey", true)}
                  />
                  <FormText style={{ fontSize: "var(--fs-caption)" }}>{t("bills.paymentPeriodHint")}</FormText>
                </FormGroup>
              )}

              {dateBelongsElsewhere && (
                <Alert color="warning" className="py-2 mt-2 mb-0" style={{ fontSize: "var(--fs-small)" }}>
                  <div className="mb-2">{t("bills.periodDateMismatch", { period: periodLabel(dateBelongsElsewhere) })}</div>
                  <ActionButton type="button" intent="caution" size="sm" disabled={dateBelongsElsewhere.isPaid} onClick={() => formik.setFieldValue("periodKey", dateBelongsElsewhere.key)}>
                    {dateBelongsElsewhere.isPaid ? t("bills.periodAlreadyPaid") : t("bills.usePeriod", { period: periodLabel(dateBelongsElsewhere) })}
                  </ActionButton>
                </Alert>
              )}

              {/* Say why a past period is already chosen, so it is not mistaken for
                  a slip — and that it can be changed. */}
              {oldestOverdue && formik.values.periodKey === oldestOverdue.periodKey && selectedPeriod && (
                <Alert color="danger" className="py-2 mt-2 mb-0" style={{ fontSize: "var(--fs-small)" }}>
                  {t("bills.payingOldestOverdue", { period: periodLabel(selectedPeriod) })}
                </Alert>
              )}

              {payingAhead && !dateBelongsElsewhere && (
                <Alert color="info" className="py-2 mt-2 mb-0" style={{ fontSize: "var(--fs-small)" }}>
                  {t("bills.payingAheadHint", { period: periodLabel(selectedPeriod) })}
                </Alert>
              )}
            </>
          )}

          {/* Several months owed: perhaps one final bill came for all of them
              (owner, 2026-11-26). Said on the first step, before anything is
              typed, and it hands over to its own form. */}
          {step === "card" && onClearing && !presetPeriodKey && clearableCount > 1 && (
            <Alert color="info" className="py-2 d-flex align-items-center justify-content-between gap-2 flex-wrap" style={{ fontSize: "var(--fs-small)" }}>
              <span>{t("bills.clear.payHint", { count: clearableCount })}</span>
              <ActionButton intent="accent" type="button" size="sm" onClick={onClearing}>
                {t("bills.clear.payHintButton")}
              </ActionButton>
            </Alert>
          )}
          {step === "card" && <AccountPicker value={account} onChoose={setAccount} income={false} invalid={tried("card")} />}

          {step === "review" && (
            <>
              <div className={wiz.wizCard}>
                {rows.map((row) => (
                  <button key={row.label} type="button" className={wiz.wizRow} onClick={() => void goTo(row.step)}>
                    <span className={wiz.wizLabel}>{row.label}</span>
                    <span className={wiz.wizValue}>{row.value}</span>
                  </button>
                ))}
              </div>

              {/* What will happen, so nothing is a surprise after Save. */}
              <div className={`${wizard.reviewRows} mt-3`} role="group" aria-label={t("bills.pay.willHappen")}>
                <div>
                  <span>{t("bills.pay.willHappen")}</span>
                </div>
                <div>
                  <span>{t("bills.pay.willExpense")}</span>
                  <strong>
                    −{format(typedAmount)} · {cardName}
                  </strong>
                </div>
                {!moneyLoading && cardNow !== undefined && cardAfter !== undefined && (
                  <div>
                    <span>{t("bills.pay.willCard")}</span>
                    <strong>
                      {format(cardNow)} → {format(cardAfter)}
                    </strong>
                  </div>
                )}
                <div>
                  <span>{t("bills.pay.willBill")}</span>
                  <strong>{t("bills.pay.paidFor", { period: chosenPeriodLabel })}</strong>
                </div>
              </div>
            </>
          )}
        </ModalBody>

        {/* Ακύρωση / Πίσω on the left, the way forward on the right (rule 15b, `DialogFooter`). */}
        <DialogFooter
          back={
            index === 0 ? (
              <ActionButton intent="cancel" type="button" onClick={onClose} disabled={isSaving}>
                {t("common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton intent="back" type="button" onClick={() => setStep(STEPS[index - 1])} disabled={isSaving}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
          {step === "review" ? (
            <ActionButton intent="confirm" type="submit" disabled={isSaving}>
              {isSaving ? t("common.saving") : t("bills.confirmPaid")}
            </ActionButton>
          ) : (
            <ActionButton intent="next" type="submit">
              {t("common.next")} ›
            </ActionButton>
          )}
        </DialogFooter>
      </form>
    </Modal>
  );
}
