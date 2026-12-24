import type { GoalPart, TargetPeriod } from "../../../shared/types/IndexTypes";
import { dayToDate, formatNumericDay } from "../../../shared/utils/dates";

// The goal wizards' steps and review rows — the data half of GoalWizard.tsx.

export const PRESET_ICONS = ["💰", "🚗", "🏠", "✈️", "🎓", "💻", "🛡️", "🏖️", "🏋️", "💍", "🎸", "📱", "🌍", "🚀", "🐾", "🎉"];
// Stored on the goal as data (its own colour), not a theme colour.
export const PRESET_COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899", "#14B8A6", "#F97316"];

export type GoalStep = "why" | "what" | "target" | "look" | "review";
export const GOAL_STEP_LABEL: Record<GoalStep, string> = {
  why: "goals.wizard.stepWhy",
  what: "goals.wizard.stepWhat",
  target: "goals.wizard.stepTarget",
  look: "goals.wizard.stepLook",
  review: "goals.wizard.stepReview",
};
/** Which fields each step answers — what has to be valid before leaving it. */
export const GOAL_STEP_FIELDS: Record<GoalStep, string[]> = {
  why: ["categoryId"],
  what: ["name", "goalType"],
  target: ["targetAmount", "targetPeriod", "deadline", "planFrom"],
  look: ["icon", "color", "notes", "isActive"],
  review: [],
};

export interface GoalFieldValues {
  /** What it is for (`InvestmentGoal.categoryId`); "" until answered. Asked of goals only. */
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  notes: string;
  targetAmount: number | "";
  targetPeriod: TargetPeriod;
  deadline: string;
  planFrom: string;
}

export interface GoalReviewRow {
  step: GoalStep;
  label: string;
  value: string;
}

/** The review rows every goal form shows, in step order. */
export function goalReviewRows({
  values,
  why,
  kindLabel,
  isTargeted,
  withDeadline,
  parts,
  formatCurrency,
  t,
  extra = [],
}: {
  values: GoalFieldValues;
  /** What it is for, in words. Absent: not asked of this one. */
  why?: string;
  kindLabel: string;
  isTargeted: boolean;
  withDeadline: boolean;
  parts?: GoalPart[];
  formatCurrency: (n: number) => string;
  t: (key: string) => string;
  extra?: GoalReviewRow[];
}): GoalReviewRow[] {
  const day = (iso: string) => formatNumericDay(dayToDate(iso), undefined);
  return [
    ...(why ? [{ step: "why" as GoalStep, label: t("goals.whyLabel"), value: why }] : []),
    { step: "what", label: t("goals.wizard.nameLabel"), value: values.name },
    { step: "what", label: t("goals.typeLabel"), value: kindLabel },
    ...(isTargeted && values.targetAmount ? [{ step: "target" as GoalStep, label: t("goals.targetLabel"), value: formatCurrency(Number(values.targetAmount)) }] : []),
    ...(parts && parts.length > 0 ? [{ step: "target" as GoalStep, label: t("goals.partsTitle"), value: parts.map((p) => `${p.label} ${p.min === p.max ? formatCurrency(p.max) : `${formatCurrency(p.min)}–${formatCurrency(p.max)}`}`).join(" · ") }] : []),
    ...(isTargeted && !withDeadline ? [{ step: "target" as GoalStep, label: t("goals.periodLabel"), value: values.targetPeriod === "yearly" ? t("goals.periodYearly") : t("goals.periodMonthly") }] : []),
    ...(isTargeted && withDeadline && values.deadline ? [{ step: "target" as GoalStep, label: t("goals.deadline"), value: day(values.deadline) }] : []),
    ...(isTargeted && withDeadline && values.planFrom ? [{ step: "target" as GoalStep, label: t("goals.planFromShort"), value: day(values.planFrom) }] : []),
    { step: "look", label: t("goals.icon"), value: values.icon || "💰" },
    { step: "look", label: t("common.notes"), value: values.notes || "—" },
    ...extra,
  ];
}
