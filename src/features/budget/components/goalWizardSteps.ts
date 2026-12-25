import type { TargetPeriod } from "../../../shared/types/IndexTypes";

// The goal wizards' steps — the data half of GoalWizard.tsx and GoalCheck.tsx.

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
