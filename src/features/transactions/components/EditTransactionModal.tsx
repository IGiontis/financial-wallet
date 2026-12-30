import { useMemo, useState, useEffect } from "react";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import { useFormik } from "formik";
import * as Yup from "yup";
import { dayToDate, happenedDayError, NOT_IN_FUTURE, toDayField } from "../../../shared/utils/dates";
import { toast } from "react-toastify";
import { Modal, ModalHeader, ModalBody, FormGroup, Label, Input, FormFeedback, FormText, Row, Col } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import type { Transaction, UpdateTransactionDTO, Category, FuelMetadata, FuelType } from "../../../shared/types/IndexTypes";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { useTranslation } from "react-i18next";
import { DateField } from "../../../shared/components/DateField";
import { validationMessage } from "../../../shared/utils/validationMessage";
import { PayeeInput } from "./PayeeInput";
import AccountPicker from "../../accounts/AccountPicker";
import ReviewCard from "../../accounts/ReviewCard";
import { useAccountList, useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { accountMissing, chosenAccount } from "../../accounts/accountsUtils";
import { SpendNote } from "../../accounts/SpendNote";
import { useSpendCheck } from "../../accounts/useSpendCheck";
import { useStepTried } from "../../../shared/hooks/useStepTried";
import { withCounted, type CountedChange } from "../../accounts/accountsUtils";
import { usePayees } from "../hooks/usePayees";
import { useTransactions } from "../hooks/useTransactions";
import { frequentCategoryIds } from "../../categories/frequentCategories";
import { shownUnitPrice, typedUnitPrice, unitPriceInBase } from "../fuelPrice";
import { frequentPayees, recentPayees } from "../payeeStore";
import { FuelDetailsPanel } from "../../categories/FuelDetailsPanel";
import CategoryPicker from "../../categories/CategoryPicker";
import { seededName } from "../../../shared/utils/categoryPresets";
import { TransactionReview } from "./TransactionReview";
import { TypeBadge, WizardSteps } from "./WizardSteps";
import styles from "./css/TransactionWizard.module.css";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { tellFailure } from "../../../shared/feedback/tellFailure";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { LockNote } from "./LockNote";
import type { LockState } from "../hooks/useRecordLocks";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { sameValues } from "../../../shared/utils/sameValues";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";
import { round2 } from "../../../shared/utils/rounding";
import { goalPaid } from "../../../shared/utils/moneyModel";
import { useGoalExpenseEdit } from "../../budget/useGoalExpenseEdit";
import { GoalPaysLines } from "../../budget/components/GoalPaysLines";
import fieldPair from "../../../shared/css/FieldPair.module.css";

// ─── Form shape ───────────────────────────────────────────────────────────────

interface EditTransactionFormValues {
  amount: number | "";
  type: "income" | "expense";
  categoryId: string;
  date: string;
  description: string;
  notes: string;
  showFuelDetails: boolean;
  fuelType: FuelType | "";
  pricePerUnit: number | "";
  quantity: number | "";
  odometer: number | "";
  place: string;
  accountId: string;
}

// The stored date as the LOCAL calendar day it falls on, the day the list shows: `toISOString()` reads it in UTC, and a record at
// local midnight in Greece would open on the day before.

// ─── Steps ────────────────────────────────────────────────────────────────────

// The same wizard as adding, without the first step: an expense cannot become an income by editing. The type rides along as a
// badge instead.
const STEPS = ["category", "account", "details", "review"] as const;
type Step = (typeof STEPS)[number];

// ─── Validation ───────────────────────────────────────────────────────────────

/** `storedDate` is the record's own day: kept, it is never refused, even in the future; one picked here must be today or earlier. */
const validationSchemaFor = (storedDate: string) => Yup.object({
  amount: Yup.number().typeError("validation.amountNumber").required("validation.amountRequired").positive("validation.mustBeGreaterThanZero").max(10_000_000, "validation.amountTooLarge"),
  type: Yup.mixed<"income" | "expense">().oneOf(["income", "expense"]).required(),
  categoryId: Yup.string().required("validation.categoryRequired"),
  date: Yup.string()
    .required("validation.dateRequired")
    .test("not-future", NOT_IN_FUTURE, (v) => !v || !happenedDayError(v, new Date(), storedDate)),
  description: Yup.string().required("validation.payeeRequired").max(30, "validation.maxChars|30"),
  notes: Yup.string().max(300, "validation.maxChars|300"),
  showFuelDetails: Yup.boolean(),
  fuelType: Yup.string().when("showFuelDetails", {
    is: true,
    then: (s) => s.required("validation.fuelTypeRequired"),
    otherwise: (s) => s.optional(),
  }),
  pricePerUnit: Yup.number().when("showFuelDetails", {
    is: true,
    then: (s) => s.typeError("validation.mustBeNumber").required("validation.priceRequired").positive("validation.mustBeGreaterThanZero"),
    otherwise: (s) => s.optional(),
  }),
  quantity: Yup.number().when("showFuelDetails", {
    is: true,
    then: (s) => s.typeError("validation.mustBeNumber").required("validation.quantityRequired").positive("validation.mustBeGreaterThanZero"),
    otherwise: (s) => s.optional(),
  }),
  odometer: Yup.number().typeError("validation.mustBeNumber").min(0, "validation.mustBePositive").optional(),
  place: Yup.string().max(20, "validation.maxChars|20").optional(),
});

// ─── Props ────────────────────────────────────────────────────────────────────

interface EditTransactionModalProps {
  transaction: Transaction;
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  /** `counted`: the bank readings that had counted the record are corrected in the same write. */
  onSubmit: (transactionId: string, data: UpdateTransactionDTO, counted?: CountedChange) => Promise<void>;
  /**
   * Half of a linked set — see `useRecordLocks`. The expense of a goal a friend paid keeps its amount, date, card and type from the
   * debt: only the payee (when the debt names the expense), the category and the notes change here. One a goal still open paid
   * changes whole, and the goal with it.
   */
  lock?: LockState;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function EditTransactionModal({ transaction, isOpen, onClose, categories, onSubmit, lock }: EditTransactionModalProps) {
  const [step, setStep] = useState<Step>("category");
  const { t } = useTranslation();
  const { payees } = usePayees();
  // Already in the cache from the page behind the form — no extra read.
  const { data: history = [] } = useTransactions();
  // The categories picked most lately go first in the picker — from the list already here.
  const frequent = useMemo(() => ({ expense: frequentCategoryIds(history, "expense", new Date()), income: frequentCategoryIds(history, "income", new Date()) }), [history]);
  const { format, convert, convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();
  // An edit is read as a correction of the money too: 100 made 80 gives the
  // card 20 back, even past a bank reading — see `adjustCheckInsForEdit`.
  const { accounts: moneyAccounts, checkIns } = useMoneyAccounts();
  const [adjustReading, setAdjustReading] = useState(true);
  // The card step is there only when there are cards on the Banks & cash page.
  const accounts = useAccountList();
  // Its money is written with another record, a debt's or a goal's: only its words change here.
  // Except an expense a goal still open paid: the goal pays it again as corrected.
  const paidByGoal = lock?.lock?.kind === "goalPaid" ? lock.lock : undefined;
  const goalEdit = useGoalExpenseEdit(transaction, !!paidByGoal?.ownMoney);
  const covered = lock?.lock?.kind === "covered" ? lock.lock : goalEdit.open ? undefined : paidByGoal;
  // Not known yet whether the debts, or a goal still open, hold this one: nothing is saved until it is.
  const checking = !!lock?.pending || goalEdit.loading;
  const withCards = accounts.length > 0 && !covered && !goalEdit.byHolder;
  const steps: readonly Step[] = useMemo(() => (withCards ? STEPS : STEPS.filter((s) => s !== "account")), [withCards]);
  const afterCategory: Step = withCards ? "account" : "details";
  // The card is required: an older record that names none is asked for one, and the error shows only once Next was pressed without
  // it. One whose card was deleted keeps it, unless another is chosen.
  const { tried, mark: markTried, reset: resetTried } = useStepTried<Step>();
  const cardMissing = (value: string) => withCards && accountMissing(accounts, value, transaction.accountId);
  const cardFor = (value: string) => chosenAccount(accounts, value, transaction.accountId);

  const initialIsFuelCategory = categories.some((c) => c.id === transaction.categoryId && seededName(c) === "Fuel");
  const [isFuelCategory, setIsFuelCategory] = useState(initialIsFuelCategory);

  const displayAmount = round2(convert(transaction.amount));
  const editableType = (transaction.type === "investment" ? "expense" : transaction.type) as "income" | "expense";

  const openedPrice = transaction.metadata ? shownUnitPrice(transaction.metadata, convert) : "";
  /** Price and quantity as the form opened with: the amount stays the stored one. */
  const sameFuel = (v: Pick<EditTransactionFormValues, "pricePerUnit" | "quantity">) =>
    !!transaction.metadata && Number(v.pricePerUnit) === openedPrice && Number(v.quantity) === transaction.metadata.quantity;
  /** An amount left as it was is the stored one, to the cent. */
  const inBase = (amount: number | "") => convertToBase(Number(amount), transaction.amount);
  /** What a change of its money does to the goal that paid it; nothing when only its words change. */
  const goalPays = (data: UpdateTransactionDTO) => (goalEdit.open && (data.amount !== transaction.amount || !!data.date || (data.accountId ?? undefined) !== transaction.accountId) ? goalEdit.edit(data) : undefined);

  const storedDate = toDayField(transaction.date);
  const validationSchema = useMemo(() => validationSchemaFor(storedDate), [storedDate]);

  const formik = useFormik<EditTransactionFormValues>({
    enableReinitialize: true,
    initialValues: {
      amount: displayAmount, type: editableType, categoryId: transaction.categoryId,
      date: toDayField(transaction.date), description: transaction.description,
      notes: transaction.notes ?? "",
      showFuelDetails: initialIsFuelCategory && !!transaction.metadata,
      fuelType: transaction.metadata?.fuelType ?? "",
      pricePerUnit: openedPrice,
      quantity: transaction.metadata?.quantity ?? "",
      odometer: transaction.metadata?.odometer ?? "",
      place: transaction.metadata?.place ?? "",
      accountId: transaction.accountId ?? "",
    },
    validationSchema,
    onSubmit: async (values, { resetForm }) => {
      // Nothing changed, nothing written (and no toast saying it was).
      if (unchangedNow(values)) return;
      if (cardMissing(values.accountId)) {
        markTried("account");
        setStep("account");
        return;
      }
      // The card as it will be written: chosen, or the only place there is.
      const accountId = withCards ? cardFor(values.accountId) : values.accountId;
      try {
        const amountInBase = inBase(values.amount);
        const metadata: FuelMetadata | undefined = values.showFuelDetails
          ? {
              fuelType: values.fuelType as FuelType,
              pricePerUnit:
                transaction.metadata && sameFuel(values) ? unitPriceInBase(transaction.metadata) : typedUnitPrice(Number(values.pricePerUnit), Number(values.quantity), amountInBase, baseCurrency === displayCurrency),
              quantity: Number(values.quantity),
              totalCost: amountInBase,
              ...(values.odometer !== "" ? { odometer: Number(values.odometer) } : {}),
              ...(values.place ? { place: values.place } : {}),
            }
          : undefined;

        const data: UpdateTransactionDTO = covered
          ? {
              // The money is the debt's or the goal's: written back exactly as stored, never
              // through the display currency, so not a cent can drift.
              amount: transaction.amount, type: transaction.type, categoryId: values.categoryId,
              // Kept as stored: an unchanged day is not sent again.
              date: undefined,
              description: covered.payeeLocked ? transaction.description : values.description,
              notes: values.notes.trim() ? values.notes : null, metadata: transaction.metadata,
              accountId: transaction.accountId ?? null,
            }
          : {
              amount: amountInBase, type: values.type, categoryId: values.categoryId,
              // Sent only when changed: a day kept stays exactly as stored, and a record dated in the future can still be corrected in its
              // other fields.
              date: values.date === storedDate ? undefined : dayToDate(values.date), description: values.description,
              notes: values.notes.trim() ? values.notes : null, metadata,
              accountId: accountId || null,
            };

        const paid = goalPays(data);
        // The readings that already counted it are corrected with it, unless switched off on the check step. A covered expense's money
        // didn't move, so there is nothing to correct.
        const change: CountedChange = {
          accounts: moneyAccounts,
          moves: [
            { was: transaction, is: { ...transaction, type: values.type, amount: amountInBase, date: dayToDate(values.date), accountId: accountId || undefined } },
            // The goal's own records with it: one it gains or loses is corrected from nothing, or to nothing.
            ...(paid?.moved ?? []).map(({ was, is }) => ({ was, is: is ?? { ...was, amount: 0 } })),
          ],
        };
        // Named only when one did count it: most corrections cost no read.
        const counted = adjustReading && !covered && withCounted(change, checkIns) !== checkIns ? change : undefined;
        if (paid) await goalEdit.save(paid, () => toast.error(t("transactions.updateFailed")), counted);
        else await onSubmit(transaction.id, data, counted);
        toast.success(t("transactions.updatedSuccess", { name: values.description }));
        celebrateSave({ kind: "edit", collection: "transactions", id: transaction.id });
        resetForm();
        resetTried();
        setStep("category");
        onClose();
      } catch (err) {
        tellFailure(t("transactions.updateFailed"), err);
      }
    },
  });

  // Can the card carry the CHANGE? What this expense already takes from the card it is still on is given back first; moved to
  // another card, the whole amount leaves that one.
  const onSameAccount = (transaction.accountId ?? "") === cardFor(formik.values.accountId);
  const typed = inBase(formik.values.amount);
  const preview =
    typed > 0 && !formik.errors.date && formik.values.date
      ? goalPays({ amount: typed, date: formik.values.date === storedDate ? undefined : dayToDate(formik.values.date), accountId: (withCards ? cardFor(formik.values.accountId) : transaction.accountId) || null })
      : undefined;
  // Paid by someone who held it, only what is above their money is the card's.
  const held = goalEdit.byHolder ? { now: preview?.pays ?? goalPaid(transaction), before: goalPaid(transaction) } : { now: 0, before: 0 };
  const spend = useSpendCheck(formik.values.type === "expense" ? cardFor(formik.values.accountId) : undefined, round2(typed - held.now), {
    already: transaction.type === "expense" && onSameAccount ? round2(transaction.amount - held.before) : 0,
  });

  // «No change, no Save»: compared with what the form opened with. With fuel details on, the amount is price × quantity, so
  // those two are what count, not the rounded total.
  const comparable = (v: EditTransactionFormValues) => (v.showFuelDetails ? { ...v, amount: undefined } : v);
  const { unchanged } = useFormChanged(formik.initialValues, formik.values, comparable);
  const unchangedNow = (values: EditTransactionFormValues) => sameValues(comparable(formik.initialValues), comparable(values));

  useEffect(() => {
    if (formik.values.showFuelDetails && formik.values.pricePerUnit !== "" && formik.values.quantity !== "") {
      formik.setFieldValue("amount", sameFuel(formik.values) ? displayAmount : round2(Number(formik.values.pricePerUnit) * Number(formik.values.quantity)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formik.values.pricePerUnit, formik.values.quantity, formik.values.showFuelDetails]);

  /** A new category: Fuel opens its extra fields, any other closes them. Nothing else is filled in. */
  const handleCategorySelect = (categoryId: string, category: Category) => {
    formik.setFieldValue("categoryId", categoryId);
    const isF = seededName(category) === "Fuel";
    setIsFuelCategory(isF);
    if (!isF) {
      formik.setFieldValue("showFuelDetails", false);
      formik.setFieldValue("fuelType", "");
      formik.setFieldValue("pricePerUnit", "");
      formik.setFieldValue("quantity", "");
      formik.setFieldValue("odometer", "");
      formik.setFieldValue("place", "");
    }
    setStep(afterCategory);
  };

  const goBack = () => setStep(steps[Math.max(0, steps.indexOf(step) - 1)]);

  const handleClose = () => {
    formik.resetForm();
    resetTried();
    setStep("category");
    onClose();
  };

  /** Past the card step only with a card or cash chosen. */
  const leaveAccount = () => {
    if (cardMissing(formik.values.accountId)) return markTried("account");
    setStep("details");
  };

  const handleReview = async () => {
    if (cardMissing(formik.values.accountId)) {
      markTried("account");
      return setStep("account");
    }
    const errors = await formik.validateForm();
    if (Object.keys(errors).length === 0) {
      setStep("review");
    } else {
      formik.setTouched(Object.keys(formik.values).reduce((acc, k) => ({ ...acc, [k]: true }), {}));
    }
  };

  // The amount as typed, already in the display currency: shown, not converted again.
  const formatAmount = (n: number) => format(n, displayCurrency);

  // The few payees this category is usually paid to, so most entries are one tap.
  const suggestedPayees = useMemo(() => frequentPayees(history, formik.values.categoryId || undefined), [history, formik.values.categoryId]);
  const recentPayeeNames = useMemo(() => recentPayees(history), [history]);

  return (
    <Modal {...FORM_MODAL} isOpen={isOpen} toggle={handleClose} centered size="md">
      {/* Which way the money goes is said on the HEADER, not in the body, where the red and green figures are. */}
      <ModalHeader className={moneyToneHead(formik.values.type === "income" ? "income" : "expense")} toggle={handleClose}>
        {t("transactions.editTransaction")}
      </ModalHeader>

      <ModalBody>
        <WizardSteps steps={steps} current={step} onGo={setStep} />

        {/* ── 1. Which category ── */}
        {step === "category" && (
          <>
            {/* The type is not a step here and not a control anywhere: the
                badge states it, and the line below says why it cannot move. */}
            <p className={`${styles.prompt} d-flex align-items-center gap-2`}>
              <span>
                {t("transactions.wizard.pickCategory")}
                <RequiredMark />
              </span>
              <TypeBadge type={formik.values.type} />
            </p>
            <CategoryPicker
              manage="link"
              categories={categories}
              value={formik.values.categoryId}
              type={formik.values.type}
              frequent={formik.values.type === "income" ? frequent.income : frequent.expense}
              onChange={handleCategorySelect}
              invalid={!!(formik.touched.categoryId && formik.errors.categoryId)}
            />
            {formik.touched.categoryId && formik.errors.categoryId && <FormFeedback className="d-block">{validationMessage(formik.errors.categoryId, t)}</FormFeedback>}
            <p style={{ fontSize: "var(--fs-caption)", color: "var(--color-text-secondary)", marginTop: 5, marginBottom: 0 }}>
              {t("transactions.typeLockedOnEdit")}
            </p>
          </>
        )}

        {/* ── 2. The figures ── */}
        {/* ── Which card ── only when there are cards to choose from. */}
        {step === "account" && (
          <>
            <p className={`${styles.prompt} d-flex align-items-center gap-2`}>
              <span>
                {t(formik.values.type === "income" ? "transactions.wizard.pickAccountIn" : "transactions.wizard.pickAccount")}
                <RequiredMark />
              </span>
              <TypeBadge type={formik.values.type} />
            </p>
            <AccountPicker
              value={formik.values.accountId}
              income={formik.values.type === "income"}
              replaces={transaction}
              invalid={tried("account")}
              onChoose={(id) => {
                formik.setFieldValue("accountId", id);
                setStep("details");
              }}
            />
          </>
        )}

        {step === "details" && (
          <form id="edit-transaction-form" onSubmit={formik.handleSubmit} noValidate>
            <p className={`${styles.prompt} d-flex align-items-center gap-2`}>
              {t("transactions.wizard.fillDetails")}
              <TypeBadge type={formik.values.type} />
            </p>
            {(covered || checking || goalEdit.open) && (
              <div className="mb-3">
                <LockNote state={lock} onLeave={handleClose} />
              </div>
            )}

            {/* ── Amount + Date ── */}
            <Row className={`g-3 ${fieldPair.pair}`}>
              <Col xs={6}>
                <FormGroup className="mb-0">
                  <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
                    {t("common.amount")}
                    <RequiredMark />
                    {formik.values.showFuelDetails && <span style={{ fontSize: "var(--fs-caption)", color: "var(--bs-primary)", marginLeft: 6 }}>{t("transactions.autoCalculated")}</span>}
                  </Label>
                  {/* Stored as Formik's handleChange stores a number box: "" or a number. */}
                  <MoneyInput
                    name="amount" required
                    value={formik.values.amount}
                    onChange={(v) => formik.setFieldValue("amount", v === "" ? "" : Number(v))}
                    onBlur={() => formik.setFieldTouched("amount", true)}
                    readOnly={formik.values.showFuelDetails}
                    disabled={!!covered}
                    inputStyle={formik.values.showFuelDetails ? { background: "var(--color-background-secondary)", cursor: "not-allowed" } : {}}
                    invalid={!!(formik.touched.amount && formik.errors.amount) || spend.blocked}
                  >
                    <FormFeedback>{validationMessage(formik.errors.amount, t)}</FormFeedback>
                  </MoneyInput>
                  {/* The card must carry the CHANGE, not the whole amount: what this record already takes from it is given back first (`already`). */}
                  <SpendNote check={spend} onLeave={handleClose} />
                </FormGroup>
              </Col>
              <Col xs={6}>
                <FormGroup className="mb-0">
                  <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("common.date")}
                    <RequiredMark />
                  </Label>
                  <DateField
                    happened
                    name="date"
                    value={formik.values.date}
                    onChange={(v) => formik.setFieldValue("date", v)}
                    onBlur={() => formik.setFieldTouched("date", true)}
                    invalid={!!(formik.touched.date && formik.errors.date)}
                    disabled={!!covered}
                  />
                  {formik.touched.date && formik.errors.date && <FormFeedback className="d-block">{validationMessage(formik.errors.date, t)}</FormFeedback>}
                </FormGroup>
              </Col>
            </Row>

            {/* ── Payee ── */}
            <Row className="g-3 mt-1">
              <Col xs={12}>
                <FormGroup className="mb-0">
                  <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("transactions.payee")}
                    <RequiredMark />
                  </Label>
                  <PayeeInput
                    value={formik.values.description}
                    payees={payees}
                    suggested={suggestedPayees}
                    recent={recentPayeeNames}
                    required
                    placeholder={t("transactions.payeePlaceholder")}
                    disabled={!!covered?.payeeLocked}
                    error={formik.touched.description && validationMessage(formik.errors.description, t)}
                    onChange={(v) => formik.setFieldValue("description", v)}
                    onBlur={() => formik.setFieldTouched("description", true)}
                  />
                </FormGroup>
              </Col>
            </Row>

            {/* ── Fuel toggle ── not on a covered expense: it would set the amount. */}
            {isFuelCategory && !covered && (
              <div
                style={{ marginTop: 12, padding: "10px 14px", background: "color-mix(in srgb, var(--bs-primary) 6%, var(--color-surface))", borderRadius: "var(--radius-card)", border: "1px solid color-mix(in srgb, var(--bs-primary) 25%, transparent)", display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", userSelect: "none" }}
                onClick={() => {
                  const next = !formik.values.showFuelDetails;
                  formik.setFieldValue("showFuelDetails", next);
                  if (!next) {
                    formik.setFieldValue("fuelType", "");
                    formik.setFieldValue("pricePerUnit", "");
                    formik.setFieldValue("quantity", "");
                    formik.setFieldValue("odometer", "");
                    formik.setFieldValue("place", "");
                    formik.setFieldValue("amount", "");
                  }
                }}
              >
                <div>
                  <p style={{ fontSize: "var(--fs-text)", fontWeight: 600, color: "var(--bs-primary)", margin: 0 }}>⛽ {t("transactions.fuelDetails")}</p>
                  <p style={{ fontSize: "var(--fs-caption)", color: "var(--color-text-secondary)", margin: 0 }}>
                    {formik.values.showFuelDetails ? t("transactions.fuelHint") : t("transactions.fuelHintOff")}
                  </p>
                </div>
                <div style={{ width: 40, height: 22, borderRadius: "var(--radius-pill)", background: formik.values.showFuelDetails ? "var(--bs-primary)" : "var(--color-border-primary)", position: "relative", flexShrink: 0, transition: "background 0.2s" }}>
                  <div style={{ position: "absolute", top: 3, left: formik.values.showFuelDetails ? 21 : 3, width: 16, height: 16, borderRadius: "var(--radius-round)", background: "var(--color-surface)", transition: "left 0.2s", boxShadow: "var(--shadow-sm)" }} />
                </div>
              </div>
            )}

            {/* ── Fuel details panel ── */}
            {isFuelCategory && !covered && formik.values.showFuelDetails && (
              <FuelDetailsPanel
                fuelType={formik.values.fuelType} pricePerUnit={formik.values.pricePerUnit}
                quantity={formik.values.quantity} odometer={formik.values.odometer} place={formik.values.place}
                errors={{ fuelType: formik.errors.fuelType, pricePerUnit: formik.errors.pricePerUnit as string | undefined, quantity: formik.errors.quantity as string | undefined, odometer: formik.errors.odometer as string | undefined, place: formik.errors.place }}
                touched={{ fuelType: formik.touched.fuelType, pricePerUnit: formik.touched.pricePerUnit, quantity: formik.touched.quantity, odometer: formik.touched.odometer, place: formik.touched.place }}
                setFieldValue={formik.setFieldValue} setFieldTouched={formik.setFieldTouched}
              />
            )}

            {/* ── Notes ── */}
            <FormGroup className="mb-0 mt-3">
              <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("common.notes")}</Label>
              <Input
                type="textarea" name="notes" rows={3} placeholder={t("common.optionalNote")}
                value={formik.values.notes} onChange={formik.handleChange} onBlur={formik.handleBlur}
                invalid={!!(formik.touched.notes && formik.errors.notes)}
              />
              <FormFeedback>{validationMessage(formik.errors.notes, t)}</FormFeedback>
              <FormText style={{ fontSize: "var(--fs-caption)" }}>{formik.values.notes.length} / 300</FormText>
            </FormGroup>
          </form>
        )}

        {/* ── 3. Read it back before it is written ── */}
        {/* The card first, then the amount — as the steps asked them. */}
        {step === "review" && (
          <TransactionReview
            subtitle={t("goals.reviewBeforeSaving")}
            values={formik.values}
            categories={categories}
            formatAmount={formatAmount}
            currency={displayCurrency}
            lead={
              !covered &&
              !goalEdit.byHolder && (
                <ReviewCard
                  accountId={formik.values.accountId}
                  income={formik.values.type === "income"}
                  adjust={{ on: adjustReading, onChange: setAdjustReading }}
                  // The record as it will be: what the card holds after the change.
                  editing={
                    formik.values.amount === ""
                      ? undefined
                      : {
                          original: transaction,
                          changed: {
                            ...transaction,
                            amount: typed,
                            date: dayToDate(formik.values.date),
                            accountId: cardFor(formik.values.accountId) || undefined,
                          },
                        }
                  }
                />
              )
            }
          />
        )}
        {step === "review" && preview && goalEdit.goal && (
          <div className="mt-3">
            <GoalPaysLines name={goalEdit.goal.name} left={preview.left} pays={preview.pays} amount={typed} />
          </div>
        )}
      </ModalBody>

      <DialogFooter
        back={
          step === "category" ? (
            <ActionButton intent="cancel" onClick={handleClose}>
              {t("common.cancel")}
            </ActionButton>
          ) : (
            <ActionButton intent="back" onClick={goBack} disabled={formik.isSubmitting}>
              {t("common.back")}
            </ActionButton>
          )
        }
      >
        {step === "category" && (
          <ActionButton intent="next" disabled={!formik.values.categoryId} onClick={() => setStep(afterCategory)}>{t("common.next")}</ActionButton>
        )}
        {step === "account" && <ActionButton intent="next" onClick={leaveAccount}>{t("common.next")}</ActionButton>}
        {/* «No change, no Save»: opening a record and closing it again never
            offers to save it back unchanged — on the details step or the review. */}
        {(step === "details" || step === "review") && (
          <>
            <UnchangedHint show={unchanged} />
            {step === "details" && <ActionButton intent="next" disabled={unchanged || checking || spend.blocked} onClick={handleReview}>{t("transactions.reviewChanges")}</ActionButton>}
            {step === "review" && (
              <ActionButton intent="save" onClick={() => formik.submitForm()} disabled={formik.isSubmitting || checking || unchanged || spend.blocked}>
                {formik.isSubmitting ? t("common.saving") : t("transactions.confirmAndSave")}
              </ActionButton>
            )}
          </>
        )}
      </DialogFooter>
    </Modal>
  );
}
