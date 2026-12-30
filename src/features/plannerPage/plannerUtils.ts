// The planner's figures: the one door to `logic/`. `buildPlan` puts the plan together from the horizon, the goals' needs, the lines and the
// one-offs; `readPlan` says it by month or quarter.

export { type PlannerHorizon, PLANNER_HORIZONS, MIN_HORIZON_MONTHS, THIS_MONTH, MAX_HORIZON_MONTHS, asHorizon, horizonMonths, horizonEnd, type PointStep, DAILY_POINTS_MAX_DAYS, pointStepFor } from "./logic/horizon";
export { goalMonthlyNeed, goalMonthlyTarget, plannableGoals, goalStartSlices, goalMonthsAhead } from "./logic/goalNeeds";
export { type BudgetLine, monthStart, type LineRange, lineRanges, monthsBetween, billOccurrences } from "./logic/lines";
export { type OneOff, MAX_REPEAT_MONTHS, repeatMonths, repeatLabel, oneOffDate, oneOffDates, nextOneOffDate } from "./logic/oneOffs";
export type { PlannerEventKind, PlannerEvent, RateStretch, PlanRowSource, PlanRow, ProjectionPoint, DailyWalk, PlannerVerdict, PlannerPlan, PlanInput } from "./logic/planTypes";
export { buildPlan } from "./logic/buildPlan";
export { type HeroSubline, heroSubline, type PlanPeriod, QUARTER_ABOVE_MONTHS, planPeriods } from "./logic/readPlan";
