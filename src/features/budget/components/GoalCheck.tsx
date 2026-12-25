import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FormCheck, type CheckRow } from "../../../shared/components/FormCheck";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { GoalPart } from "../../../shared/types/IndexTypes";
import { changedAnswers, type Answer } from "../../../shared/utils/changedAnswers";
import { dayToDate, formatDay } from "../../../shared/utils/dates";
import { sentenceCase } from "../../../shared/utils/upperCase";
import { deadlinePace } from "../investmentsUtils";
import { PRESET_COLORS, type GoalFieldValues, type GoalStep } from "./goalWizardSteps";
import { useGoalWhy } from "./useGoalWhy";

/** What a goal form holds; `parts` when its target is written as its parts. */
interface GoalAnswers extends GoalFieldValues {
  parts?: readonly GoalPart[];
}

interface GoalCheckProps {
  /** An edit: what the form opened with. */
  stored?: GoalAnswers;
  values: GoalAnswers;
  kindLabel: string;
  isTargeted: boolean;
  /** A goal (what it is for, a deadline, its parts); otherwise an investment, whose target repeats. */
  isGoal: boolean;
  /** A new one that will not start running yet. */
  paused?: boolean;
  warning?: ReactNode;
  onGo: (step: GoalStep) => void;
}

/** A goal's or an investment's check, before it is saved. */
export function GoalCheck({ stored, values, kindLabel, isTargeted, isGoal, paused = false, warning, onGo }: GoalCheckProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const { format } = useCurrencyConverter();
  const why = useGoalWhy(values.categoryId);
  const storedWhy = useGoalWhy(stored?.categoryId);

  const day = (iso: string) => (iso ? formatDay(dayToDate(iso), lang) : "");
  const target = (v: GoalAnswers) => (v.targetAmount ? format(Number(v.targetAmount)) : "");
  const partsText = (v: GoalAnswers, between: string) => (v.parts ?? []).map((p) => `${p.label} ${p.min === p.max ? format(p.max) : `${format(p.min)}–${format(p.max)}`}`).join(between);
  const period = (v: GoalAnswers) => t(v.targetPeriod === "yearly" ? "goals.check.everyYear" : "goals.check.everyMonth");

  const withDeadline = isTargeted && isGoal;
  const answers: Answer<GoalAnswers>[] = [
    { label: t("goals.whyLabel"), of: (v) => v.categoryId, say: (v) => (v === stored ? storedWhy : why) ?? "" },
    { label: t("goals.wizard.nameLabel"), of: (v) => v.name, say: (v) => v.name.trim() },
    { label: t("goals.targetLabel"), of: (v) => v.targetAmount, say: target },
    { label: t("goals.partsTitle"), of: (v) => v.parts?.map((p) => ({ label: p.label, min: p.min, max: p.max })), say: (v) => partsText(v, " · ") },
    { label: t("goals.periodLabel"), of: (v) => v.targetPeriod, say: period },
    { label: t("goals.deadline"), of: (v) => v.deadline, say: (v) => day(v.deadline) },
    { label: t("goals.planFromShort"), of: (v) => v.planFrom, say: (v) => day(v.planFrom) },
    { label: t("goals.icon"), of: (v) => v.icon, say: (v) => v.icon },
    { label: t("common.notes"), of: (v) => v.notes, say: (v) => v.notes },
  ];
  // A colour has no name to show: that it changed is said, and the icon above wears it.
  const recoloured = changedAnswers(stored, values, [{ label: t("goals.color"), of: (v) => v.color, say: () => "" }]).map(({ label }) => ({ label, to: t("check.changed") }));

  const by = withDeadline && values.deadline ? t("goals.check.by", { day: day(values.deadline) }) : "";
  const line = by || (isTargeted && !isGoal ? period(values) : undefined);
  // What a new goal asks for each month. One that starts later is spread over other months, so it is not said here.
  const pace = !stored && by && !values.planFrom ? deadlinePace(Number(values.targetAmount) || 0, dayToDate(values.deadline)) : undefined;
  const hasParts = !!values.parts?.length;
  const notes = values.notes.trim();

  const rows: CheckRow<GoalStep>[] = [
    ...(isGoal && why ? [{ step: "why" as const, title: why, sub: t("goals.whyLabel") }] : []),
    ...(line
      ? [
          {
            step: "target" as const,
            title: sentenceCase(line),
            sub:
              [pace && pace.monthsLeft > 1 && t("goals.check.perMonth", { amount: format(pace.perMonth) }), withDeadline && values.planFrom && `${t("goals.planFromShort")}: ${day(values.planFrom)}`].filter(Boolean).join("\n") ||
              t(isGoal ? "goals.deadline" : "goals.periodLabel"),
          },
        ]
      : []),
    ...(hasParts ? [{ step: "target" as const, title: t("goals.partsTitle"), sub: partsText(values, "\n") }] : []),
    ...(paused ? [{ step: "look" as const, title: t("common.paused"), sub: t("goals.statusLabel") }] : []),
    ...(notes ? [{ step: "look" as const, title: t("common.notes"), sub: notes }] : []),
  ];

  return (
    <FormCheck
      icon={values.icon || "💰"}
      tint={values.color || PRESET_COLORS[0]}
      title={values.name}
      meta={kindLabel}
      figure={isTargeted ? target(values) || undefined : undefined}
      line={line}
      changes={[...changedAnswers(stored, values, answers), ...recoloured]}
      warning={warning}
      rows={rows}
      onGo={onGo}
      without={[isGoal && !why && t("goals.check.no.category"), withDeadline && !hasParts && t("goals.check.no.parts"), !notes && t("check.no.notes")].filter((x) => x !== false)}
    />
  );
}
