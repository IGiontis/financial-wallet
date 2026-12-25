import { useMemo, useState } from "react";
import { FormFeedback, FormGroup, Input, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";

import { DateField } from "../../../shared/components/DateField";
import { MonthPicks, MonthRunGrid } from "../../../shared/components/MonthRunGrid";
import { ActionList } from "../../../shared/components/ActionList";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { WizardSteps } from "../../transactions/components/WizardSteps";
import { MAX_REPEAT_MONTHS, monthStart, oneOffDate, repeatLabel } from "../plannerUtils";
import { CADENCES, cadenceOf, cadenceProblem, draftFor, EVERY_N_CHOICES, monthsOfYear, nextTimes, seasonMonths, type Cadence } from "../cadence";
import { categoryLabel } from "../../../shared/utils/categories";
import type { Category } from "../../../shared/types/IndexTypes";
import CategoryMultiPicker from "../../categories/CategoryMultiPicker";
import styles from "../css/PlannerPage.module.css";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { FormCheck, type CheckRow } from "../../../shared/components/FormCheck";
import { changedAnswers, type Answer } from "../../../shared/utils/changedAnswers";
import { YesNoChoice } from "../../../shared/components/YesNoChoice";
import { EveryPicker } from "../../../shared/components/EveryPicker";
import { SelectField } from "../../../shared/components/SelectField";
import { useStepTried } from "../../../shared/hooks/useStepTried";
import { cleanLine } from "../../../shared/utils/cleanText";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";
import { asNumber, asSet } from "../../../shared/utils/sameValues";
import { formatRecordDay, monthKey, dateFormat } from "../../../shared/utils/dates";

export interface EntryDraft {
  id?: string;
  label: string;
  /** As typed, so an empty box stays empty instead of reading back as "0". */
  amount: string;
  /** "YYYY-MM-DD". Present only for dated extra pay. */
  date?: string;
  /** Months between repeats of dated extra pay. Absent means it happens once. */
  every?: number;
  /** The last day a dated repeat may land ("YYYY-MM-DD"), or the last month a yearly season runs ("YYYY-MM"). */
  until?: string;
  /** "YYYY-MM". A rate that only runs for part of the year. */
  from?: string;
  to?: string;
  /** The season comes back every year. */
  yearly?: boolean;
  /** A yearly season's months picked one by one, 0–11 — see `BudgetLine.months`. */
  months?: number[];
  /** A monthly line's categories, which make it a limit — see `BudgetLine.categoryIds`. */
  categoryIds?: string[];
}

export type EntryMode = "line" | "oneoff";

interface EntryEditorProps {
  /**
   * A rate per month (money out), or a single dated amount (extra pay, money
   * in). Absent for a new figure from the page's «+»: the first step then asks
   * «Μπαίνουν ή βγαίνουν;» (item 97c).
   */
  mode?: EntryMode;
  draft: EntryDraft;
  formatCurrency: (n: number) => string;
  /** For a monthly line: the categories it can pay for. */
  categories?: Category[];
  /** Categories another line already has, with that line's name — one category, one line. */
  takenBy?: Map<string, { id: string; label: string }>;
  /** Only for a record this form is the only window of: absent while creating, and for a limit, which `LineSpendSheet` shows and deletes. */
  onDelete?: () => void;
  /** With the kind it was written as — the one asked on the first step, when it was. */
  onSave: (draft: EntryDraft, mode: EntryMode) => void;
  onClose: () => void;
  /** Today, for the next dates the preview lists; the real one when absent. */
  now?: Date;
}

/**
 * «kind» is asked first only for a new figure whose kind is not known yet;
 * «cats» — a monthly line's categories, which make it a limit — is a step of
 * its own (owner, 2026-12-08: «οι κατηγορίες πρέπει να έχουν δικό τους chip»),
 * so «Τι» holds only the name and the amount.
 */
type Step = "kind" | "1" | "2" | "cats" | "3";

/** "2026-12" as "Dec 2026", or undefined for anything else. */
function monthText(key: string | undefined, lang: string): string | undefined {
  const start = monthStart(key);
  return start ? dateFormat("monthYearShort", lang).format(start) : undefined;
}


/**
 * One dialog for writing every figure the user owns, in three steps: how often
 * it comes round, what it is and how much, and the check.
 *
 * How often comes first, as one choice in plain words — «Μία φορά», «Κάθε
 * μήνα», «Κάθε χρόνο», «Κάθε Ν μήνες», «Μόνο κάποιους μήνες» — followed by only
 * the fields that answer needs. It used to ask "all year or some months", then
 * "once or repeating", and the amount before any of it as «Ποσό ανά μήνα»,
 * which presumed monthly while the user may have meant once a year. The amount
 * now comes after, under a name that says what it is for that cadence, and the
 * whole figure is said back as a sentence with its next dates. The last step
 * is the only place Save is.
 *
 * What is stored has not changed — see `cadence.ts` — so an existing figure
 * opens on the cadence it is. Opening one lets the rail jump, since everything
 * is filled in.
 */
export function EntryEditor({ mode: givenMode, draft, formatCurrency, categories = [], takenBy, onDelete, onSave, onClose, now }: EntryEditorProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { baseCurrency } = useCurrencyConverter();
  const [value, setValue] = useState<EntryDraft>(draft);
  // Money in or money out: given by the caller, or asked on the first step.
  const askKind = !givenMode;
  const [chosenMode, setChosenMode] = useState<EntryMode | null>(givenMode ?? null);
  const mode: EntryMode = chosenMode ?? "line";
  const expenseCategories = categories.filter((c) => c.type === "expense").sort((a, b) => categoryLabel(a.name, t).localeCompare(categoryLabel(b.name, t)));
  // Categories only for money going out, and only when there are some to pick.
  const asksCategories = mode === "line" && expenseCategories.length > 0;
  const steps: readonly Step[] = [...(askKind ? (["kind"] as const) : []), "1", "2", ...(asksCategories ? (["cats"] as const) : []), "3"];
  const [step, setStep] = useState<Step>(steps[0]);
  /**
   * Whether the kind is answered RIGHT NOW. Back on the kind step the question
   * is being asked again, so it is unanswered again (owner, 2026-11-24): the
   * header loses its colour, the title goes back to «Νέο ποσό» and neither tile
   * is marked, until one is tapped. `chosenMode` itself is kept, so tapping the
   * same tile again does not throw away the cadence or the dates already given.
   */
  const [kindSaid, setKindSaid] = useState(!!givenMode);
  const { tried: triedOn, mark: markTried } = useStepTried<Step>();
  const tried = triedOn(step);
  const [cadence, setCadence] = useState<Cadence>(() => (draft.id ? cadenceOf(mode, draft) : mode === "line" ? "monthly" : "once"));
  /** The first step's answer: what is typed so far stays, the cadence starts over for that kind. */
  const chooseMode = (next: EntryMode) => {
    // Said again, even when it is the same answer as before.
    setKindSaid(true);
    if (next === chosenMode) return;
    setChosenMode(next);
    setCadence(next === "line" ? "monthly" : "once");
    setValue((v) => (next === "oneoff" ? { label: v.label, amount: v.amount, date: "" } : { label: v.label, amount: v.amount }));
  };
  const linked = new Set(value.categoryIds ?? []);
  const toggleCategory = (id: string) => {
    const next = new Set(linked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setValue({ ...value, categoryIds: [...next] });
  };
  const linkedNames = expenseCategories.filter((c) => linked.has(c.id)).map((c) => categoryLabel(c.name, t));

  const edit = !!draft.id;
  const dated = mode === "oneoff";
  const amount = parseFloat(value.amount);
  const amountOk = Number.isFinite(amount) && amount > 0;
  // A line or a one-off is known by its name: it must be typed — nothing is filled in for an empty one.
  const labelOk = cleanLine(value.label) !== "";
  // What would be stored, worked out once: the check, the sentence and Save all read it.
  const stored = useMemo(() => draftFor(mode, cadence, value), [mode, cadence, value]);
  const problem = cadenceProblem(mode, cadence, value);
  // «Every year?» on «some months» starts on «Ναι» when «Only some months» is
  // picked (owner, 2026-11-12; set on the draft, so it is what is saved) — a stored
  // season being edited shows what it is (absent = «Όχι»).
  const seasonYearly = value.yearly ?? (edit && givenMode && cadenceOf(givenMode, draft) === "season" ? false : undefined);
  const yearlyMissing = !dated && cadence === "season" && seasonYearly === undefined;
  const whenOk = !problem && !yearlyMissing;
  const valid = amountOk && labelOk && whenOk;
  const today = useMemo(() => now ?? new Date(), [now]);

  const index = steps.indexOf(step);
  /** Landing on the kind step asks the question again — see `kindSaid`. */
  const showStep = (next: Step) => {
    if (next === "kind") setKindSaid(false);
    setStep(next);
  };
  const goTo = (target: Step) => {
    const to = steps.indexOf(target);
    // Forward only as far as what is filled in allows; back is always free.
    // The kind counts as given only while it is marked (`kindSaid`): after a
    // step back it must be tapped again, even if it is the same answer.
    if (askKind && to > 0 && !kindSaid) {
      markTried("kind");
      showStep("kind");
      return;
    }
    if (to > steps.indexOf("1") && !whenOk) {
      markTried("1");
      setStep("1");
      return;
    }
    if (to > steps.indexOf("2") && (!amountOk || !labelOk)) {
      markTried("2");
      setStep("2");
      return;
    }
    showStep(target);
  };

  // «No change, no Save»: what would be stored, against the figure as it was
  // opened — the amount as a number, the categories as a set, an unanswered
  // «every year?» the same as «Όχι» (`useFormChanged`).
  const [opened] = useState(() => (edit && givenMode ? draftFor(givenMode, cadenceOf(givenMode, draft), draft) : undefined));
  const comparable = (d: EntryDraft) => ({ ...d, label: cleanLine(d.label), amount: asNumber(d.amount), categoryIds: asSet(d.categoryIds), yearly: !!d.yearly });
  const { unchanged } = useFormChanged(opened, stored, comparable);

  const save = () => {
    // Anything missing sends the reader to the step that asks for it, saying what (R45).
    if (!valid || !chosenMode) return goTo("3");
    if (unchanged) return;
    const clean: EntryDraft = { ...stored, label: cleanLine(value.label) };
    // No categories is no limit: nothing stored rather than an empty list.
    if (!clean.categoryIds?.length) delete clean.categoryIds;
    onSave(clean, chosenMode);
  };

  const shortMonth = useMemo(() => dateFormat("monthShort", lang), [lang]);
  const monthName = (month: number) => shortMonth.format(new Date(2000, month, 1));

  // ── What comes back every year is asked in months, without a year (owner's «Α», 2026-12-09). Its months are
  // picked one by one (R76) into `months`, `from` the year it starts in; the last year's end is `until`. A season
  // stored as a run (`from`–`to`) shows its months picked and is kept as it is until they are changed.
  const pad = (month: number) => String(month + 1).padStart(2, "0");
  const keyOk = (ym?: string) => !!ym && /^\d{4}-\d{2}$/.test(ym);
  const monthOfKey = (ym?: string) => (keyOk(ym) ? Number(ym!.slice(5, 7)) - 1 : undefined);
  const yearOfKey = (ym?: string) => (keyOk(ym) ? Number(ym!.slice(0, 4)) : undefined);
  const runFrom = monthOfKey(value.from);
  const runTo = monthOfKey(value.to) ?? runFrom;
  const baseYear = yearOfKey(value.from) ?? today.getFullYear();
  const wraps = cadence === "season" && runFrom !== undefined && runTo !== undefined && runTo < runFrom;
  // Where the last run ends, for a line that stops after `year`.
  const lastRunEnd = (year: number, from = runFrom, to = runTo) =>
    cadence === "yearly"
      ? `${year}-${pad(from ?? 0)}`
      : value.months?.length
        ? `${year}-${pad(value.months[value.months.length - 1])}`
        : `${to !== undefined && from !== undefined && to < from ? year + 1 : year}-${pad(to ?? from ?? 0)}`;
  const stopYear = !dated && keyOk(value.until) ? yearOfKey(value.until)! - (wraps ? 1 : 0) : undefined;
  const stopYears = Array.from({ length: MAX_REPEAT_MONTHS / 12 + 1 }, (_, i) => baseYear + i);
  const runMonths = runFrom === undefined ? [] : Array.from({ length: (((runTo ?? runFrom) - runFrom + 12) % 12) + 1 }, (_, i) => (runFrom + i) % 12).sort((a, b) => a - b);
  const picks = value.months ?? runMonths;
  const setPicks = (months: number[]) =>
    set({ months, to: undefined, ...(months.length ? { from: `${baseYear}-${pad(months[0])}` } : {}), ...(stopYear !== undefined && months.length ? { until: `${stopYear}-${pad(months[months.length - 1])}` } : {}) });
  const setYearlyMonth = (month: number) => set({ from: `${baseYear}-${pad(month)}`, ...(stopYear !== undefined ? { until: `${stopYear}-${pad(month)}` } : {}) });
  const runSpan = runFrom === undefined ? "" : runFrom === runTo || runTo === undefined ? monthName(runFrom) : `${monthName(runFrom)} – ${monthName(runTo)}`;
  const money = formatCurrency(amountOk ? amount : 0);
  const times = (n: number) => formatCurrency(amountOk ? amount * n : 0);

  // The "when", as the check's row says it.
  const whenText = (() => {
    const v = stored;
    if (dated) {
      const first = oneOffDate(v.date ?? "");
      const day = first ? formatRecordDay(first, lang) : "—";
      if (!v.every) return day;
      const label = repeatLabel(v.every);
      const stop = oneOffDate(v.until ?? "");
      return `${t(label.key, { count: label.count })} · ${t("planner.repeatFirstDate")} ${day}${stop ? ` · ${t("planner.seasonToOnly", { month: formatRecordDay(stop, lang) })}` : ""}`;
    }
    if (cadence === "monthly") return t("planner.cadence_monthly");
    const from = monthText(v.from, lang);
    if (cadence === "once") return from ?? "—";
    // Every year: months without a year, and the year it stops after, if it does.
    const until = stopYear !== undefined ? ` · ${t("planner.stopAfterYear", { year: stopYear })}` : "";
    const start = monthStart(v.from);
    if (cadence === "yearly") return `${start ? monthName(start.getMonth()) : "—"} · ${t("planner.seasonYearlyTag")}${until}`;
    if (v.yearly) return `${(v.months?.length ? v.months.map(monthName).join(", ") : runSpan) || "—"} · ${t("planner.seasonYearlyTag")}${until}`;
    const to = monthText(v.to, lang);
    return from && to ? `${from} — ${to}` : from ? t("planner.seasonFromOnly", { month: from }) : to ? t("planner.seasonToOnly", { month: to }) : "—";
  })();

  // The whole figure in one sentence: «3 φορές τον χρόνο: Μαρ, Ιούλ, Νοέ — 120 € η καθεμία».
  const preview = (() => {
    if (!whenOk) return undefined;
    const v = stored;
    if (dated) {
      const first = oneOffDate(v.date ?? "");
      if (!first) return undefined;
      if (cadence === "once") return t("planner.preview_onceDate", { date: formatRecordDay(first, lang), amount: money });
      if (cadence === "monthly") return t("planner.preview_monthlyDay", { day: first.getDate(), amount: money, year: times(12) });
      const months = monthsOfYear(v);
      if (months) return t("planner.preview_timesYear", { count: months.length, months: months.map(monthName).join(", "), amount: money });
      const label = repeatLabel(v.every ?? 1);
      return t("planner.preview_everyN", { cadence: t(label.key, { count: label.count }), amount: money });
    }
    if (cadence === "monthly") return t("planner.preview_monthly", { amount: money, year: times(12) });
    const start = monthStart(v.from);
    if (cadence === "once") return t("planner.preview_onceMonth", { month: monthText(v.from, lang), amount: money });
    if (cadence === "yearly" && start) return t("planner.preview_yearlyMonth", { month: monthName(start.getMonth()), amount: money });
    const from = monthText(v.from, lang);
    const to = monthText(v.to, lang);
    if (v.yearly && start) {
      const count = v.months?.length || seasonMonths(v.from, v.to || v.from) || 1;
      const span = v.months?.length ? v.months.map(monthName).join(", ") : count > 1 ? `${monthName(start.getMonth())} — ${monthName((start.getMonth() + count - 1) % 12)}` : monthName(start.getMonth());
      return t("planner.preview_seasonYearly", { count, span, amount: money, year: times(count) });
    }
    if (from && to) {
      const count = seasonMonths(v.from, v.to);
      return t("planner.preview_seasonOnce", { count, span: `${from} — ${to}`, amount: money, total: times(count) });
    }
    return from ? t("planner.preview_seasonFrom", { month: from, amount: money }) : t("planner.preview_seasonTo", { month: to, amount: money });
  })();

  const next = whenOk ? nextTimes(mode, stored, today) : [];
  const nextText = next.length > 0 ? t("planner.preview_next", { dates: next.map((d) => (dated ? formatRecordDay(d, lang) : monthText(monthKey(d), lang))).join(", ") }) : undefined;

  const amountLabel = t(cadence === "once" ? "planner.lineAmount" : cadence === "yearly" ? "planner.amount_yearly" : dated ? "planner.amount_each" : "planner.amount_monthly");

  const perMonth = !dated && (cadence === "monthly" || cadence === "season");

  const rows: CheckRow<Step>[] = [
    { step: "1", title: whenText, sub: t("planner.wizard_when") },
    // Without categories it is not a limit: said, never left out.
    ...(asksCategories ? [{ step: "cats" as const, title: linkedNames.length > 0 ? linkedNames.join(", ") : t("planner.lineCategoriesNone"), sub: t("planner.lineCategoriesShort") }] : []),
  ];
  // As it was opened, in the same words: nothing has been touched on the first render.
  const [whenOpened] = useState(whenText);
  const answered = (d: EntryDraft, when: string) => ({ ...comparable(d), when });
  const answers: Answer<ReturnType<typeof answered>>[] = [
    { label: t("planner.wizard_when"), of: ({ date, every, until, from, to, yearly, months }) => ({ date, every, until, from, to, yearly, months }), say: (v) => v.when },
    { label: t("planner.lineName"), of: (v) => v.label, say: (v) => v.label },
    { label: amountLabel, of: (v) => v.amount, say: (v) => formatCurrency(v.amount ?? 0) },
    {
      label: t("planner.lineCategoriesShort"),
      of: (v) => v.categoryIds,
      say: (v) =>
        expenseCategories
          .filter((c) => v.categoryIds.includes(asSet([c.id])[0]))
          .map((c) => categoryLabel(c.name, t))
          .join(", ") || t("planner.lineCategoriesNone"),
    },
  ];

  const sentence = preview ? (
    <div className={styles.cadencePreview}>
      <div className="fw-medium">{preview}</div>
      {nextText && <div className="small text-body-secondary">{nextText}</div>}
    </div>
  ) : null;

  const set = (patch: Partial<EntryDraft>) => setValue({ ...value, ...patch });
  // Two ends that contradict each other are said at once; a missing answer only once Next is pressed.
  const showProblem = !!problem && (tried || problem === "planner.seasonBackwards" || problem === "planner.repeatBackwards");
  const repeatsWithEnd = dated ? cadence !== "once" : cadence === "yearly" || (cadence === "season" && !!value.yearly);

  // «Κάθε Ν»: the gap in months, as stored.
  const everyMonths = stored.every ?? EVERY_N_CHOICES[0];
  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      {/* Which way the money goes, on the HEADER (rule 15a): «μπαίνουν» is a
          one-off coming in (green), a line is money going out (red). It turns
          the moment the tile is pressed — `kindSaid` — and is toned from the
          start when the caller named the kind or an existing figure is being
          edited. Nothing is toned while the question is unanswered, and going
          BACK to the question unanswers it (owner, 2026-11-24). */}
      <ModalHeader className={moneyToneHead(!kindSaid ? undefined : chosenMode === "oneoff" ? "income" : chosenMode === "line" ? "expense" : undefined)} toggle={onClose}>
        {t(edit ? "planner.editEntry" : !kindSaid || !chosenMode ? "planner.addAmount" : dated ? "planner.addOneOff" : "planner.addEntry")}
      </ModalHeader>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "3") save();
          else goTo(steps[index + 1]);
        }}
      >
        <ModalBody>
          <WizardSteps steps={steps} current={step} onGo={goTo} label={(s) => t(s === "kind" ? "planner.kind_stepShort" : s === "cats" ? "planner.lineCategoriesShort" : `planner.cadence_stepShort${s}`)} open={edit} large />
          {step !== "3" && (
            <div className="fw-semibold mb-3" style={{ fontSize: "var(--fs-lead)" }} aria-hidden={step === "kind" ? true : undefined}>
              {step === "kind" ? t("planner.kind_question") : step === "cats" ? t("planner.cadence_lineCats") : t(`planner.cadence_${dated ? "oneoff" : "line"}${step}`)}
              {/* The kind is one question, asked in the title; its tiles' group says it is required. */}
              {step === "kind" && <RequiredMark />}
            </div>
          )}

          {/* Money in or money out — the planner's two kinds — as two tiles; the
              question is the step's title. Asked only of a new figure from «+». */}
          {step === "kind" && (
            <>
              <YesNoChoice
                required
                question={t("planner.kind_question")}
                hideQuestion
                value={!kindSaid || chosenMode === null ? undefined : chosenMode === "oneoff"}
                onChange={(isIn) => chooseMode(isIn ? "oneoff" : "line")}
                yesLabel={t("planner.kind_in")}
                yesHint={t("planner.kind_inHint")}
                noLabel={t("planner.kind_out")}
                noHint={t("planner.kind_outHint")}
                className="mb-0"
              />
              {tried && !kindSaid && <div className="invalid-feedback d-block">{t("planner.kind_needed")}</div>}
            </>
          )}

          {step === "1" && (
            <>
              {/* One answer, in plain words; then only what that answer needs. */}
              <div className={styles.cadenceGrid} role="radiogroup" aria-label={t("planner.cadence_question")}>
                {CADENCES[mode].map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={cadence === c}
                    className={`btn text-start ${cadence === c ? "btn-primary" : "btn-outline-secondary"}`}
                    onClick={() => {
                      setCadence(c);
                      // «Every year?» starts on «Ναι» (owner, 2026-11-12) — not on a stored season, which shows its own answer.
                      if (c === "season" && value.yearly === undefined && !(edit && givenMode && cadenceOf(givenMode, draft) === "season")) set({ yearly: true });
                    }}
                  >
                    <span className="d-block fw-semibold">{t(mode === "line" ? `planner.cadence_${c}_line` : `planner.cadence_${c}`)}</span>
                    <span className="d-block small">{t(`planner.cadence_${c}Hint_${mode}`)}</span>
                  </button>
                ))}
              </div>

              <div className="mt-3">
                {!dated && cadence === "monthly" && <p className={styles.fieldHint}>{t("planner.wizard_allYearHint")}</p>}

                {!dated && cadence === "yearly" && (
                  <>
                    <p className={styles.fieldLabel}>
                      {t("planner.cadence_month")}
                      <RequiredMark />
                    </p>
                    <MonthRunGrid single from={runFrom} to={runFrom} label={t("planner.cadence_month")} onChange={(month) => setYearlyMonth(month)} hint={runFrom !== undefined ? t("planner.yearlyEvery", { month: monthName(runFrom) }) : undefined} />
                  </>
                )}

                {!dated && cadence === "once" && (
                  <FormGroup className="mb-0">
                    <Label className={styles.fieldLabel} htmlFor="entry-month">
                      {t("planner.cadence_month")}
                      <RequiredMark />
                    </Label>
                    <DateField id="entry-month" month name="entry-month" value={value.from ?? ""} onChange={(v) => set({ from: v })} placeholder={t("planner.cadence_month")} />
                  </FormGroup>
                )}

                {!dated && cadence === "season" && (
                  <>
                    {/* Asked FIRST (owner's «Α», 2026-12-09): the answer decides what the
                        months are — twelve without a year, or two with one. */}
                    <YesNoChoice className="mb-3" required question={t("planner.wizard_qEveryYear")} noLabel={t("planner.seasonOnlyOnce")} value={seasonYearly} onChange={(yes) => set({ yearly: yes })} />
                    {tried && yearlyMissing && <p className={styles.fieldError}>{t("validation.answerYesNo")}</p>}
                    {seasonYearly === true && (
                      <>
                        <p className={styles.fieldLabel}>
                          {t("planner.seasonWhichMonths")}
                          <RequiredMark />
                        </p>
                        <MonthPicks months={picks} onChange={setPicks} label={t("planner.seasonWhichMonths")} hint={picks.length > 0 ? t("planner.seasonEveryYearSpan", { span: picks.map(monthName).join(", ") }) : t("planner.seasonTapHint")} />
                      </>
                    )}
                    {seasonYearly === false && (
                      <>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                          <DateField month clearable name="season-from" value={value.from ?? ""} onChange={(v) => set({ from: v })} placeholder={t("planner.seasonFrom")} />
                          <span className={styles.fieldHint} style={{ margin: 0 }}>
                            {t("planner.seasonTo")}
                          </span>
                          {/* Never a month before the first: it cannot end before it starts. */}
                          <DateField month clearable name="season-to" value={value.to ?? ""} onChange={(v) => set({ to: v })} placeholder={t("planner.seasonToLabel")} minDate={monthStart(value.from) ?? undefined} />
                        </div>
                        <p className={styles.fieldHint}>{t("planner.wizard_someMonthsHint")}</p>
                      </>
                    )}
                  </>
                )}

                {dated && (
                  <>
                    {cadence === "everyN" && (
                      // «Κάθε πότε»: a number and a unit from lists, on one row; kept in months.
                      <FormGroup>
                        <EveryPicker
                          id="entry-every"
                          required
                          label={t("planner.everyLabel")}
                          unitAria={t("planner.everyUnit")}
                          units={["monthly", "yearly"]}
                          // One month or one year is its own cadence, not «κάθε Ν».
                          min={{ monthly: 2, yearly: 2 }}
                          // A repeat is kept up to MAX_REPEAT_MONTHS: as far as the planner looks ahead (10 years).
                          max={{ yearly: MAX_REPEAT_MONTHS / 12 }}
                          unit={everyMonths % 12 === 0 ? "yearly" : "monthly"}
                          count={everyMonths % 12 === 0 ? everyMonths / 12 : everyMonths}
                          unitText={(u, n) => t(u === "yearly" ? "planner.everyUnitYears" : "planner.everyUnitMonths", { count: n })}
                          onChange={(u, n) => set({ every: u === "yearly" ? n * 12 : n })}
                        />
                      </FormGroup>
                    )}
                    <FormGroup className="mb-0">
                      <Label className={styles.fieldLabel} htmlFor="entry-date">
                        {cadence === "once" ? t("common.date") : t("planner.repeatFirstDate")}
                        <RequiredMark />
                      </Label>
                      <DateField id="entry-date" name="entry-date" value={value.date ?? ""} onChange={(v) => set({ date: v })} placeholder={t("common.date")} />
                    </FormGroup>
                  </>
                )}

                {/* An end, for whatever comes back. */}
                {repeatsWithEnd && (
                  <div className="mt-3">
                    <Label className={styles.fieldLabel} htmlFor="entry-until">
                      {t("planner.repeatUntil")}
                    </Label>
                    {dated ? (
                      // Never a day before the first time.
                      <DateField id="entry-until" clearable name="entry-until" value={value.until ?? ""} onChange={(v) => set({ until: v })} placeholder={t("planner.repeatUntilPlaceholder")} minDate={oneOffDate(value.date ?? "") ?? undefined} />
                    ) : (
                      // A line that comes back every year stops after a YEAR — no month to pick twice.
                      <SelectField<number | "">
                        id="entry-until"
                        label={t("planner.repeatUntil")}
                        options={[{ value: "", label: t("planner.stopNever") }, ...stopYears.map((year) => ({ value: year, label: t("planner.stopAfterYear", { year }) }))]}
                        value={stopYear ?? ""}
                        // A stored year outside the list is still said.
                        placeholder={stopYear === undefined ? undefined : t("planner.stopAfterYear", { year: stopYear })}
                        onChange={(year) => set({ until: year === "" ? undefined : lastRunEnd(year) })}
                      />
                    )}
                    <p className={styles.fieldHint}>{t(dated ? "planner.repeatUntilHint" : "planner.stopYearHint")}</p>
                  </div>
                )}
                {showProblem && <p className={styles.fieldError}>{t(problem!)}</p>}
              </div>
            </>
          )}

          {step === "2" && (
            <>
              <FormGroup>
                <Label className={styles.fieldLabel} htmlFor="entry-name">
                  {t("planner.lineName")}
                  <RequiredMark />
                </Label>
                <Input
                  id="entry-name"
                  aria-required
                  autoFocus
                  value={value.label}
                  onChange={(e) => set({ label: e.target.value })}
                  placeholder={dated ? t("planner.oneOffNamePlaceholder") : t("planner.lineNamePlaceholder")}
                  invalid={tried && !labelOk}
                />
                <FormFeedback>{t("planner.wizard_nameNeeded")}</FormFeedback>
              </FormGroup>
              <FormGroup className="mb-0">
                <Label className={styles.fieldLabel} htmlFor="entry-amount">
                  {amountLabel}
                  <RequiredMark />
                </Label>
                {/* Planner lines are kept in the base currency, like every stored amount here. */}
                <MoneyInput id="entry-amount" required min={0} currency={baseCurrency} value={value.amount} invalid={tried && !amountOk} onChange={(amount) => set({ amount })}>
                  <FormFeedback>{t("planner.wizard_amountNeeded")}</FormFeedback>
                </MoneyInput>
                {!dated && <p className={styles.fieldHint}>{t(perMonth ? "planner.perMonthHint" : "planner.amount_spreadMonth")}</p>}
              </FormGroup>

              {amountOk && sentence && <div className="mt-3">{sentence}</div>}
            </>
          )}

          {/* What used to be the Allocation page's buckets: the line as a limit,
              measured against what its categories actually spent. Optional —
              none picked is a plain monthly amount. */}
          {step === "cats" && (
            <>
              <p className={styles.fieldHint}>{t("planner.lineCategoriesHint")}</p>
              {/* The transaction form's category cards, several at once (owner, 2026-12-08, design Α). */}
              <CategoryMultiPicker
                categories={expenseCategories}
                selected={value.categoryIds ?? []}
                onToggle={toggleCategory}
                takenBy={takenBy}
                ownerId={draft.id}
                label={t("planner.lineCategoriesShort")}
              />
            </>
          )}

          {step === "3" && (
            <FormCheck
              icon={expenseCategories.find((c) => linked.has(c.id))?.icon || (dated ? "💰" : "🧾")}
              title={cleanLine(value.label)}
              figure={money}
              line={amountLabel}
              changes={changedAnswers(opened && answered(opened, whenOpened), answered(stored, whenText), answers)}
              rows={rows}
              onGo={goTo}
            >
              {sentence}
            </FormCheck>
          )}

          {/* The record opens on this step, and has no window of its own to be deleted from. */}
          {onDelete && index === 0 && (
            <ActionList className="mt-4">
              <DeleteButton row onClick={onDelete} what={draft.label || undefined} />
            </ActionList>
          )}
        </ModalBody>

        <DialogFooter
          back={
            index === 0 ? (
              <ActionButton type="button" intent="cancel" onClick={onClose}>
                {t("common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton type="button" intent="back" onClick={() => showStep(steps[index - 1])}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
            {step === "3" ? (
              <>
                <UnchangedHint show={unchanged} />
                <ActionButton type="submit" intent="save" disabled={unchanged}>
                  {t("common.save")}
                </ActionButton>
              </>
            ) : (
              <ActionButton type="submit" intent="next">
                {t("common.next")} ›
              </ActionButton>
            )}
        </DialogFooter>
      </form>
    </Modal>
  );
}

export default EntryEditor;
