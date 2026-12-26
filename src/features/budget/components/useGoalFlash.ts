import { useCallback } from "react";
import { CARD_FLASH, FLASH_NEW, useSavedFlash } from "../../../shared/feedback/saveFeedback";
import { ROW_FLASH } from "../../../shared/hooks/useRowFlash";

/**
 * Which goal just saved, for its card or row to light (`celebrateSave`): the goal itself («investmentGoals») or its money
 * («investmentContributions», with the goal's id). A new goal's id is not known to its form: the card that appears is lit.
 */
export function useGoalFlash(ids: readonly string[]): GoalFlash {
  // The flash alone: a goal's pending mark is the card's own (`usePendingRecords`).
  const goal = useSavedFlash("investmentGoals", ids, "row", { withPending: false });
  const money = useSavedFlash("investmentContributions", ids, "row", { withPending: false, moves: false });
  // Both lists' marks, so a dialog of either kind flies into the card and the cards move.
  return useCallback(
    (id: string, kind: "row" | "card") => {
      const classes = `${goal(id)} ${money(id)}`.split(" ").filter(Boolean);
      const lit = classes.includes(ROW_FLASH);
      const marks = classes.filter((c) => c !== ROW_FLASH && c !== FLASH_NEW);
      if (lit) marks.push(kind === "card" ? CARD_FLASH : ROW_FLASH);
      if (lit && classes.includes(FLASH_NEW)) marks.push(FLASH_NEW);
      return [...new Set(marks)].join(" ");
    },
    [goal, money],
  );
}

/** A goal's classes: its marks for the motion, and its light — a card's ring or a row's wash. */
export type GoalFlash = (id: string, kind: "row" | "card") => string;
