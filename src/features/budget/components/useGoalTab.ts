import { openPageTab, readStored, usePageTab } from "../../../shared/hooks/usePageTab";

// Which of the three tabs a goal screen is on — «Επισκόπηση · Κάρτες · Λίστα» — kept as every page's (`usePageTab`).

export const GOAL_TABS = ["overview", "cards", "list"] as const;
export type GoalTab = (typeof GOAL_TABS)[number];

/**
 * `<screen>:tab` is the remembered tab («goals», «investments»). `<screen>:view` is an older cards-or-list choice:
 * someone who kept the list open lands on «Λίστα» the first time.
 */
const place = (screen: string): [readonly GoalTab[], GoalTab, string] => [GOAL_TABS, readStored(`${screen}:view`) === "stacks" ? "list" : "overview", `${screen}:tab`];

export const useGoalTab = (screen: string) => usePageTab<GoalTab>(...place(screen));

/** The tab the screen will open on, for the route loader. */
export const goalTabKept = (screen: string, asked: string | null) => openPageTab<GoalTab>(asked, ...place(screen));
