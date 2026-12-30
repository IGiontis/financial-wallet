import { useEffect, useRef, useState } from "react";

/**
 * The views of one window, in the order they lie behind each other: to read, what can be done, something further in. The
 * keyboard follows: to «‹» on the way in, to «Ενέργειες» back on the first.
 *
 *   const { view, depth, turnTo, back, toActions } = useWindowViews(VIEWS, opensOn);
 *   <SteadyScreens step={view} depth={depth} /> · <ViewBack {...back} /> · <ActionsButton {...toActions} />
 */
export function useWindowViews<V extends string>(order: readonly V[], opensOn: V = order[0]) {
  const [view, setView] = useState(opensOn);
  const depth = order.indexOf(view);
  const wayBack = useRef<HTMLButtonElement>(null);
  const wayIn = useRef<HTMLSpanElement>(null);
  const turned = useRef(false);
  useEffect(() => {
    if (!turned.current) return;
    (depth === 0 ? wayIn.current?.closest("button") : wayBack.current)?.focus();
  }, [depth]);
  const turnTo = (next: V) => {
    turned.current = true;
    setView(next);
  };
  return {
    view,
    depth,
    turnTo,
    /** Without the keyboard: for a window that goes back to its first view by itself. */
    setView,
    back: { ref: wayBack, onClick: () => turnTo(order[depth - 1]) },
    toActions: { ref: wayIn, onClick: () => turnTo(order[1]) },
  };
}
