import { useState } from "react";
import { DecimalInput } from "../../shared/components/DecimalInput";
import { celebrateSave } from "../../shared/feedback/saveFeedback";
import { FormFeedback, FormGroup, Input, InputGroup, InputGroupText, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { PayeeInput } from "../transactions/components/PayeeInput";
import { WizardSteps } from "../transactions/components/WizardSteps";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useCreateDebt, useEditDebt } from "./useDebts";
import { monthlyInstalment } from "./debtsUtils";
import { DateField } from "../../shared/components/DateField";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import { RateHelpButton } from "./RateExplainer";
import styles from "./css/DebtsPage.module.css";
import wiz from "../../shared/css/Wizard.module.css";
import segmented from "../../shared/css/Segmented.module.css";
import { firestoreToDate, parseISODay, toISODay, happenedDayError, formatRecordDay } from "../../shared/utils/dates";
import type { CreateDebtDTO, Debt, DebtDirection, DebtRateType } from "../../shared/types/IndexTypes";
import { MoneyMovedPicker } from "./MoneyMovedPicker";
import { SpendNote } from "../accounts/SpendNote";
import { useSpendCheck } from "../accounts/useSpendCheck";
import { FORM_MODAL, moneyToneHead } from "../../shared/components/formModal";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { toast } from "react-toastify";
import { useInvestmentGoals } from "../budget/useInvestments";
import { isSavingsGoal } from "../budget/goalKinds";
import { useCoveredFunding } from "../budget/useCoveredFunding";
import { goalSpendCategoryId } from "../budget/goalCategory";
import { coveredFundingVars } from "../budget/coveredFunding";
import { coveredEdit, isLive } from "../budget/coveredLink";
import { useCoveredLink } from "../budget/useCoveredLink";
import { CoveredWaiting } from "./CoveredWaiting";
import { useCategories } from "../transactions/hooks/useTransactions";
import { CheckLines, FormCheck, type CheckRow } from "../../shared/components/FormCheck";
import { changedAnswers, type Answer } from "../../shared/utils/changedAnswers";
import { DEBT_CATEGORY_ID, VIRTUAL_CATEGORIES, categoryLabel } from "../../shared/utils/categories";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { accountMissing, chosenAccount, mainAccount, storedCardName } from "../accounts/accountsUtils";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { SelectField } from "../../shared/components/SelectField";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { asNumber } from "../../shared/utils/sameValues";

// Local calendar day, not `toISOString()`: in Greece that is still yesterday
// until three in the morning.
const today = () => toISODay(new Date());
const asInput = (n: number | undefined) => (n === undefined || n === null ? "" : String(n));
const cents = (n: number) => Math.round(n * 100) / 100;

// WHERE and WHEN before HOW MUCH: the amount sits on the money step, under its
// card, and is weighed against what that card held on that day (rule 22).
const DEBT_STEPS = ["who", "dates", "money", "interest", "review"] as const;
type Step = (typeof DEBT_STEPS)[number];
const STEP_LABEL: Record<Step, string> = {
  who: "debts.addWizard.stepWho",
  interest: "debts.addWizard.stepInterest",
  dates: "debts.addWizard.stepDates",
  money: "debts.addWizard.stepMoney",
  review: "debts.addWizard.stepReview",
};

/**
 * Recording a loan, as numbered steps: who, whether money moved (and through
 * which card) and how much, whether it is a loan with interest, when — then the check (`FormCheck`)
 * and the receipt of what gets paid back. Save is only on the review.
 *
 * Direction is a pair of buttons rather than a sign on the amount: "which way
 * did the money go" is the one thing that must never be ambiguous, and a minus
 * sign in a text field is exactly the kind of detail that is misread once and
 * then never noticed again.
 *
 * Given a `debt`, the same wizard corrects it instead (the rail is open, so any
 * step can be reached at once). Same fields, same rules, filled in from what
 * was saved — a second form for editing would be a second place for the two to
 * drift apart.
 */
export default function AddDebtModal({
  knownPeople,
  onClose,
  debt,
  defaultPerson,
  embedded = false,
  onSaved,
}: {
  /** As a step of another dialog — its content only, inside that dialog (no dialog on a dialog). */
  embedded?: boolean;
  /** After a save, in place of `onClose` (which then means Cancel only): with the name it was saved under. */
  onSaved?: (saved: { person: string }) => void;
  knownPeople: string[];
  onClose: () => void;
  debt?: Debt;
  /** Who a new loan is with, when it is added from their own sheet. */
  defaultPerson?: string;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { baseCurrency, format: formatCurrency } = useCurrencyConverter();
  // The same locale the money formatter uses: 3,5% in Greek, 3.5% in English.
  const pct = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  const create = useCreateDebt();
  const edit = useEditDebt();
  // Runs once: from the press until the server answers (debts wait for it),
  // Save says «Αποθήκευση…» and nothing can save again or close the dialog.
  const [runSave, savingNow] = useRunOnce();
  const saving = savingNow;
  const [savingCovered, setSavingCovered] = useState(false);
  const accounts = useAccountList();

  const [step, setStep] = useState<Step>("who");
  const [direction, setDirection] = useState<DebtDirection>(debt?.direction ?? "owed_by_me");
  const [person, setPerson] = useState(debt?.person ?? defaultPerson ?? "");
  // Opened from a person's own page, the person is already said: it is shown
  // and locked, so a new debt cannot land on someone else by a slip. Which way
  // it goes is still asked (owner, 2026-11-26).
  const personLocked = !debt && !!defaultPerson;
  const [label, setLabel] = useState(debt?.label ?? "");
  const [amount, setAmount] = useState(asInput(debt?.amount));
  const [date, setDate] = useState(() => (debt ? toISODay(debt.date) : today()));
  const [dueDate, setDueDate] = useState(() => (debt?.dueDate ? toISODay(debt.dueDate) : ""));
  // A term is what made it a loan when it was saved (see below), so it is what
  // answers the question for a saved debt.
  // «Με τόκο;» starts on «Όχι» — a plain debt — on every new debt (owner,
  // 2026-11-26, replacing the «Ναι» of 2026-11-12): most debts between people
  // carry no interest, and a loan is the one that has to be said out loud.
  const [withInterest, setWithInterest] = useState<boolean | undefined>(debt ? (debt.termMonths ?? 0) > 0 : false);
  const [rateType, setRateType] = useState<DebtRateType>(debt?.rateType ?? "fixed");
  const [rate, setRate] = useState(debt?.rateType === "floating" ? "" : asInput(debt?.interestRate));
  const [base, setBase] = useState(asInput(debt?.baseRate));
  const [margin, setMargin] = useState(asInput(debt?.margin));
  const [term, setTerm] = useState(asInput(debt?.termMonths));
  const [free, setFree] = useState(asInput(debt?.interestFreeMonths));
  const [touched, setTouched] = useState(false);
  const [askedInterest, setAskedInterest] = useState(false);
  // Where the money went or came from. `null`: not answered yet — a new debt
  // starts with neither tile chosen (no prefill, tiles included); an edit shows
  // what is stored. `undefined` is «Όχι», a debt with no money handed over (or
  // one saved before cards existed). A string is «Ναι»: a card must then be
  // chosen (item 97a), and a saved "" (the main account, from before cards were
  // required) asks again.
  const [account, setAccount] = useState<string | undefined | null>(debt ? debt.accountId : null);
  const [moneyTried, setMoneyTried] = useState(false);
  // «No change, no Save»: a correction saved with nothing changed would still
  // write (and bump `updatedAt` on every device), so it is not offered. What is
  // typed, by meaning (`useFormChanged`): figures as numbers, names trimmed, and
  // the loan's figures only when it is a loan (and the rate's parts only for
  // its kind). The card answer keeps «not answered» / «Όχι» / «Ναι, κάρτα» apart.
  const loanAnswers = withInterest === true;
  const typedNow = {
    direction,
    person,
    label,
    amount: asNumber(amount),
    date,
    dueDate,
    withInterest,
    rateType: loanAnswers ? rateType : undefined,
    rate: loanAnswers && rateType !== "floating" ? asNumber(rate) : undefined,
    base: loanAnswers && rateType === "floating" ? asNumber(base) : undefined,
    margin: loanAnswers && rateType === "floating" ? asNumber(margin) : undefined,
    term: loanAnswers ? asNumber(term) : undefined,
    free: loanAnswers ? asNumber(free) : undefined,
    account: account === null ? "unanswered" : account === undefined ? "no" : `card:${account}`,
  };
  const [opened] = useState(typedNow);
  const { unchanged } = useFormChanged(debt ? opened : undefined, typedNow);
  // Borrowed, with no money reaching a card, because it went to a goal — the
  // friend who paid the ski hotel. Only on a new debt: it writes the goal's
  // deposit and the expense with it, as «Το πλήρωσε κάποιος για μένα» does.
  const { data: allGoals = [] } = useInvestmentGoals();
  const goals = allGoals.filter((g) => isSavingsGoal(g) && g.isActive && !g.isCompleted);
  const { data: categories = [] } = useCategories();
  const expenseCategories = categories.filter((c) => c.type === "expense");
  const [goalId, setGoalId] = useState("");
  const [goalCategory, setGoalCategory] = useState("");
  // «Πήγε σε στόχο;» — asked only for a new debt, borrowed, with no card, while
  // there is a goal to name. Neither answer starts picked: «Ναι» links money to a
  // goal (owner, 2026-11-19), and only «Ναι» opens the goal picker.
  const [toGoalAnswer, setToGoalAnswer] = useState<boolean | undefined>(undefined);
  const goalAsked = !debt && direction === "owed_by_me" && account === undefined && goals.length > 0;
  const coveredFunding = useCoveredFunding();
  const forGoal = goalAsked && toGoalAnswer === true ? goals.find((g) => g.id === goalId) : undefined;
  // Until another is picked: what the goal is for, else «Άλλο έξοδο».
  const goalDefaultCategory = goalSpendCategoryId(forGoal, expenseCategories) || expenseCategories[0]?.id || "";
  const goalMissing = goalAsked && (toGoalAnswer === undefined || (toGoalAnswer && !forGoal));
  // A saved debt that paid part of a goal: the goal's deposit and the expense
  // follow what is saved here (see `coveredEdit`), and which way the money went
  // and that no card moved stay as they are — they are what make it that debt.
  const covered = useCoveredLink(debt);
  const linked = isLive(covered.link);
  // «Ναι» needs its card; a covered debt's money step is not asked (no card moved).
  const moneyMissing = !linked && (account === null || (account !== undefined && accountMissing(accounts, account, debt?.accountId)) || goalMissing);
  // As written: the card chosen, or the only place there is. With no places at all, as before.
  const writtenAccount = account === null ? undefined : account === undefined || accounts.length === 0 || linked ? account : chosenAccount(accounts, account, debt?.accountId);

  const value = parseFloat(amount);
  const termValue = parseInt(term, 10);
  const freeValue = Number.isFinite(parseInt(free, 10)) ? Math.max(parseInt(free, 10), 0) : 0;
  // A term is enough to make it a loan: twelve άτοκες δόσεις charge nothing and
  // are still a fixed payment with a known end.
  const isLoanEntry = withInterest === true && Number.isFinite(termValue) && termValue > 0;

  // A floating loan is quoted in two parts, and only the second one is the
  // bank's for keeps. What every figure below is worked out from is their sum —
  // which is true today and will be something else at the next reset.
  const floating = rateType === "floating";
  const num = (raw: string) => (Number.isFinite(parseFloat(raw)) ? parseFloat(raw) : 0);
  const allInRate = floating ? Math.max(num(base) + num(margin), 0) : Math.max(num(rate), 0);
  const instalment = isLoanEntry && Number.isFinite(value) ? monthlyInstalment(value, allInRate, termValue, freeValue) : 0;
  const personOk = person.trim() !== "";
  const amountOk = Number.isFinite(value) && value > 0;
  const when = parseISODay(date);
  const lent = debt?.direction === "owed_to_me" && debt.accountId !== undefined ? debt : undefined;
  // Money I LEND leaves my card; money I borrow arrives on it (rule 22).
  const spend = useSpendCheck(direction === "owed_to_me" ? (typeof writtenAccount === "string" ? writtenAccount : undefined) : undefined, value, {
    day: when,
    replaces: lent,
  });
  // The day the debt began happened: today or earlier, whether or not money
  // moved (the safer reading of the owner's rule, 2026-11-14). An edit may keep
  // the day it had. The due date is a plan and may be later.
  const dateError = happenedDayError(date, new Date(), debt ? toISODay(debt.date) : undefined);

  const index = DEBT_STEPS.indexOf(step);
  // Forward only as far as what is filled in allows; back is always free.
  const goTo = (target: Step) => {
    // Each step before the target, in the order they are asked.
    for (const before of DEBT_STEPS.slice(0, DEBT_STEPS.indexOf(target))) {
      if (before === "who" && !personOk) {
        setTouched(true);
        return setStep("who");
      }
      if (before === "money" && spend.blocked) return setStep("money");
      if (before === "money" && (moneyMissing || !amountOk)) {
        if (moneyMissing) setMoneyTried(true);
        if (!amountOk) setTouched(true);
        return setStep("money");
      }
      if (before === "interest" && withInterest === undefined) {
        setAskedInterest(true);
        return setStep("interest");
      }
      if (before === "dates" && (!when || dateError)) return setStep("dates");
    }
    setStep(target);
  };

  // The two cells that appear in both layouts, written once.
  const termField = (
    <FormGroup className="flex-fill">
      <Label className="small fw-medium" for="debt-term">
        {t("debts.termMonths")}
      </Label>
      <InputGroup>
        <Input id="debt-term" type="number" min={1} step="1" inputMode="numeric" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="60" />
        <InputGroupText>{t("debts.monthsUnit")}</InputGroupText>
      </InputGroup>
    </FormGroup>
  );

  const freeField = (
    <FormGroup className="flex-fill">
      <Label className="small fw-medium" for="debt-free">
        {t("debts.interestFree")}
      </Label>
      <InputGroup>
        <Input id="debt-free" type="number" min={0} step="1" inputMode="numeric" value={free} onChange={(e) => setFree(e.target.value)} placeholder="0" />
        <InputGroupText>{t("debts.monthsUnit")}</InputGroupText>
      </InputGroup>
    </FormGroup>
  );

  const save = () => void runSave(saveNow);
  const saveNow = async () => {
    if (unchanged) return;
    setTouched(true);
    if (!personOk || !amountOk || !when || dateError || spend.blocked) return;
    if (moneyMissing) {
      setMoneyTried(true);
      setStep("money");
      return;
    }

    // The index date says when the rate was last read. Re-saving a loan to fix
    // its label has not re-read anything, so an unchanged rate keeps its date.
    const rateUnchanged = debt?.rateType === "floating" && debt.baseRate === num(base) && debt.margin === num(margin);
    const reviewedAt = rateUnchanged && debt?.rateReviewedAt ? debt.rateReviewedAt : new Date();

    const data: CreateDebtDTO = {
      person: person.trim(),
      direction,
      label: label.trim() || undefined,
      amount: value,
      date: when,
      dueDate: parseISODay(dueDate) ?? undefined,
      // Only when both are there: a rate without a term cannot be amortised,
      // and half a loan is worse than none. On a floating loan the stored rate
      // is the sum of the two parts, so anything reading only that still gets
      // the rate in force; the parts are kept beside it so the index can be
      // updated on its own when it moves.
      interestRate: isLoanEntry && allInRate > 0 ? allInRate : undefined,
      termMonths: isLoanEntry ? termValue : undefined,
      interestFreeMonths: isLoanEntry && freeValue > 0 ? freeValue : undefined,
      rateType: isLoanEntry && floating ? "floating" : undefined,
      baseRate: isLoanEntry && floating ? num(base) : undefined,
      margin: isLoanEntry && floating ? num(margin) : undefined,
      rateReviewedAt: isLoanEntry && floating ? reviewedAt : undefined,
      accountId: writtenAccount,
    };

    if (forGoal) {
      const who = person.trim();
      setSavingCovered(true);
      void saveWithoutWaiting(
        coveredFunding,
        coveredFundingVars({
          goal: forGoal,
          who,
          amount: value,
          date: when,
          categoryId: goalCategory || goalDefaultCategory,
          notes: t("goalWizard.coveredNote", { who }),
          expenseNotes: t("goalWizard.coveredExpenseNote", { who }),
          debt: { label: data.label ?? forGoal.name, dueDate: data.dueDate },
        }),
        () => toast.error(t("goalWizard.coveredFailed")),
      ).finally(() => {
        setSavingCovered(false);
        // The new debt's id is the batch's own: the row that appears is lit.
        celebrateSave({ kind: "new", collection: "debts" });
        toast.success(t("toasts.debtCreated", { name: who }));
        if (onSaved) onSaved({ person: who });
        else onClose();
      });
      return;
    }
    if (debt) {
      if (!covered.ready) return;
      const plan = coveredEdit(debt, data, covered.link);
      if (!plan.ok) {
        toast.error(t("debts.coveredLocked"));
        return;
      }
      // Never waits for the server (`saveWithoutWaiting`): the debt and its
      // money are on screen at once, the dialog closes with the toast; a
      // refusal puts them back and the hook says so (`debts.saveFailed`).
      void saveWithoutWaiting(edit, { debtId: debt.id, data, covered: plan.edit, storedDate: firestoreToDate(debt.date) }, undefined, [["debts", debt.id]]);
      celebrateSave({ kind: "edit", collection: "debts", id: debt.id });
      toast.success(t("toasts.debtUpdated", { name: data.person }));
      if (onSaved) onSaved({ person: data.person });
      else onClose();
      return;
    }
    // A new debt's id is made by the hook: the row that appears is the one lit.
    void saveWithoutWaiting(create, data);
    celebrateSave({ kind: "new", collection: "debts" });
    toast.success(t("toasts.debtCreated", { name: data.person }));
    if (onSaved) onSaved({ person: data.person });
    else onClose();
  };

  // ── The review ──────────────────────────────────────────────────────────
  const borrowed = direction === "owed_by_me";
  const due = parseISODay(dueDate);
  /** Where the money went or came from, for an answer as `typedNow` keeps it. */
  const moneyName = (answer: string) => {
    if (answer === "no") return t("debts.noMoney");
    if (answer === "unanswered") return "—";
    const id = answer.slice("card:".length);
    const named = storedCardName(accounts.length === 0 || linked ? id : chosenAccount(accounts, id, debt?.accountId), accounts, t);
    if (named) return named;
    if (accounts.length > 0 && !linked) return t("accounts.notChosen");
    const main = mainAccount(accounts);
    return main ? t("debts.wizard.mainCard", { name: main.name }) : t("accounts.noCard");
  };
  const otherName = (() => {
    const c = expenseCategories.find((x) => x.id === goalDefaultCategory);
    return c ? categoryLabel(c.name, t) : "—";
  })();
  const goalCategoryName = (() => {
    const c = expenseCategories.find((x) => x.id === (goalCategory || goalDefaultCategory));
    return c ? `${c.icon ?? ""} ${categoryLabel(c.name, t)}`.trim() : "—";
  })();
  const dayName = (day: string) => {
    const at = parseISODay(day);
    return at ? formatRecordDay(at, lang) : "";
  };
  const months = (n: number | undefined) => (n ? t("debts.addWizard.months", { count: n }) : "");
  const rateParts = (b: number, m: number) => t("debts.rateParts", { base: pct.format(b), margin: pct.format(m) });
  const moneyLabel = t(borrowed ? "debts.loanInto" : "debts.loanFrom");
  const answers: Answer<typeof typedNow>[] = [
    { label: t("debts.direction"), of: (v) => v.direction, say: (v) => t(v.direction === "owed_by_me" ? "debts.iBorrowed" : "debts.iLent") },
    { label: t("debts.person"), of: (v) => v.person, say: (v) => v.person },
    { label: t("debts.what"), of: (v) => v.label, say: (v) => v.label },
    { label: t("debts.when"), of: (v) => v.date, say: (v) => dayName(v.date) },
    { label: t("debts.dueDate"), of: (v) => v.dueDate, say: (v) => dayName(v.dueDate) },
    { label: moneyLabel, of: (v) => v.account, say: (v) => moneyName(v.account) },
    { label: t("common.amount"), of: (v) => v.amount, say: (v) => formatCurrency(v.amount ?? 0) },
    { label: t("debts.addWizard.stepInterest"), of: (v) => v.withInterest, say: (v) => t(v.withInterest ? "debts.addWizard.interestYes" : "debts.addWizard.plain") },
    // The loan's own figures: only while it is one.
    ...(loanAnswers
      ? [
          { label: t("debts.addWizard.rateType"), of: (v: typeof typedNow) => v.rateType, say: (v: typeof typedNow) => (v.rateType ? t(v.rateType === "floating" ? "debts.rateFloating" : "debts.rateFixed") : "") },
          {
            label: t("debts.interestRate"),
            of: (v: typeof typedNow) => [v.rate ?? null, v.base ?? null, v.margin ?? null],
            say: (v: typeof typedNow) => (v.rateType === "floating" ? rateParts(v.base ?? 0, v.margin ?? 0) : v.rateType ? `${pct.format(v.rate ?? 0)}%` : ""),
          },
          { label: t("debts.termMonths"), of: (v: typeof typedNow) => v.term, say: (v: typeof typedNow) => months(v.term) },
          { label: t("debts.interestFree"), of: (v: typeof typedNow) => v.free, say: (v: typeof typedNow) => months(v.free) },
        ]
      : []),
  ];
  const what = label.trim() || forGoal?.name || "";
  const rows: CheckRow<Step>[] = [
    ...(what ? [{ step: "who" as const, title: what, sub: t("debts.what") }] : []),
    { step: "dates", title: when ? formatRecordDay(when, lang) : "—", sub: due ? `${t("debts.dueDate")} ${formatRecordDay(due, lang)}` : t("debts.when") },
    // A debt with no money moved says so: it is not a missing answer.
    ...(linked ? [] : [{ step: "money" as const, title: moneyName(typedNow.account), sub: typeof account === "string" ? moneyLabel : undefined }]),
    ...(forGoal ? [{ step: "money" as const, title: `${forGoal.icon ?? "🎯"} ${forGoal.name}`, sub: `${t("debts.toGoal")} · ${goalCategoryName}` }] : []),
    ...(isLoanEntry
      ? [
          {
            step: "interest" as const,
            title: `${pct.format(allInRate)}% · ${months(termValue)}`,
            sub: [t(floating ? "debts.rateFloating" : "debts.rateFixed"), floating && rateParts(num(base), num(margin)), freeValue > 0 && `${t("debts.interestFree")}: ${months(freeValue)}`].filter(Boolean).join(" · "),
          },
        ]
      : []),
  ];
  const without = [!what && t("debts.no.what"), !due && t("debts.no.due"), !isLoanEntry && t("debts.no.interest"), isLoanEntry && freeValue === 0 && t("debts.no.free")].filter((part) => part !== false);
  // The receipt adds up to the cent: the total is the instalments, rounded once,
  // and the interest is what is left of it after the loan itself.
  const receiptTotal = isLoanEntry && amountOk ? cents(instalment * termValue) : amountOk ? value : 0;
  const receiptInterest = isLoanEntry && amountOk ? Math.max(cents(receiptTotal - value), 0) : 0;

  const title = (() => {
    if (step === "who") return t("debts.addWizard.titleWho");
    if (step === "interest") return t("debts.addWizard.titleInterest");
    if (step === "dates") return t("debts.addWizard.titleDates");
    if (step === "money") return t(borrowed ? "debts.moneyMovedIn" : "debts.moneyMovedOut");
    return "";
  })();

  const content = (
    <>
      {/* The tone rides on the HEADER, so the red and green figures in the body
          stay readable (rule 15a): red for a debt I owe, green for one owed to me. */}
      <ModalHeader className={moneyToneHead(borrowed ? "expense" : "income")} toggle={saving || savingCovered ? undefined : onClose}>
        {debt ? t("debts.editLoan") : t("debts.add")}
      </ModalHeader>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "review") {
            if (!unchanged) save();
          }
          else goTo(DEBT_STEPS[index + 1]);
        }}
      >
        <ModalBody>
          <WizardSteps steps={DEBT_STEPS} current={step} onGo={goTo} label={(s) => t(STEP_LABEL[s])} open={!!debt} large />
          {!covered.ready && <CoveredWaiting />}
          {/* The interest step asks its question in the tiles' own label. */}
          {title && (
            <div className="fw-semibold mb-3" style={{ fontSize: "var(--fs-lead)" }} aria-hidden={step === "interest" || step === "money" ? true : undefined}>
              {title}
              {/* These two steps are one question each, asked in the title; the tiles' group says it is required. */}
              {(step === "interest" || (step === "money" && !linked)) && <RequiredMark />}
            </div>
          )}

          {step === "who" && (
            <>
              {/* Two answers, half the row each, and the selected side filled in
                  the colour that side means everywhere else: red is money you owe. */}
              <div className={`${segmented.group} ${segmented.even} mb-3`} role="group" aria-label={t("debts.direction")}>
                <button
                  type="button"
                  className={`${segmented.item} ${segmented.owe} ${direction === "owed_by_me" ? segmented.active : ""}`}
                  aria-pressed={direction === "owed_by_me"}
                  disabled={linked}
                  onClick={() => setDirection("owed_by_me")}
                >
                  {t("debts.iBorrowed")}
                </button>
                <button
                  type="button"
                  className={`${segmented.item} ${segmented.lend} ${direction === "owed_to_me" ? segmented.active : ""}`}
                  aria-pressed={direction === "owed_to_me"}
                  disabled={linked}
                  onClick={() => setDirection("owed_to_me")}
                >
                  {t("debts.iLent")}
                </button>
              </div>
              {linked && <p className="small text-body-secondary">{t("debts.coveredEditHint", { goal: covered.goalName || debt?.label || "" })}</p>}

              <FormGroup>
                <Label className="small fw-medium">
                  {t("debts.person")}
                  <RequiredMark />
                </Label>
                {/* The same picker the payee field uses. It was a native
                    `datalist`, which most phone keyboards ignore outright — so
                    there were no suggestions at all, and a name spelled a shade
                    differently started a second person with the debts split. */}
                <PayeeInput
                  required
                  disabled={personLocked}
                  value={person}
                  payees={knownPeople}
                  onChange={setPerson}
                  invalid={touched && !personOk}
                  placeholder={t("debts.personPlaceholder")}
                  wording={{ field: "debts.person", useTyped: "debts.useTypedPerson", empty: "debts.noPersonMatches" }}
                />
                {touched && !personOk && <div className="invalid-feedback d-block">{t("debts.addWizard.personNeeded")}</div>}
                {personLocked && <div className="form-text">{t("debts.addWizard.personLocked", { name: person })}</div>}
              </FormGroup>

              <FormGroup className="mb-0">
                <Label className="small fw-medium" for="debt-what">
                  {t("debts.what")}
                </Label>
                <Input id="debt-what" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("debts.whatPlaceholder")} />
              </FormGroup>
            </>
          )}

          {/* A loan, rather than money between two people. Two figures turn one
              into the other, and the cost of it appears before anything is
              saved — which is the moment it is worth knowing. */}
          {step === "interest" && (
            <YesNoChoice
              required
              question={t("debts.addWizard.titleInterest")}
              hideQuestion
              value={withInterest}
              onChange={setWithInterest}
              yesLabel={t("debts.addWizard.interestYes")}
              yesHint={t("debts.addWizard.interestYesHint")}
              noLabel={t("debts.addWizard.interestNo")}
              noHint={t("debts.addWizard.interestNoHint")}
              className="mb-0"
            >
              {/* Fixed or floating, before any figure is typed. Most mortgages
                  here are floating — an index plus a margin, re-read every few
                  months — and a loan recorded as fixed quietly promises a
                  payment the bank never promised. */}
              <div className={`${segmented.group} ${segmented.even} mb-1`} role="group" aria-label={t("debts.addWizard.rateType")}>
                <button type="button" className={`${segmented.item} ${!floating ? segmented.active : ""}`} aria-pressed={!floating} onClick={() => setRateType("fixed")}>
                  {t("debts.rateFixed")}
                </button>
                <button type="button" className={`${segmented.item} ${floating ? segmented.active : ""}`} aria-pressed={floating} onClick={() => setRateType("floating")}>
                  {t("debts.rateFloating")}
                </button>
              </div>
              <div className="small text-body-secondary mb-2">
                {t("debts.rateTypeHint")}
                <RateHelpButton formatCurrency={formatCurrency} locale={lang} />
              </div>

              {/* Two fields to a row, never three. At 375px a third one squeezes
                  the number inputs to forty pixels and "300" cannot be read in
                  the box it was typed into. */}
              {floating ? (
                <>
                  <div className="d-flex gap-2">
                    <FormGroup className="flex-fill">
                      <Label className="small fw-medium" for="debt-base">
                        {t("debts.baseRate")}
                      </Label>
                      <InputGroup>
                        <DecimalInput id="debt-base" allowNegative value={base} onChange={setBase} placeholder="2,4" />
                        <InputGroupText>%</InputGroupText>
                      </InputGroup>
                    </FormGroup>

                    <FormGroup className="flex-fill">
                      <Label className="small fw-medium" for="debt-margin">
                        {t("debts.margin")}
                      </Label>
                      <InputGroup>
                        <DecimalInput id="debt-margin" value={margin} onChange={setMargin} placeholder="1,2" />
                        <InputGroupText>%</InputGroupText>
                      </InputGroup>
                    </FormGroup>
                  </div>

                  <div className="d-flex gap-2">
                    {termField}
                    {freeField}
                  </div>
                </>
              ) : (
                <>
                  <div className="d-flex gap-2">
                    <FormGroup className="flex-fill">
                      <Label className="small fw-medium" for="debt-rate">
                        {t("debts.interestRate")}
                      </Label>
                      <InputGroup>
                        <DecimalInput id="debt-rate" value={rate} onChange={setRate} placeholder="7" />
                        <InputGroupText>%</InputGroupText>
                      </InputGroup>
                    </FormGroup>
                    {termField}
                  </div>

                  <div className="d-flex gap-2">
                    {freeField}
                    <div className="flex-fill" />
                  </div>
                </>
              )}
              <small className="text-body-secondary d-block mb-2">{t("debts.interestFreeHint")}</small>
              {!isLoanEntry && <div className={`${wiz.wizNote} mb-2`}>{t("debts.addWizard.noTermNote")}</div>}

              {instalment > 0 && (
                <div className={styles.loanPreview}>
                  <span className={styles.loanPreviewAmount}>
                    {t("debts.instalmentIs", { amount: formatCurrency(instalment) })}
                    {floating && <span className={styles.loanPreviewNote}> · {t("debts.atTodaysRate")}</span>}
                  </span>
                  <span className={styles.loanPreviewCost}>{t("debts.loanCost", { total: formatCurrency(receiptTotal), interest: formatCurrency(receiptInterest) })}</span>
                  {floating && <span className={styles.loanPreviewCost}>{t("debts.rateParts", { base: pct.format(num(base)), margin: pct.format(num(margin)) })} = {pct.format(allInRate)}%</span>}
                  {freeValue > 0 && allInRate > 0 && <span className={styles.loanPreviewCost}>{t("debts.freeThenCharged", { free: freeValue, rate: pct.format(allInRate) })}</span>}
                </div>
              )}
            </YesNoChoice>
          )}
          {step === "interest" && askedInterest && withInterest === undefined && <div className="invalid-feedback d-block">{t("debts.addWizard.answerNeeded")}</div>}

          {step === "dates" && (
            <>
              <FormGroup>
                <Label className="small fw-medium" for="debt-date">
                  {t("debts.when")}
                  <RequiredMark />
                </Label>
                <DateField id="debt-date" name="debt-date" happened value={date} onChange={setDate} placeholder={t("common.date")} invalid={!!dateError} />
                {!when && <div className="invalid-feedback d-block">{t("debts.addWizard.dateNeeded")}</div>}
                {dateError && <div className="invalid-feedback d-block">{t(dateError)}</div>}
              </FormGroup>
              <FormGroup className="mb-0">
                <Label className="small fw-medium" for="debt-due">
                  {t("debts.dueDate")}
                </Label>
                <DateField id="debt-due" name="debt-due" clearable value={dueDate} onChange={setDueDate} placeholder={t("debts.dueDate")} />
                <small className="text-body-secondary">{t("debts.dueDateHint")}</small>
              </FormGroup>
            </>
          )}

          {/* Borrowed: which card it came into. Lent: which card it left. It
              moves that card, as a transaction would — and, being a loan, is
              neither income nor spending. Kept in the tree on a covered debt,
              hidden: which way and "no card" are what make that debt. */}
          {step === "money" && (
            <>
              {linked && <p className="small text-body-secondary">{t("debts.coveredEditHint", { goal: covered.goalName || debt?.label || "" })}</p>}
              <div className={linked ? "d-none" : undefined}>
                <MoneyMovedPicker
                  value={account}
                  onChange={(next) => {
                    // A new yes / no answer opens fresh: its card is not wrong before it is asked.
                    if (typeof next !== typeof account) setMoneyTried(false);
                    setAccount(next);
                  }}
                  income={borrowed}
                  replaces={lent}
                  invalid={moneyTried}
                  hideQuestion
                  toGoal={
                    !debt && borrowed && goals.length > 0 ? (
                      <div className={styles.toGoal}>
                        <YesNoChoice
                          required
                          question={t("debts.toGoalAsk")}
                          value={toGoalAnswer}
                          onChange={setToGoalAnswer}
                          yesLabel={t("debts.toGoalYes")}
                          noLabel={t("debts.toGoalNo")}
                          className="mb-0"
                        >
                          <Label className="small fw-medium" for="debt-goal">
                            {t("debts.toGoalWhich")}
                            <RequiredMark />
                          </Label>
                          {/* Nothing chosen in advance: the reader names the goal. */}
                          <SelectField
                            id="debt-goal"
                            size="sm"
                            label={t("debts.toGoalWhich")}
                            required
                            options={goals.map((g) => ({ value: g.id, label: g.name, icon: g.icon ?? "🎯" }))}
                            value={goalId}
                            onChange={setGoalId}
                            invalid={moneyTried && !forGoal}
                            placeholder={t("debts.toGoalPick")}
                          />
                          {moneyTried && !forGoal && <div className="invalid-feedback d-block">{t("debts.toGoalNeeded")}</div>}
                          {forGoal && (
                            <>
                              <Label className="small fw-medium mt-2" for="debt-goal-category">
                                {t("debts.toGoalCategory")}
                              </Label>
                              {/* Nothing chosen in advance: left empty, the expense goes where the goal's
                                  own category says at save — and the review says so. */}
                              <SelectField
                                id="debt-goal-category"
                                size="sm"
                                label={t("debts.toGoalCategory")}
                                options={[{ value: "", label: t("debts.toGoalCategoryNone", { fallback: otherName }) }, ...expenseCategories.map((c) => ({ value: c.id, label: categoryLabel(c.name, t), icon: c.icon }))]}
                                value={goalCategory}
                                onChange={setGoalCategory}
                              />
                              <p className="small text-body-secondary mb-0 mt-2">{t("debts.toGoalHint", { goal: forGoal.name })}</p>
                            </>
                          )}
                        </YesNoChoice>
                        {moneyTried && toGoalAnswer === undefined && <div className="invalid-feedback d-block mt-2">{t("debts.addWizard.answerNeeded")}</div>}
                      </div>
                    ) : undefined
                  }
                />
              </div>
              {/* How much, once where it went or came from is answered. */}
              <FormGroup className="mt-3 mb-0">
                <Label className="small fw-medium" for="debt-amount">
                  {t("common.amount")}
                  <RequiredMark />
                </Label>
                <MoneyInput id="debt-amount" required min={0} currency={baseCurrency} value={amount} onChange={setAmount} invalid={touched && !amountOk}>
                  <FormFeedback>{t("debts.wizard.amountNeeded")}</FormFeedback>
                </MoneyInput>
                <SpendNote check={spend} onLeave={onClose} />
              </FormGroup>

            </>
          )}

          {step === "review" && (
            <FormCheck
              icon={VIRTUAL_CATEGORIES[DEBT_CATEGORY_ID].icon}
              title={person.trim() || "—"}
              figure={formatCurrency(amountOk ? value : 0)}
              line={t(borrowed ? "debts.iBorrowed" : "debts.iLent")}
              changes={changedAnswers(debt && opened, typedNow, answers)}
              rows={rows}
              onGo={goTo}
              without={without}
            >
              {/* The total is exactly the instalments, so the lines add up. */}
              <CheckLines
                title={t(borrowed ? "debts.addWizard.receiptOut" : "debts.addWizard.receiptIn")}
                lines={[
                  { label: t("debts.addWizard.principal"), value: formatCurrency(amountOk ? value : 0) },
                  { label: t("debts.addWizard.interestTotal"), value: formatCurrency(receiptInterest) },
                  { label: t("debts.addWizard.total"), value: formatCurrency(receiptTotal), total: true },
                  ...(isLoanEntry && amountOk ? [{ label: t("debts.addWizard.instalment"), value: formatCurrency(instalment), sub: floating ? t("debts.atTodaysRate") : undefined }] : []),
                ]}
              />
              {withInterest && !isLoanEntry && <div className={wiz.wizNote}>{t("debts.addWizard.noTermNote")}</div>}
            </FormCheck>
          )}
        </ModalBody>

        <DialogFooter
          back={
            step === "who" ? (
              <ActionButton intent="cancel" type="button" onClick={onClose} disabled={saving}>
                {t("common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton intent="back" type="button" onClick={() => setStep(DEBT_STEPS[index - 1])} disabled={saving || savingCovered}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
          {step === "review" && <UnchangedHint show={unchanged} />}
          {step === "review" ? (
            <ActionButton intent="save" type="submit" disabled={saving || savingCovered || !covered.ready || unchanged}>
              {saving || savingCovered ? t("common.saving") : t("common.save")}
            </ActionButton>
          ) : (
            <ActionButton intent="next" type="submit">
              {t("common.next")} ›
            </ActionButton>
          )}
        </DialogFooter>
      </form>
    </>
  );
  if (embedded) return content;
  return (
    <Modal {...FORM_MODAL} isOpen toggle={saving || savingCovered ? () => undefined : onClose} keyboard={!(saving || savingCovered)} centered scrollable>
      {content}
    </Modal>
  );
}
