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
import { dayToDate, parseISODay, toISODay, isFutureDay, NOT_IN_FUTURE, formatDay, formatMonthOf, formatRecordDay } from "../../shared/utils/dates";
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
import { billOverdue, clearablePeriods, getInstallmentCount, getIntervalCount, getPeriodOptions, installmentAmount, MAX_ARREARS_LOOKBACK, paidInstallments } from "./billsUtils";
import { periodCount, periodLabel, periodsLabel, spanOfKey } from "./billPeriodText";
import { nextToPay, payablePeriods, stillToPay } from "./payPeriods";
import { PeriodPicks } from "./PeriodPicks";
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
   * `periodKeys` only when the amount paid for more than one (`[bill:prepay]`):
   * all of them, oldest first, `periodKey` the last.
   */
  onConfirm: (amountInBase: number, paidDate: Date, periodKey: string, installmentIndex?: number, accountId?: string, periodKeys?: string[]) => void;
  /** Hands over to «Ήρθε εκκαθαριστικό» when several months are owed (`ClearBillModal`). Absent: not offered. */
  onClearing?: () => void;
}

/** How many periods, from this one on, the list of a bill in instalments offers. */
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
// Which periods has a step of its own, the boxes (`PeriodPicks`): one payment can settle many of them.
const STEPS_WITH_PERIODS = ["card", "when", "periods", "amount", "review"] as const;
type Step = (typeof STEPS_WITH_PERIODS)[number];

const cents = (amount: number) => Number(amount.toFixed(2));

/**
 * Paying a bill, step by step — from which card, when, for which periods, how
 * much, and the check — the only place Save is.
 *
 * A bill in instalments, or a month already pressed on the year grid, has no
 * step for the periods: there it is one, named on the «when» step.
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
  // The cards, and what each holds now — from what is already loaded, without a read of its own.
  // Fetched: the Bills page loads no transactions of its own, and without
  // them each card's figure before and after is wrong.
  const { accounts, latest, transactions, isLoading: moneyLoading } = useMoneyAccounts();
  const holds = useMemo(() => expectedByAccount(accounts, latest, transactions), [accounts, latest, transactions]);

  const installmentTotal = getInstallmentCount(bill);
  const many = installmentTotal === 1 && !presetPeriodKey;
  const steps: readonly Step[] = many ? STEPS_WITH_PERIODS : STEPS;
  const boxes = useMemo(() => (many ? payablePeriods(bill) : []), [bill, many]);
  const periods = useMemo(() => (many ? boxes : getPeriodOptions(bill, bill.payments, new Date(), PERIOD_CHOICES, PERIOD_LOOKBACK)), [bill, boxes, many]);
  const nameOf = (keys: readonly string[]) =>
    periodsLabel(
      bill.frequency,
      keys.map((key) => spanOfKey(bill, key)),
      t,
      lang,
    );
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
  // the default in August. One in a pause asks for nothing, so it is passed over.
  const defaultPeriodKey =
    presetPeriodKey ?? oldestOverdue?.periodKey ?? (periods.find((p) => p.offset >= 0 && !p.isPaid && !p.isPaused) ?? periods.find((p) => p.offset >= 0 && !p.isPaid) ?? periods.find((p) => p.offset === 0) ?? periods[0]).key;

  const isVariable = !!bill.isVariableAmount;
  // Suggest the average of past payments for variable bills — it's a better
  // starting point than a stale estimate.
  const periodTotal = isVariable ? (bill.averagePaidAmount ?? bill.amount) : bill.amount;

  // Which part of the period this settles. Whatever the grid was pressed on,
  // or else the first one still owed — never simply "the first", which would
  // re-file a payment already made.
  const settledForPeriod = paidInstallments(bill.payments, defaultPeriodKey);
  const installmentIndex =
    presetInstallmentIndex ??
    oldestOverdue?.installmentIndex ??
    Array.from({ length: installmentTotal }, (_, i) => i).find((i) => !settledForPeriod.has(i)) ??
    installmentTotal - 1;

  // The overdue one at what it is owed for — the figure the late list showed
  // for it, which is the part's price unless an earlier part was overpaid.
  const suggestedBase = oldestOverdue ? oldestOverdue.amount : installmentAmount(bill, periodTotal, installmentIndex);
  const suggestedInDisplay = cents(convert(suggestedBase));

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
        periodKeys: Yup.array().min(1),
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
    initialValues: { amount: suggestedInDisplay, date: toISODay(new Date()), periodKeys: [defaultPeriodKey] },
    validationSchema,
    onSubmit: (values) => {
      if (cardMissing) {
        markTried("card");
        setStep("card");
        return;
      }
      if (spend.blocked) return setStep("amount");
      const keys = values.periodKeys;
      onConfirm(typedInBase, dayToDate(values.date), keys[keys.length - 1], installmentTotal > 1 ? installmentIndex : undefined, picked || undefined, keys.length > 1 ? keys : undefined);
      // Said once it is done, for what it is: the bill, how much, from where, for when.
      toast.success(t("bills.pay.done", { name: bill.name, amount: show(typedAmount), card: cardName, period: nameOf(values.periodKeys) }));
    },
  });

  // Typed in the currency on show, and shown in it as typed.
  const show = (amount: number) => format(amount, displayCurrency);
  const typedAmount = Number(formik.values.amount) || 0;
  const typedInBase = baseCurrency === displayCurrency ? typedAmount : convertToBase(typedAmount);
  // Paying a bill takes the money out of the card picked on the step before —
  // the one it will really go against, which is the main account when the
  // payment names none (rule 22).
  const spend = useSpendCheck(picked || mainAccount(accounts)?.id, typedInBase, { day: parseISODay(formik.values.date) });

  // ── The periods, and what they come to at the bill's price ──
  const { periodKeys } = formik.values;
  const count = periodKeys.length;
  const fullPrice = cents(suggestedInDisplay * count);
  /** Another choice of periods asks for its own amount: what was typed was for the ones before. */
  const choosePeriods = (keys: string[]) => void formik.setValues({ ...formik.values, periodKeys: keys, amount: cents(suggestedInDisplay * keys.length) });
  const differsFromEstimate = isVariable && count === 1 && Math.abs(typedAmount - suggestedInDisplay) > 0.01;

  const selected = periods.filter((p) => periodKeys.includes(p.key));
  // Said while this period still waits: paying a later one does not settle it.
  const payingAhead = selected.some((p) => p.offset > 0) && !(many && !boxes.some((p) => p.offset === 0 && stillToPay(p) && !periodKeys.includes(p.key)));

  const chosenPeriodLabel = nameOf(periodKeys);
  const nextPeriod = many ? nextToPay(boxes, periodKeys) : undefined;

  // The trap this catches: a date from a past period filed against the current
  // one. Paying *ahead* also has a date outside its period, which is normal and
  // must not be flagged — so only a date landing in an earlier period counts.
  const chosenDate = parseISODay(formik.values.date);
  const periodForDate = chosenDate ? periods.find((p) => chosenDate >= p.start && chosenDate <= p.end) : undefined;
  const dateBelongsElsewhere = periodForDate && periodForDate.offset < 0 && !periodKeys.includes(periodForDate.key) && !(many && periodForDate.isPaid) ? periodForDate : undefined;

  // ── The card, said in words, and what it will hold ──
  const named = accounts.find((a) => a.id === picked);
  const main = mainAccount(accounts);
  const cardName = named ? named.name : main ? t("bills.pay.mainCard", { name: main.name }) : t("accounts.noCard");
  const effective = named ?? main;
  const cardNow = effective ? holds[effective.id] : undefined;
  const cardAfter = cardNow !== undefined ? cents(cardNow - typedInBase) : undefined;

  const index = steps.indexOf(step);

  /** Forward only as far as what is filled in allows; back is always free. */
  const goTo = async (target: Step) => {
    const to = steps.indexOf(target);
    if (to > 0) {
      const errors = await formik.validateForm();
      // Each step before the target, in the order they are asked.
      for (const before of steps.slice(0, to)) {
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
        if (before === "when" && errors.date) {
          formik.setFieldTouched("date", true);
          return setStep("when");
        }
        // Said in red under the boxes for as long as none is chosen.
        if (before === "periods" && errors.periodKeys) return setStep("periods");
      }
    }
    setStep(target);
  };

  const stepName = (s: Step) => t(s === "periods" ? `bills.ahead.step_${bill.frequency}` : `bills.pay.step_${s}`);
  // «Πότε, και για ποια περίοδο;» only where the one step asks both.
  const question = step === "periods" ? t(`bills.ahead.ask_${bill.frequency}`) : step === "when" && many ? t("bills.ahead.ask_when") : t(`bills.pay.ask_${step}`);

  const priced = t("bills.ahead.priced", { periods: periodCount(bill, count, t), price: show(suggestedInDisplay) });
  const lessOrMore = cents(fullPrice - typedAmount);
  /** Many periods: how the amount is made up — or, off the bill's price, by how much and what each one came to. */
  const amountNote =
    lessOrMore === 0 || typedAmount === 0
      ? undefined
      : t(lessOrMore > 0 ? "bills.ahead.less" : "bills.ahead.more", { by: show(Math.abs(lessOrMore)), full: show(fullPrice), each: show(typedAmount / count), per: t(`bills.ahead.per_${getIntervalCount(bill) > 1 ? "periods" : bill.frequency}`) });

  const rows: { step: Step; label: string; value: string; sub: string }[] = [
    { step: "card", label: t("bills.pay.rowCard"), value: cardName, sub: t("bills.clear.rowCardSub") },
    { step: "when", label: t("common.date"), value: chosenDate ? formatRecordDay(chosenDate, lang) : "—", sub: t("bills.clear.rowDateSub") },
    { step: many ? "periods" : "when", label: count > 1 ? stepName("periods") : t("bills.pay.rowPeriod"), value: chosenPeriodLabel, sub: count > 1 ? periodCount(bill, count, t) : t("bills.ahead.rowPeriodSub") },
    {
      step: "amount",
      label: t("bills.pay.rowAmount"),
      value: show(typedAmount) + (installmentTotal > 1 ? ` · ${t("bills.pay.partOf", { index: installmentIndex + 1, count: installmentTotal })}` : ""),
      sub: count > 1 ? (amountNote ?? priced) : t("bills.ahead.rowAmountSub"),
    },
  ];

  const periodNotes = (
    <>
      {dateBelongsElsewhere && (
        <Alert color="warning" className="py-2 my-2" style={{ fontSize: "var(--fs-small)" }}>
          <div className="mb-2">{t("bills.periodDateMismatch", { period: nameOf([dateBelongsElsewhere.key]) })}</div>
          <ActionButton
            type="button"
            intent="caution"
            size="sm"
            disabled={dateBelongsElsewhere.isPaid}
            onClick={() => (many ? choosePeriods([dateBelongsElsewhere.key]) : void formik.setFieldValue("periodKeys", [dateBelongsElsewhere.key]))}
          >
            {dateBelongsElsewhere.isPaid ? t("bills.periodAlreadyPaid") : t("bills.usePeriod", { period: nameOf([dateBelongsElsewhere.key]) })}
          </ActionButton>
        </Alert>
      )}

      {/* Say why a past period is already chosen, so it is not mistaken for
          a slip — and that it can be changed. */}
      {oldestOverdue && periodKeys.includes(oldestOverdue.periodKey) && (
        <Alert color="danger" className="py-2 my-2" style={{ fontSize: "var(--fs-small)" }}>
          {t("bills.payingOldestOverdue", { period: nameOf([oldestOverdue.periodKey]) })}
        </Alert>
      )}

      {payingAhead && !dateBelongsElsewhere && (
        <Alert color="info" className="py-2 my-2" style={{ fontSize: "var(--fs-small)" }}>
          {t("bills.payingAheadHint", { period: chosenPeriodLabel })}
        </Alert>
      )}
    </>
  );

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
          else void goTo(steps[index + 1]);
        }}
      >
        <ModalBody>
          <WizardSteps steps={steps} current={step} onGo={(s) => void goTo(s)} label={stepName} large />
          <p className={wizard.prompt}>
            {question}
            {(step === "card" || step === "periods") && <RequiredMark />}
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
                {count > 1 && <FormText>{amountNote ?? `${priced}. ${t("bills.ahead.discount")}`}</FormText>}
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
              {many ? null : presetPeriodKey ? (
                <div className="p-2" style={{ borderRadius: "var(--radius-field)", background: "var(--color-background-secondary)", fontSize: "var(--fs-text)" }}>
                  {t("bills.payForPeriod", { period: chosenPeriodLabel })}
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
                      label: `${periodLabel(bill.frequency, option, t, lang)}${option.offset === 0 ? ` — ${t("bills.periodCurrent")}` : ""}${option.offset < 0 ? ` — ${t("bills.periodPast")}` : ""}${option.isPaid ? ` — ${t("bills.periodAlreadyPaid")}` : ""}`,
                      disabled: option.isPaid,
                    }))}
                    value={periodKeys[0]}
                    onChange={(key) => void formik.setFieldValue("periodKeys", [key])}
                  />
                  <FormText style={{ fontSize: "var(--fs-caption)" }}>{t("bills.paymentPeriodHint")}</FormText>
                </FormGroup>
              )}

              {!many && periodNotes}
            </>
          )}

          {step === "periods" && (
            <>
              {periodNotes}
              <PeriodPicks bill={bill} options={boxes} firstKey={defaultPeriodKey} chosen={periodKeys} onChange={choosePeriods} label={question}>
                <strong>{periodCount(bill, count, t)}</strong> × {show(suggestedInDisplay)} = <strong>{show(fullPrice)}</strong>
                <br />
                {chosenPeriodLabel}
              </PeriodPicks>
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
                    <span className={wiz.wizValue}>
                      {row.value}
                      <span className={wiz.wizSub}>{row.sub}</span>
                    </span>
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
                    −{show(typedAmount)} · {cardName}
                    {count > 1 && chosenDate && <span className={wiz.wizSub}>{t("bills.ahead.oneExpense", { date: formatDay(chosenDate, lang) })}</span>}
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
                {nextPeriod && (
                  <div>
                    <span>{t("bills.ahead.next")}</span>
                    <strong>
                      {nameOf([nextPeriod.key])}
                      <span className={wiz.wizSub}>{t("bills.ahead.nextSub")}</span>
                    </strong>
                  </div>
                )}
              </div>
              {count > 1 && chosenDate && <p className={`${wiz.wizNote} mt-3 mb-0`}>{t("bills.ahead.wholeNow", { month: formatMonthOf(chosenDate, lang) })}</p>}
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
              <ActionButton intent="back" type="button" onClick={() => setStep(steps[index - 1])} disabled={isSaving}>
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
