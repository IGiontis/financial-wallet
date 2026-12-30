import { useCallback, useEffect, useRef, useState } from "react";
import { reportAppError } from "../../lib/errorReport";

/**
 * A button's lock while its action runs: `onClick={() => run(() => remove.mutateAsync(id))}`, `disabled={running}`. A second
 * call is refused at once, by a ref: both clicks of a double-click land before the next paint.
 * The action reports its own result (toast). `run` never rejects: an escaped throw, or a refused call, resolves to `undefined`.
 */
export function useRunOnce(): [<T>(action: () => T | Promise<T>) => Promise<T | undefined>, boolean] {
  const busy = useRef(false);
  const [running, setRunning] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async <T,>(action: () => T | Promise<T>): Promise<T | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    setRunning(true);
    try {
      return await action();
    } catch (error) {
      reportAppError(error);
      return undefined;
    } finally {
      busy.current = false;
      if (mounted.current) setRunning(false);
    }
  }, []);

  return [run, running];
}
