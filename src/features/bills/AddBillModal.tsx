import { useState } from "react";
import { useFormik } from "formik";
import { Alert, Modal, ModalHeader, ModalBody, FormGroup, Label, Input, FormFeedback, Row, Col } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import type { Bill, BillPayment, CreateBillDTO, Category } from "../../shared/types/IndexTypes";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useTranslation } from "react-i18next";
import { firestoreToDate, toISOMonth } from "../../shared/utils/dates";
import { validationMessage } from "../../shared/utils/validationMessage";
import { categoryLabel } from "../../shared/utils/categories";
import { offeredCategories } from "../../shared/utils/categoryPresets";
import { getIntervalCount } from "./billsUtils";
import { lastPaidAhead, paidThroughLabel } from "./billPeriodText";
import { parseISOMonth } from "../../shared/utils/dates";
import { FORM_MODAL, moneyToneHead } from "../../shared/components/formModal";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import { WizardSteps } from "../transactions/components/WizardSteps";
import { useAuth } from "../../shared/hooks/useAuth";
import { useCachedList } from "../../shared/hooks/useCachedList";
import { matchNameIn } from "../../shared/utils/nameMatch";
import { NameCheck } from "../../shared/components/NameCheck";
import { billKeys } from "./billCache";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { SelectField } from "../../shared/components/SelectField";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { sameValues } from "../../shared/utils/sameValues";
import { BillCheck } from "./BillCheck";
import { BillExtrasStep } from "./BillExtrasStep";
import { BillWhenStep } from "./BillWhenStep";
import { YesNoError } from "./YesNoError";
import { billSchema } from "./billSchema";
import { BILL_STEPS, billComparable, instalmentsOf, pauseFromValues, type BillFormValues } from "./billForm";
import fieldPair from "../../shared/css/FieldPair.module.css";

type Step = (typeof BILL_STEPS)[number];

/** The fields each step asks, for stopping a jump at the first step with something wrong. */
const STEP_FIELDS: Record<Step, (keyof BillFormValues)[]> = {
  what: ["name", "isActive"],
  amount: ["amount", "categoryId", "isVariableAmount"],
  when: ["intervalCount", "installmentCount"],
  extras: ["hasGrace", "graceDays", "hasPause", "pauseFrom", "pauseTo", "pauseMonths", "notes"],
  review: [],
};

interface AddBillModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  bill?: (Bill & { payments?: BillPayment[] }) | null; // present when editing
  onSubmit: (data: CreateBillDTO) => Promise<void>;
}

export default function AddBillModal({ isOpen, onClose, categories, bill, onSubmit }: AddBillModalProps) {
  const { t, i18n } = useTranslation();
  const { convertToBase, convert, baseCurrency, displayCurrency } = useCurrencyConverter();
  const isEdit = !!bill;

  const expenseCategories = categories.filter((c) => c.type === "expense");

  const formik = useFormik<BillFormValues>({
    enableReinitialize: true,
    initialValues: {
      name: bill?.name ?? "",
      // Show the stored (base-currency) amount in the user's display currency for editing.
      amount: bill ? Number(convert(bill.amount).toFixed(2)) : "",
      // A new bill's yes / no answers start on «Ναι»; an edit shows what is stored.
      isVariableAmount: bill ? !!bill.isVariableAmount : true,
      categoryId: bill?.categoryId ?? "",
      frequency: bill?.frequency ?? "monthly",
      intervalCount: bill?.intervalCount ?? 1,
      installmentCount: bill?.installmentCount ?? 1,
      installmentIntervalMonths: bill?.installmentIntervalMonths ?? 1,
      anchorMonth: toISOMonth(bill?.anchorDate ? firestoreToDate(bill.anchorDate) : bill?.createdAt ? firestoreToDate(bill.createdAt) : new Date()),
      startsOn: bill?.startsOn ?? "",
      dueDay: bill?.dueDay ?? "",
      dueMonth: bill?.dueMonth ?? "",
      hasGrace: bill ? (bill.graceDays ?? 0) > 0 : true,
      graceDays: bill?.graceDays ?? "",
      hasPause: bill ? !!bill.pause : true,
      pauseKind: bill?.pause && !bill.pause.to ? "forever" : "stretch",
      // Next month by default: a pause is almost always decided ahead of the
      // month it starts in.
      pauseFrom: bill?.pause?.from ?? toISOMonth(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1)),
      pauseTo: bill?.pause?.to ?? "",
      pauseYearly: bill?.pause?.yearly ?? false,
      pauseMonths: bill?.pause?.months ?? null,
      notes: bill?.notes ?? "",
      isActive: bill ? bill.isActive !== false : true,
    },
    validationSchema: billSchema,
    onSubmit: async (values, { resetForm }) => {
      // An edit with nothing changed writes nothing (and says nothing).
      if (isEdit && sameValues(billComparable(formik.initialValues), billComparable(values))) return;
      try {
        const typed = values.amount as number;
        const amountInBase = baseCurrency === displayCurrency ? typed : convertToBase(typed);
        const interval = Math.max(1, Number(values.intervalCount) || 1);
        const { count: installments, spacing } = instalmentsOf(values);

        // A cleared month input yields NaN, which would become an Invalid Date
        // and be rejected by Firestore — fall back to the current month.
        const [rawYear, rawMonth] = values.anchorMonth.split("-").map(Number);
        const now = new Date();
        const anchorYear = Number.isFinite(rawYear) ? rawYear : now.getFullYear();
        const anchorMonthIndex = Number.isFinite(rawMonth) ? Math.min(Math.max(rawMonth, 1), 12) - 1 : now.getMonth();

        const data: CreateBillDTO = {
          name: values.name.trim(),
          amount: amountInBase,
          isVariableAmount: !!values.isVariableAmount,
          categoryId: values.categoryId,
          frequency: values.frequency,
          intervalCount: interval,
          installmentCount: installments,
          installmentIntervalMonths: spacing,
          // Only meaningful for multi-period cycles, but stored either way so the
          // bucket maths stays stable if the user later raises the interval.
          anchorDate: new Date(anchorYear, anchorMonthIndex, 1),
          dueDay: values.dueDay === "" ? undefined : Number(values.dueDay),
          // 0 and "no grace" are the same thing to every consumer, so the flag
          // never has to be stored alongside the number.
          graceDays: values.hasGrace && values.graceDays !== "" ? Number(values.graceDays) : 0,
          // On an edit, an empty optional field is said out loud as `null`, so the
          // stored value is taken off rather than kept (see `updateBill`).
          dueMonth: values.frequency === "yearly" && values.dueMonth !== "" ? Number(values.dueMonth) : isEdit ? null : undefined,
          notes: values.notes.trim() || (isEdit ? null : undefined),
          // Switched off on an edit is saved as null: an absent field would leave the old pause where it was.
          pause: pauseFromValues(values) ?? (isEdit ? null : undefined),
          // Cleared on an edit is "starts as before", said out loud like the pause.
          startsOn: parseISOMonth(values.startsOn) ? values.startsOn : isEdit ? null : undefined,
          isActive: values.isActive !== false,
        };
        await onSubmit(data);
        resetForm();
        onClose();
      } catch (err) {
        console.error("AddBillModal submit error:", err);
      }
    },
  });

  const { unchanged } = useFormChanged(isEdit ? formik.initialValues : undefined, formik.values, billComparable);

  const handleClose = () => {
    formik.resetForm();
    onClose();
  };

  // Forward only as far as what is filled in allows (an edit's rail is open, but a jump still stops at a step with something
  // wrong on it); back is always free. Opened again, it starts at the first.
  const [step, setStep] = useState<Step>("what");
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setStep("what");
  }
  const index = BILL_STEPS.indexOf(step);
  // Another bill's name is refused (two «ΔΕΗ» rows read as one paid twice);
  // a similar one is only pointed out. From the list the page holds: no read.
  const { currentUser } = useAuth();
  const otherBillNames = useCachedList<Bill>(billKeys.all(currentUser?.uid ?? ""))
    .filter((b) => b.id !== bill?.id)
    .map((b) => b.name);
  const nameMatch = matchNameIn(formik.values.name, otherBillNames);
  const goTo = async (target: Step) => {
    const to = BILL_STEPS.indexOf(target);
    if (to > 0 && nameMatch?.kind === "same") {
      void formik.setFieldTouched("name", true, false);
      setStep("what");
      return;
    }
    if (to > 0) {
      const errors = await formik.validateForm();
      for (const s of BILL_STEPS.slice(0, to)) {
        const bad = STEP_FIELDS[s].filter((field) => errors[field]);
        if (bad.length > 0) {
          void formik.setTouched({ ...formik.touched, ...Object.fromEntries(bad.map((field) => [field, true])) }, false);
          setStep(s);
          return;
        }
      }
    }
    setStep(target);
  };

  const { frequency } = formik.values;
  const intervalCount = Math.max(1, Number(formik.values.intervalCount) || 1);

  const lang = i18n.resolvedLanguage ?? "en";
  // Paid ahead, and now counted in other periods: those paid no longer match, so they are asked for again (`[bill:prepay]`).
  const recounted = !!bill && (frequency !== bill.frequency || intervalCount !== getIntervalCount(bill) || (intervalCount > 1 && formik.values.anchorMonth !== formik.initialValues.anchorMonth));
  const paidUntil = recounted ? lastPaidAhead(bill, bill.payments ?? []) : undefined;
  const unfits = bill && paidUntil && t("bills.ahead.unfits", { until: paidThroughLabel(bill.frequency, paidUntil, lang) });
  return (
    <Modal {...FORM_MODAL} isOpen={isOpen} toggle={handleClose} centered scrollable>
      {/* A bill is money going out: the red tone rides on the HEADER (rule 15a),
          not over the body, where the figures are. */}
      <ModalHeader className={moneyToneHead("expense")} toggle={handleClose}>
        {isEdit ? t("bills.editBill") : t("bills.newBill")}
      </ModalHeader>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "review") void formik.submitForm();
          else void goTo(BILL_STEPS[index + 1]);
        }}
      >
        <ModalBody>
          <WizardSteps steps={BILL_STEPS} current={step} onGo={(target) => void goTo(target)} label={(s) => t(`bills.wizard.step_${s}`)} open={isEdit} large />
          {step !== "review" && (
            <div className="fw-semibold mb-3" style={{ fontSize: "var(--fs-lead)" }}>
              {t(`bills.wizard.title_${step}`)}
            </div>
          )}

          {step === "what" && (
            <>
              <FormGroup>
                <Label className="small fw-medium" for="bill-name">
                  {t("common.name")}
                  <RequiredMark />
                </Label>
                <Input
                  id="bill-name"
                  aria-required
                  name="name"
                  placeholder={t("bills.namePlaceholder")}
                  value={formik.values.name}
                  onChange={formik.handleChange}
                  onBlur={formik.handleBlur}
                  invalid={!!(formik.touched.name && formik.errors.name)}
                />
                <FormFeedback>{validationMessage(formik.errors.name, t)}</FormFeedback>
                <NameCheck match={nameMatch?.kind === "same" && !formik.touched.name ? null : nameMatch} />
              </FormGroup>
              <YesNoChoice className="mb-0" required question={t("bills.qActive")} questionHint={t("bills.activeSwitchHint")} value={formik.values.isActive} onChange={(yes) => formik.setFieldValue("isActive", yes)} />
              <YesNoError form={formik} name="isActive" />
            </>
          )}

          {step === "amount" && (
            <>
              {/* On a phone one under the other: half of it breaks a category's name mid-word. */}
              <Row className={`g-2 mb-3 ${fieldPair.pair}`}>
                <Col xs={12} sm={6}>
                  <FormGroup className="mb-0">
                    <Label className="small fw-medium" for="bill-amount">
                      {formik.values.isVariableAmount ? t("bills.estimatedAmount") : t("common.amount")}
                      <RequiredMark />
                    </Label>
                    {/* Stored as Formik's handleChange stores a number box: "" or a number. */}
                    <MoneyInput
                      id="bill-amount"
                      required
                      name="amount"
                      value={formik.values.amount}
                      onChange={(v) => formik.setFieldValue("amount", v === "" ? "" : Number(v))}
                      onBlur={() => formik.setFieldTouched("amount", true)}
                      invalid={!!(formik.touched.amount && formik.errors.amount)}
                    >
                      <FormFeedback>{validationMessage(formik.errors.amount, t)}</FormFeedback>
                    </MoneyInput>
                  </FormGroup>
                </Col>
                <Col xs={12} sm={6}>
                  <FormGroup className="mb-0">
                    <Label className="small fw-medium" for="bill-category">
                      {t("common.category")}
                      <RequiredMark />
                    </Label>
                    <SelectField
                      id="bill-category"
                      label={t("common.category")}
                      required
                      options={[
                        { value: "", label: t("bills.selectCategory") },
                        ...offeredCategories(expenseCategories, [formik.values.categoryId]).sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: categoryLabel(c.name, t), icon: c.icon })),
                      ]}
                      value={formik.values.categoryId}
                      onChange={(categoryId) => formik.setFieldValue("categoryId", categoryId)}
                      onBlur={() => formik.setFieldTouched("categoryId", true)}
                      invalid={!!(formik.touched.categoryId && formik.errors.categoryId)}
                      placeholder={t("bills.selectCategory")}
                    />
                    <FormFeedback>{validationMessage(formik.errors.categoryId, t)}</FormFeedback>
                  </FormGroup>
                </Col>
              </Row>
              {/* A changing amount — for electricity, water and friends. «Ναι» needs
                  nothing more: the amount above becomes the estimate. */}
              <YesNoChoice
                className="mb-0"
                required
                question={t("bills.qVariable")}
                questionHint={t("bills.variableAmountHint")}
                value={formik.values.isVariableAmount}
                onChange={(yes) => formik.setFieldValue("isVariableAmount", yes)}
              />
              <YesNoError form={formik} name="isVariableAmount" />

            </>
          )}

          {step === "when" && <BillWhenStep form={formik} unfits={unfits} />}

          {step === "extras" && <BillExtrasStep form={formik} />}

          {step === "review" && (
            <BillCheck
              stored={isEdit ? formik.initialValues : undefined}
              values={formik.values}
              category={(id) => expenseCategories.find((c) => c.id === id)}
              toBase={baseCurrency === displayCurrency ? (typed) => typed : convertToBase}
              warning={
                unfits && (
                  <Alert color="warning" className="py-2 small">
                    {unfits}
                  </Alert>
                )
              }
              onGo={(target) => void goTo(target)}
            />
          )}
        </ModalBody>

        <DialogFooter
          back={
            step === "what" ? (
              <ActionButton intent="cancel" type="button" onClick={handleClose}>
                {t("common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton intent="back" type="button" onClick={() => setStep(BILL_STEPS[index - 1])}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
          {step === "review" ? (
            <>
              <UnchangedHint show={unchanged} />
              <ActionButton intent="save" type="submit" disabled={formik.isSubmitting || unchanged}>
                {formik.isSubmitting ? t("common.saving") : isEdit ? t("bills.saveChanges") : t("bills.addBill")}
              </ActionButton>
            </>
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
