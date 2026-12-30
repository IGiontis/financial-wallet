/**
 * A phone keeps an installed app suspended for days and then shows it as it was, so what may have changed since (a new version,
 * another device's records) is asked for on return to the front and on reconnect; never while hidden or offline.
 */

export interface AskOptions {
  /** While the app is open and in front. Hourly by default; 0 for no timer. */
  intervalMs?: number;
  /** The least time between two asks, however many events arrive. */
  minGapMs?: number;
  isOnline?: () => boolean;
  isVisible?: () => boolean;
  now?: () => number;
}

export function askInFront(ask: () => void, options: AskOptions = {}): () => void {
  const {
    intervalMs = 60 * 60 * 1000,
    minGapMs = 60 * 1000,
    isOnline = () => navigator.onLine,
    isVisible = () => document.visibilityState === "visible",
    now = () => Date.now(),
  } = options;

  // Opening the app asked already; this is the clock from there.
  let lastAsked = now();

  const askNow = () => {
    if (!isOnline() || !isVisible()) return;
    const at = now();
    if (at - lastAsked < minGapMs) return;
    lastAsked = at;
    ask();
  };

  const timer = intervalMs > 0 ? setInterval(askNow, intervalMs) : undefined;
  document.addEventListener("visibilitychange", askNow);
  window.addEventListener("online", askNow);

  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", askNow);
    window.removeEventListener("online", askNow);
  };
}
