import { useEffect, useMemo, useRef } from "react";
import { onSaved } from "../feedback/saveFeedback";

/**
 * A window that gives way to another (details → «Διαγραφή», edit, pay): cancelled, the one before it comes back; once the
 * work is done, none does.
 *
 *   const way = useWayBack("transactions");
 *   onDelete: way.from(() => setView(tx)); setView(null); setDeleting(tx);
 *   the second window: onClose={() => { setDeleting(null); way.back(); }}
 *
 * A save announced for `collection` (`celebrateSave`) is work done; a delete says so itself, with `way.done()`.
 */
export function useWayBack(collection: string) {
  const windows = useRef<(() => void)[]>([]);
  useEffect(() => onSaved(collection, () => void (windows.current = [])), [collection]);
  return useMemo(
    () => ({
      /** Leaving a window for the next: how to open it again. Nothing to say when there was none. */
      from: (reopen?: () => void) => {
        if (reopen) windows.current.push(reopen);
      },
      /** The window was closed without doing its work. */
      back: () => windows.current.pop()?.(),
      done: () => {
        windows.current = [];
      },
    }),
    [],
  );
}
