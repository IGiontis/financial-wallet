import { useCallback, useState } from "react";

/**
 * Which steps of a wizard the user has tried to leave: a field's problem shows only after Next (or Save) sent them back to
 * it. Per step, or trying step 1 once would open every later step already red.
 */
export function useStepTried<S extends string>() {
  const [steps, setSteps] = useState<ReadonlySet<S>>(() => new Set());
  const mark = useCallback((step: S) => setSteps((prev) => (prev.has(step) ? prev : new Set(prev).add(step))), []);
  const reset = useCallback(() => setSteps((prev) => (prev.size === 0 ? prev : new Set())), []);
  const tried = useCallback((step: S) => steps.has(step), [steps]);
  return { tried, mark, reset };
}
