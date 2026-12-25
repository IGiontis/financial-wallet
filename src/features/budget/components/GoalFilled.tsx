import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { onSaved } from "../../../shared/feedback/saveFeedback";
import { ownSaved } from "../goalHolding";
import { isSavingsGoal } from "../goalKinds";
import { useInvestmentGoals } from "../useInvestments";
import { isCushion } from "./useGoalEnd";

const GoalEndModal = lazy(() => import("./GoalEndModal"));

/** After the dialog that filled it has gone: the card's tanks and the confetti play first. */
export const ASK_AFTER_MS = 1600;
const LOOK_AGAIN_MS = 300;
/** A save older than this did not fill it: another device did, and its card keeps the button. */
const RECENT_MS = 60_000;

/**
 * Asks what becomes of a goal's money right after a save here filled it, on
 * whichever page that was (DECISIONS `[goal:done]`). Reads nothing of its own:
 * it watches the goals a page has already loaded.
 */
export function GoalFilled() {
  const { data: goals } = useInvestmentGoals({ fetch: false });
  /** Whether each goal was complete the last time the list changed. */
  const complete = useRef(new Map<string, boolean>());
  const savedAt = useRef(new Map<string, number>());
  const filledAt = useRef(new Map<string, number>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [asking, setAsking] = useState<string>();

  /** Asks once no dialog is open and the card has played. */
  const askSoon = useCallback((id: string) => {
    const open = () => document.querySelector(".modal.show") !== null;
    const look = () => {
      clearTimeout(timer.current);
      timer.current = open() ? setTimeout(look, LOOK_AGAIN_MS) : setTimeout(() => (open() ? look() : setAsking(id)), ASK_AFTER_MS);
    };
    look();
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  // The save and the list it changes come in either order.
  const check = useCallback(
    (id: string) => {
      const now = Date.now();
      const recent = (at?: number) => at !== undefined && now - at < RECENT_MS;
      if (!recent(savedAt.current.get(id)) || !recent(filledAt.current.get(id))) return;
      savedAt.current.delete(id);
      filledAt.current.delete(id);
      askSoon(id);
    },
    [askSoon],
  );

  useEffect(() => {
    for (const goal of goals) {
      const before = complete.current.get(goal.id);
      complete.current.set(goal.id, goal.isCompleted);
      if (before !== false || !goal.isCompleted || goal.ended || !isSavingsGoal(goal) || isCushion(goal) || ownSaved(goal) <= 0.005) continue;
      filledAt.current.set(goal.id, Date.now());
      check(goal.id);
    }
  }, [goals, check]);

  useEffect(() => {
    const heard = (id?: string) => {
      if (!id) return;
      savedAt.current.set(id, Date.now());
      check(id);
    };
    const offs = [onSaved("investmentContributions", heard), onSaved("investmentGoals", heard)];
    return () => offs.forEach((off) => off());
  }, [check]);

  const goal = goals.find((g) => g.id === asking);
  // The same goal could have lost money or been ended meanwhile.
  if (!goal?.isCompleted || goal.ended) return null;
  return (
    <Suspense fallback={null}>
      <GoalEndModal goal={goal} justFilled onClose={() => setAsking(undefined)} />
    </Suspense>
  );
}
