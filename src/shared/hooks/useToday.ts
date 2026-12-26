import { useSyncExternalStore } from "react";

// One shared reading of today, for figures that turn on the day: with a clock each, the menu's badge and the Bills page
// would count from two different days on a phone left open overnight. It moves only when the date does (midnight, or the
// app coming back on a later day) and is the same object in between, which keeps the memos built on it still.

const dayKey = (d: Date) => d.getFullYear() * 10_000 + d.getMonth() * 100 + d.getDate();

let today: Date | undefined;
const listeners = new Set<() => void>();
let midnight: ReturnType<typeof setTimeout> | undefined;

/** The shared reading, moved on when the date has changed since it was taken. */
function read(): Date {
  const now = new Date();
  if (!today || dayKey(today) !== dayKey(now)) today = now;
  return today;
}

function notify() {
  const before = today;
  if (read() !== before) for (const listener of listeners) listener();
}

/** Wakes up just after the next midnight, and again after each one. */
function armMidnight() {
  clearTimeout(midnight);
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  midnight = setTimeout(() => {
    notify();
    armMidnight();
  }, next.getTime() - now.getTime());
}

/** A phone puts timers to sleep with the app; coming back is when to look. */
const onVisible = () => {
  if (document.visibilityState !== "hidden") {
    notify();
    armMidnight();
  }
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    armMidnight();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(midnight);
      midnight = undefined;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    }
  };
}

/** Now, as one shared reading that moves when the date does: two parts of the screen never count from two different days. */
export function useToday(): Date {
  return useSyncExternalStore(subscribe, read, read);
}
