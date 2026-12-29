import type { GoalGroupBy } from "./goalGrouping";

/** «Στόχοι» › «Λίστα»: where the picked grouping is kept, and the one it opens with. Apart, for the skeleton: it may not load the grouping. */
export const GOALS_GROUP_KEY = "goals:groupBy";
export const GOALS_GROUP_FIRST: GoalGroupBy = "deadline";
