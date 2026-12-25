import { useMemo, useState } from "react";
import { FormFeedback, FormGroup, FormText, Input, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import type { Category } from "../../../shared/types/IndexTypes";
import { DateField } from "../../../shared/components/DateField";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { validationMessage } from "../../../shared/utils/validationMessage";
import { categoryLabel } from "../../../shared/utils/categories";
import { parseISODay, parseISOMonth, toISODay, toISOMonth, formatMonthName } from "../../../shared/utils/dates";
import type { MoneyAccount } from "../../accounts/accountsUtils";
import { incomeIcon, incomeOccurrences, incomeYear, kindForCategory, suggestIncomeCategory, type Income } from "../incomesUtils";
import CategoryPicker from "../../categories/CategoryPicker";
import { draftToIncome, validateAll, validateDraft, type DraftErrors, type DraftStep, type IncomeDraft } from "../incomeForm";
import { scheduleText, weekdayName, type IncomeFormats } from "../incomeText";
import { CashIcon } from "../../accounts/CashIcon";
import segmented from "../../../shared/css/Segmented.module.css";
import { WizardSteps } from "../../transactions/components/WizardSteps";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { YesNoChoice } from "../../../shared/components/YesNoChoice";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { EveryPicker } from "../../../shared/components/EveryPicker";
import { DayPicker } from "../../../shared/components/DayPicker";
import wiz from "../../../shared/css/Wizard.module.css";
import { useCachedWorkspaceList } from "../../../shared/hooks/useCachedList";
import { matchNameIn } from "../../../shared/utils/nameMatch";
import { NameCheck } from "../../../shared/components/NameCheck";
import { INCOMES_KEY, cleanIncomes, type Income as StoredIncome } from "../incomesUtils";
import { typedBlur } from "../../../shared/utils/typedBlur";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { MonthPicks } from "../../../shared/components/MonthRunGrid";
import { yearlyPauseMonths } from "../../bills/billsUtils";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { SelectField } from "../../../shared/components/SelectField";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";

// One sheet for a new income and for changing one, a topic a step, in the
// order of the Bills wizard — what it is → how much, and its category → how
// often, which day, from when → where it lands, «ο μισθός μου», a break, an
// end — then the check.
//
// The steps are the Transactions wizard's rail: numbered circles, back and
// forward. The fourth is the check — everything typed, row by row, each row a
// way back to its step — and it is the only place «Αποθήκευση» is: one button
// forward at a time, never Save beside Next. A change can jump along the rail,
// since everything is filled in already.

export interface IncomeFormModalProps {
  draft: IncomeDraft;
  isEdit: boolean;
  /** Open on this step rather than the first. */
  startStep?: DraftStep;
  categories: Category[];
  accounts: MoneyAccount[];
  /** The ids of the income categories picked most lately, first in the picker (`frequentCategoryIds`, R46). */
  frequentCategories?: readonly string[];
  /** The income that has «ο μισθός μου» now, if another one does. */
  salaryName?: string;
  f: IncomeFormats;
  now: Date;
  onSave: (income: Income) => void;
  onClose: () => void;
  /** On an edit: delete, far left in the footer (opens the page's own confirm). */
  onDelete?: () => void;
  deleteLocked?: boolean;
  deleteReason?: string;
}

/** Four steps that ask, then the check. */
const STEPS = ["what", "amount", "when", "where", "review"] as const;
type View = (typeof STEPS)[number];

/** Where a caller's «open on step N» of the old three lands. */
const FROM_DRAFT_STEP: Record<DraftStep, View> = { 1: "what", 2: "when", 3: "where" };

/** What each asking step checks, out of the draft's three checks. */
function stepErrors(draft: IncomeDraft, view: View): DraftErrors {
  if (view === "what") {
    const { name } = validateDraft(draft, 1);
    // The category is what the income is (it was asked twice, as «είδος» and as category).
    const categoryId = draft.categoryId ? undefined : "incomes.form.categoryRequired";
    return { ...(categoryId ? { categoryId } : {}), ...(name ? { name } : {}) };
  }
  if (view === "amount") {
    const { amount, variable } = validateDraft(draft, 1);
    return { ...(amount ? { amount } : {}), ...(variable ? { variable } : {}) };
  }
  if (view === "when") return validateDraft(draft, 2);
  if (view === "where") return validateDraft(draft, 3);
  return {};
}

export default function IncomeFormModal({ draft: initial, isEdit, startStep, categories, accounts, frequentCategories, salaryName, f, now, onSave, onClose, onDelete, deleteLocked, deleteReason }: IncomeFormModalProps) {
  const { t } = useTranslation();
  const { convertToBase, baseCurrency, displayCurrency, format } = useCurrencyConverter();
  // An old income saved before it had a category is shown under the one its kind suggested;
  // its edit starts there too, rather than on an empty question it had already answered.
  const [shownCategory] = useState(() => (isEdit && !initial.categoryId ? (suggestIncomeCategory(initial.kind, categories)?.id ?? "") : ""));
  // A new income's yes / no answers start on «Ναι» (owner, 2026-11-12) — except «Είναι ο μισθός;»
  // while another income is the salary: «Ναι» would take that role from it, so it is asked.
  const [draft, setDraft] = useState<IncomeDraft>(() => {
    const shown = shownCategory ? { ...initial, categoryId: shownCategory } : initial;
    if (isEdit) return shown;
    return { ...shown, variable: shown.variable ?? true, fridayBefore: shown.fridayBefore ?? true, hasPause: shown.hasPause ?? true, isSalary: shown.isSalary ?? (salaryName ? undefined : true) };
  });
  const [view, setView] = useState<View>(startStep ? FROM_DRAFT_STEP[startStep] : "what");
  const [errors, setErrors] = useState<DraftErrors>({});
  const toBase = (n: number) => (baseCurrency === displayCurrency ? n : convertToBase(n));
  const set = <K extends keyof IncomeDraft>(key: K, value: IncomeDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const error = (key: keyof IncomeDraft) => validationMessage(errors[key], t);
  // Another income's name is refused, a similar one only pointed out — from the
  // list on the user document the page already holds: no read (`matchName`).
  const otherNames = cleanIncomes(useCachedWorkspaceList<StoredIncome>(INCOMES_KEY))
    .filter((i) => i.id !== draft.id)
    .map((i) => i.name);
  const nameMatch = matchNameIn(draft.name, otherNames);
  const [nameTouched, setNameTouched] = useState(false);

  // The draft as far as it goes, for the two previews — the next three dates,
  // and what a pause leaves of the year.
  // The name is the user's own and must be typed: nothing is filled in for an
  // empty one. The kind is no longer asked — it is read off the category, and
  // still stored, so whatever reads it keeps working (`kindForCategory`).
  const category = categories.find((c) => c.id === draft.categoryId && c.type === "income");
  // Left on the category it was shown under, an old income is saved as it was — no
  // category written in, its own kind kept; a category picked by hand is stored with its kind.
  const keptAsWas = !!shownCategory && draft.categoryId === shownCategory;
  const named: IncomeDraft = keptAsWas ? { ...draft, categoryId: initial.categoryId, kind: initial.kind } : { ...draft, kind: kindForCategory(category) };
  // What the checks read: the category on screen, whichever is saved.
  const checked: IncomeDraft = { ...named, categoryId: draft.categoryId };

  const preview = useMemo(() => {
    const step2Ok = Object.keys(validateDraft(draft, 2)).length === 0;
    if (!step2Ok) return undefined;
    // The yes / no answers not given yet read as «no» here: the preview is only the dates.
    const filled = { ...draft, name: draft.name.trim() || "—", amount: Number(draft.amount) > 0 ? draft.amount : "1", variable: !!draft.variable, isSalary: !!draft.isSalary, hasPause: !!draft.hasPause };
    return draftToIncome({ ...filled, hasPause: filled.hasPause && Object.keys(validateDraft(filled, 3)).length === 0, hasEnd: false }, toBase);
    // `toBase` changes only with the currency, which does not change while the sheet is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const nextDates = useMemo(() => (preview ? incomeOccurrences(preview, now, new Date(now.getFullYear() + 3, 0, 1)).slice(0, 3) : []), [preview, now]);
  const pauseYear = useMemo(() => (preview && draft.hasPause && Number(draft.amount) > 0 ? incomeYear([preview], [], now) : undefined), [preview, draft.hasPause, draft.amount, now]);

  const index = STEPS.indexOf(view);
  const goTo = (target: View) => {
    // Forward only over steps that are complete: jumping from the first to the
    // check stops at the first step with something missing, and says what.
    const to = STEPS.indexOf(target);
    if (to > 0 && nameMatch?.kind === "same") {
      setNameTouched(true);
      setView("what");
      return;
    }
    for (const step of STEPS.slice(0, to)) {
      const found = stepErrors(checked, step);
      if (Object.keys(found).length > 0) {
        setErrors(found);
        setView(step);
        return;
      }
    }
    setErrors({});
    setView(target);
  };

  // «No change, no Save»: the income as it would be saved, against the one the
  // sheet opened with — so an answer a «no» hides, or a name with a stray
  // space, is no change (`useFormChanged`).
  const { unchanged } = useFormChanged(isEdit ? draftToIncome(initial, toBase) : undefined, draftToIncome(named, toBase));

  const save = () => {
    if (unchanged) return;
    const found = { ...validateAll(checked), ...stepErrors(checked, "what") };
    setErrors(found);
    if (Object.keys(found).length > 0) {
      // Back to the first step with something wrong on it.
      const first = STEPS.find((s) => Object.keys(stepErrors(checked, s)).length > 0);
      if (first) setView(first);
      return;
    }
    const income = draftToIncome(named, toBase);
    if (income) onSave(income);
  };

  const months = useMemo(() => Array.from({ length: 12 }, (_, m) => formatMonthName(new Date(2020, m, 1), f.lang)), [f.lang]);
  const stepTitle = t({ what: "incomes.form.step1", amount: "incomes.form.stepAmount", when: "incomes.form.step2", where: "incomes.form.step3", review: "incomes.form.step4" }[view]);


  // Every answer of the three steps, said back in words — each row a way back
  // to the step that asked it.
  const savedAs = view === "review" ? draftToIncome(named, toBase) : undefined;
  const categoryName = (() => {
    return category ? `${category.icon ? `${category.icon} ` : ""}${categoryLabel(category.name, t)}` : "—";
  })();
  // A yearly pause's months: as picked, or — until the grid is touched — the run stored before it.
  const pausePicks = draft.pauseMonths ?? yearlyPauseMonths({ from: draft.pauseFrom, to: draft.pauseTo });
  const monthLabel = (value: string) => {
    const month = parseISOMonth(value);
    return month ? f.monthYearShort.format(month) : value;
  };
  const startLabel = (() => {
    const date = draft.frequency === "weekly" ? parseISODay(draft.start) : parseISOMonth(draft.start);
    return date ? (draft.frequency === "weekly" ? f.dayMonth.format(date) : f.monthYearShort.format(date)) : "—";
  })();
  const reviewRows: { step: View; label: string; value: string }[] = [
    { step: "what", label: t("common.category"), value: categoryName },
    { step: "what", label: t("common.name"), value: named.name.trim() },
    // The account before the amount, as the step asks them.
    { step: "amount", label: t("incomes.card.where"), value: accounts.find((a) => a.id === draft.accountId)?.name ?? t("incomes.card.noAccount") },
    { step: "amount", label: t("common.amount"), value: `${draft.variable ? "≈ " : ""}${format(toBase(Number(draft.amount) || 0))} · ${draft.variable ? t("incomes.form.reviewVariable") : t("incomes.form.reviewFixed")}` },
    { step: "when", label: t("incomes.card.howOften"), value: savedAs ? scheduleText(savedAs, t, f) : "—" },
    { step: "when", label: t("incomes.form.reviewFrom"), value: startLabel },
    ...(nextDates.length > 0 ? [{ step: "when" as View, label: t("incomes.form.reviewNext"), value: nextDates.map((o) => f.dayMonth.format(o.date)).join(" · ") }] : []),
    {
      step: "where",
      label: t("incomes.card.pause"),
      value: !draft.hasPause
        ? t("incomes.form.reviewNoPause")
        : draft.pauseYearly
          ? `${pausePicks.map((month) => f.monthShort.format(new Date(2026, month, 1))).join(", ") || "—"} · ${t("incomes.form.reviewYearly")}`
          : `${monthLabel(draft.pauseFrom)} – ${draft.pauseTo ? monthLabel(draft.pauseTo) : t("incomes.form.pauseForever")}`,
    },
    { step: "where", label: t("incomes.form.reviewEnds"), value: draft.hasEnd && draft.end ? monthLabel(draft.end) : t("incomes.form.reviewNoEnd") },
    { step: "where", label: t("incomes.form.reviewSalary"), value: draft.isSalary ? t("incomes.form.reviewSalaryYes") : t("incomes.form.reviewSalaryNo") },
  ];

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      {/* An income is money coming in: the green tone on the HEADER (rule 15a). */}
      <ModalHeader className={moneyToneHead("income")} toggle={onClose}>
        {isEdit ? `${incomeIcon(initial, categories)} ${initial.name}` : t("incomes.form.newTitle")}
      </ModalHeader>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (view === "review") save();
          else goTo(STEPS[index + 1]);
        }}
      >
        <ModalBody>
          {/* Across the whole sheet, as on the Transactions form: in the
              header it shrank to the title's width. */}
          <WizardSteps
            steps={STEPS}
            current={view}
            onGo={goTo}
            label={(step) => t({ what: "incomes.form.stepShort1", amount: "incomes.form.stepShortAmount", when: "incomes.form.stepShort2", where: "incomes.form.stepShort3", review: "incomes.form.stepShort4" }[step])}
            open={isEdit}
            large
          />
          <div className="fw-semibold mb-3" style={{ fontSize: "var(--fs-lead)" }}>
            {stepTitle}
          </div>
          {view === "review" && (
            <div className={wiz.wizCard}>
              {reviewRows.map((row) => (
                <button key={row.label} type="button" className={wiz.wizRow} onClick={() => goTo(row.step)}>
                  <span className={wiz.wizLabel}>{row.label}</span>
                  <span className={wiz.wizValue}>{row.value}</span>
                </button>
              ))}
            </div>
          )}

          {view === "what" && (
            <>
              <FormGroup>
                <Label className="small fw-medium d-block">
                  {t("common.category")}
                  <RequiredMark />
                </Label>
                <CategoryPicker categories={categories} type="income" value={draft.categoryId} frequent={frequentCategories} manage="link" invalid={!!errors.categoryId} onChange={(id) => set("categoryId", id)} />
                {errors.categoryId && <div className="invalid-feedback d-block">{t(errors.categoryId)}</div>}
              </FormGroup>

              <FormGroup>
                <Label for="income-name" className="small fw-medium">
                  {t("common.name")}
                  <RequiredMark />
                </Label>
                <Input id="income-name" aria-required value={draft.name} placeholder={t("incomes.form.namePlaceholderExample")} onChange={(e) => set("name", e.target.value)} onBlur={typedBlur(() => setNameTouched(true))} invalid={!!errors.name || (nameTouched && nameMatch?.kind === "same")} />
                <FormFeedback>{error("name")}</FormFeedback>
                <NameCheck match={nameMatch?.kind === "same" && !nameTouched ? null : nameMatch} />
              </FormGroup>
            </>
          )}

          {view === "amount" && (
            <>
              {/* WHERE before HOW MUCH (owner, 2026-11-12): the account it lands in, then the amount. */}
              {accounts.length > 0 && (
                <FormGroup>
                  <Label className="small fw-medium d-block">{t("incomes.form.where")}</Label>
                  <div className={segmented.group} role="radiogroup" aria-label={t("incomes.form.where")}>
                    {[...accounts, { id: "", name: t("incomes.form.noAccount"), kind: undefined }].map((option) => (
                      <button
                        key={option.id || "none"}
                        type="button"
                        role="radio"
                        aria-checked={draft.accountId === option.id}
                        className={`${segmented.item} d-inline-flex align-items-center gap-1 ${draft.accountId === option.id ? segmented.active : ""}`}
                        onClick={() => set("accountId", option.id)}
                      >
                        {option.kind === "cash" && <CashIcon />}
                        {option.name}
                      </button>
                    ))}
                  </div>
                </FormGroup>
              )}
              <div className="row g-2 mb-3">
                <div className="col-12 col-sm-6">
                  <Label for="income-amount" className="small fw-medium">
                    {draft.variable ? t("incomes.form.estimatedAmount") : t("common.amount")}
                    <RequiredMark />
                  </Label>
                  <MoneyInput id="income-amount" required value={draft.amount} onChange={(v) => set("amount", v)} invalid={!!errors.amount}>
                    <FormFeedback>{error("amount")}</FormFeedback>
                  </MoneyInput>
                </div>
              </div>
              {/* «Ναι» needs nothing more: the amount above becomes the estimate. */}
              <YesNoChoice className="mb-0" required question={t("incomes.form.qVariable")} questionHint={t("incomes.form.variableHint")} value={draft.variable} onChange={(yes) => set("variable", yes)} />
              {errors.variable && <div className="invalid-feedback d-block">{error("variable")}</div>}

            </>
          )}

          {view === "when" && (
            <>
              <FormGroup>
                <EveryPicker
                  id="income-every"
                  required
                  label={t("incomes.form.every")}
                  unitAria={t("incomes.form.everyUnit")}
                  unit={draft.frequency}
                  count={Math.max(1, Number(draft.every) || 1)}
                  unitText={(u, n) => t(u === "weekly" ? "incomes.form.unitWeeks" : u === "yearly" ? "incomes.form.unitYears" : "incomes.form.unitMonths", { count: n })}
                  onChange={(freq, n) =>
                    setDraft((d) => ({
                      ...d,
                      frequency: freq,
                      every: String(n),
                      // A weekday and a day of the month are different numbers; a change of
                      // cadence clears it rather than reading the 5th as Friday.
                      day: freq === d.frequency || (freq !== "weekly" && d.frequency !== "weekly") ? d.day : "",
                      start: freq === "weekly" ? (parseISODay(d.start) ? d.start : toISODay(now)) : d.start.slice(0, 7),
                    }))
                  }
                  invalid={!!errors.every}
                />
                {errors.every && <div className="invalid-feedback d-block">{error("every")}</div>}
              </FormGroup>

              {draft.frequency === "weekly" ? (
                <FormGroup>
                  <Label for="income-weekday" className="small fw-medium">
                    {t("incomes.form.weekday")}
                    <RequiredMark />
                  </Label>
                  <SelectField
                    id="income-weekday"
                    searchable={false}
                    label={t("incomes.form.weekday")}
                    required
                    options={[{ value: "", label: "—" }, ...[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: weekdayName(f, d) }))]}
                    value={draft.day}
                    onChange={(day) => set("day", day)}
                    invalid={!!errors.day}
                  />
                  <FormFeedback>{error("day")}</FormFeedback>
                </FormGroup>
              ) : (
                <div className="d-flex gap-2">
                  {draft.frequency === "yearly" && (
                    <FormGroup style={{ flex: 1.4 }}>
                      <Label for="income-month" className="small fw-medium">
                        {t("incomes.form.month")}
                        <RequiredMark />
                      </Label>
                      <SelectField id="income-month" label={t("incomes.form.month")} required options={months.map((m, i) => ({ value: String(i), label: m }))} value={draft.month} onChange={(month) => set("month", month)} invalid={!!errors.month} />
                    </FormGroup>
                  )}
                  <FormGroup style={{ flex: 1 }}>
                    <Label id="income-day-label" className="small fw-medium">
                      {t("incomes.form.dayOfMonth")}
                      <RequiredMark />
                    </Label>
                    <DayPicker id="income-day" aria-labelledby="income-day-label income-day" value={draft.day} onChange={(v) => set("day", v)} invalid={!!errors.day} />
                    {errors.day && <div className="invalid-feedback d-block">{error("day")}</div>}
                  </FormGroup>
                </div>
              )}
              {draft.frequency !== "weekly" && (
                <FormText className="d-block mt-n2 mb-3" style={{ fontSize: "var(--fs-small)" }}>
                  {t("incomes.form.dayHint")}
                </FormText>
              )}
              {draft.frequency !== "weekly" && (
                <YesNoChoice
                  question={t("incomes.form.qWeekend")}
                  value={draft.fridayBefore}
                  onChange={(yes) => set("fridayBefore", yes)}
                  yesLabel={t("incomes.form.weekendFriday")}
                  noLabel={t("incomes.form.weekendSame")}
                />
              )}

              <FormGroup className="mb-2">
                <Label for="income-start" className="small fw-medium">
                  {t("incomes.form.start")}
                  <RequiredMark />
                </Label>
                <DateField id="income-start" month={draft.frequency !== "weekly"} value={draft.start} onChange={(v) => set("start", v)} invalid={!!errors.start} />
                {errors.start && <div className="invalid-feedback d-block">{error("start")}</div>}
              </FormGroup>

              {nextDates.length > 0 && (
                <div className="text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
                  {t("incomes.form.nextDates", { dates: nextDates.map((o) => f.weekdayDate.format(o.date)).join(" · ") })}
                </div>
              )}
            </>
          )}

          {view === "where" && (
            <>
              {/* «Ναι» shows the months of the break, in this step. */}
              <YesNoChoice required question={t("incomes.form.qPause")} value={draft.hasPause} onChange={(yes) => set("hasPause", yes)}>
                <div className="ps-2">
                  <div className="d-flex gap-2">
                    <FormGroup className="mb-2" style={{ flex: 1 }}>
                      <Label for="income-pause-from" className="small">
                        {t("incomes.form.pauseFrom")}
                        <RequiredMark />
                      </Label>
                      <DateField id="income-pause-from" month value={draft.pauseFrom} onChange={(v) => set("pauseFrom", v)} invalid={!!errors.pauseFrom} />
                    </FormGroup>
                    {/* Every year, the months are picked on the grid below instead of an end. */}
                    {!draft.pauseYearly && (
                      <FormGroup className="mb-2" style={{ flex: 1 }}>
                        <Label for="income-pause-to" className="small">
                          {t("incomes.form.pauseTo")}
                        </Label>
                        {/* Never a month before the pause starts (2026-12-09). */}
                        <DateField id="income-pause-to" month clearable minDate={parseISOMonth(draft.pauseFrom) ?? undefined} value={draft.pauseTo} onChange={(v) => set("pauseTo", v)} invalid={!!errors.pauseTo} placeholder={t("incomes.form.pauseForever")} />
                      </FormGroup>
                    )}
                  </div>
                  {errors.pauseTo && <div className="invalid-feedback d-block mt-n1 mb-2">{error("pauseTo")}</div>}
                  <FormGroup check className="mb-1">
                    <Input id="income-pause-yearly" type="checkbox" checked={draft.pauseYearly} onChange={(e) => set("pauseYearly", e.target.checked)} />
                    <Label for="income-pause-yearly" check className="small">
                      {t("incomes.form.pauseYearly")}
                    </Label>
                  </FormGroup>
                  {draft.pauseYearly && (
                    <FormGroup className="mt-2 mb-2">
                      <Label className="small">
                        {t("incomes.form.pauseWhichMonths")}
                        <RequiredMark />
                      </Label>
                      <MonthPicks months={pausePicks} onChange={(months) => set("pauseMonths", months)} label={t("incomes.form.pauseWhichMonths")} />
                      {errors.pauseMonths && <div className="invalid-feedback d-block">{error("pauseMonths")}</div>}
                    </FormGroup>
                  )}
                  {pauseYear && pauseYear.rows[0] && (
                    <div className="text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
                      {t("incomes.form.pausePreview", { total: format(pauseYear.total), count: pauseYear.rows[0].count, each: format(pauseYear.rows[0].each) })}
                    </div>
                  )}
                </div>
              </YesNoChoice>
              {errors.hasPause && <div className="invalid-feedback d-block mb-3">{error("hasPause")}</div>}

              {/* «Ναι» left, «Όχι» right, as every yes/no in the app (R03) — it was the
                  one hand-made pair that put «Όχι» first. */}
              <YesNoChoice
                question={t("incomes.form.ends")}
                value={draft.hasEnd}
                onChange={(yes) => set("hasEnd", yes)}
                yesLabel={t("incomes.form.endsOn")}
                noLabel={t("incomes.form.endsNever")}
              >
                {/* Never before it starts (2026-12-09). */}
                <DateField month minDate={(draft.frequency === "weekly" ? parseISODay(draft.start) : parseISOMonth(draft.start)) ?? undefined} value={draft.end} onChange={(v) => set("end", v)} invalid={!!errors.end} placeholder={toISOMonth(now)} />
                {errors.end && <div className="invalid-feedback d-block">{error("end")}</div>}
              </YesNoChoice>

              <YesNoChoice
                className="mb-0"
                required
                question={t("incomes.form.qSalary")}
                questionHint={draft.isSalary && salaryName ? t("incomes.form.isSalaryMoves", { name: salaryName }) : t("incomes.form.isSalaryHint")}
                value={draft.isSalary}
                onChange={(yes) => set("isSalary", yes)}
              />
              {errors.isSalary && <div className="invalid-feedback d-block">{error("isSalary")}</div>}
            </>
          )}
        </ModalBody>

        {/* Delete far left, a rule, then Back / Cancel; Next / Save on the right (rule 15b, `DialogFooter`). */}
        <DialogFooter
          remove={isEdit && onDelete ? <DeleteButton opensConfirm iconOnly onClick={onDelete} disabled={deleteLocked} title={deleteReason} /> : undefined}
          back={
            view === "what" ? (
              <ActionButton intent="cancel" type="button" onClick={onClose}>
                {t("common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton intent="back" type="button" onClick={() => setView(STEPS[index - 1])}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
          {view === "review" ? (
            <div className="d-flex align-items-center gap-2">
              <UnchangedHint show={unchanged} />
              <ActionButton intent="save" type="submit" disabled={unchanged}>
                {t("common.save")}
              </ActionButton>
            </div>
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
