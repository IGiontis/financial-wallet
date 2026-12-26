import { readStored, usePageTab } from "../../../shared/hooks/usePageTab";

// Which of the three tabs a goal screen is on — «Επισκόπηση · Κάρτες · Λίστα» — kept as every page's (`usePageTab`).

export const GOAL_TABS = ["overview", "cards", "list"] as const;
export type GoalTab = (typeof GOAL_TABS)[number];

/**
 * `screen` names the screen's keys («goals», «investments»): `<screen>:tab` is the remembered tab. `<screen>:view` is an
 * older cards-or-list choice: someone who kept the list open lands on «Λίστα» the first time.
 */
export const useGoalTab = (screen: string) => usePageTab<GoalTab>(GOAL_TABS, readStored(`${screen}:view`) === "stacks" ? "list" : "overview", `${screen}:tab`);
