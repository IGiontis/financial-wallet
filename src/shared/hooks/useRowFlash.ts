import { useCallback, useEffect, useRef, useState } from "react";

/** The class that lights a row (styles/theme.css, «Save feedback»). */
export const ROW_FLASH = "row-flash";

/** As long as the flash itself: `--motion-flash` in styles/shape.css. */
export const ROW_FLASH_MS = 1600;

/**
 * Lights the row that was just saved. The id is kept for the length of the flash, so a row drawn later (a new one, arriving
 * with the next read) still lights; the same id twice starts it over. The tint fades under reduced motion too: colour, not
 * movement.
 */
export function useRowFlash<Id extends string | number = string>() {
  const [flashed, setFlashed] = useState<{ id: Id; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);

  // Both let go on unmount, so a row list that closes mid-flash sets no state.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const flash = useCallback((id: Id) => {
    clearTimeout(timer.current);
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    // Off for a frame first, so the same row flashed again restarts its animation.
    setFlashed(null);
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      setFlashed({ id, at: Date.now() });
    });
    timer.current = setTimeout(() => setFlashed(null), ROW_FLASH_MS + 50);
  }, []);

  const flashClass = useCallback((id: Id) => (flashed?.id === id ? ROW_FLASH : ""), [flashed]);

  return { flash, flashClass, flashedId: flashed?.id ?? null };
}
