import type { Category, InvestmentGoal } from "../../shared/types/IndexTypes";
import { seededName } from "../../shared/utils/categoryPresets";
import { sameName } from "../../shared/utils/nameMatch";

// «Για τι είναι;»: a goal carries one of the user's own expense categories. Goals are grouped by it, and what is spent
// from the goal is filed there.

/** Kept as the answer «Απλά στην άκρη»: asked, and for nothing in particular. A goal never asked has none. */
export const PUT_ASIDE = "aside";
export const PUT_ASIDE_ICON = "🛟";

/** What people save for, in the order shown: the app's own categories by their stored name, or one the user named so. */
const USUAL: readonly (readonly string[])[] = [["Travel", "Ταξίδια", "Ταξίδι"], ["Ρούχα", "Clothes"], ["Games", "Παιχνίδια"], ["Σπίτι", "Home"], ["Δώρα", "Gifts"], ["Shopping"], ["Education"], ["Entertainment"]];
const MAX_USUAL = 5;

type Named = Pick<Category, "id" | "name" | "type" | "seed" | "hidden">;

/** The category a goal is for; undefined when never asked, put aside, or since deleted. */
export const goalCategory = <C extends Pick<Category, "id">>(goal: Pick<InvestmentGoal, "categoryId"> | undefined, categories: readonly C[]): C | undefined =>
  categories.find((c) => c.id === goal?.categoryId);

/** Where money spent from a goal is filed until another is picked: the goal's own category, else «Άλλο έξοδο». */
export const goalSpendCategoryId = (goal: Pick<InvestmentGoal, "categoryId"> | undefined, categories: readonly Named[]): string =>
  (goalCategory(goal, categories) ?? categories.find((c) => c.type === "expense" && seededName(c) === "Other Expense"))?.id ?? "";

/** The categories shown first: the ones their goals already use, most used first, then the usual ones. */
export function usualGoalCategoryIds(goals: readonly Pick<InvestmentGoal, "categoryId">[], categories: readonly Named[]): string[] {
  const expense = categories.filter((c) => c.type === "expense");
  const used = new Map<string, number>();
  for (const goal of goals) {
    const id = goalCategory(goal, expense)?.id;
    if (id) used.set(id, (used.get(id) ?? 0) + 1);
  }
  const usual = USUAL.map((names) => expense.find((c) => !c.hidden && names.some((name) => sameName(c.name, name) || sameName(seededName(c), name)))?.id).filter((id): id is string => !!id);
  return [...new Set([...[...used].sort((a, b) => b[1] - a[1]).map(([id]) => id), ...usual])].slice(0, MAX_USUAL);
}
