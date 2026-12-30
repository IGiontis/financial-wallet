import type { BudgetLine } from "./plannerUtils";

// Which planner lines are limits, and where they are stored: apart from the planner's own utils, so clearing data
// (`firebase/data/reset.ts`) does not bring the whole planner in at start-up.

/** The key of the planner's lines in the account's workspace. */
export const LINES_KEY = "planner-lines";

/** A line that pays for categories is a limit; one with none is a plain monthly rate. */
export const isLimit = (line: Pick<BudgetLine, "categoryIds"> | undefined): boolean => !!line?.categoryIds?.length;
