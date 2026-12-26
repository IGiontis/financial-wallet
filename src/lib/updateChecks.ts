/**
 * The browser checks for a new worker roughly when the page is loaded, but a phone keeps an installed app suspended for
 * days. So ask on a timer, on return to the foreground and on reconnect; never while hidden or offline.
 */

export interface UpdateCheckOptions {
  /** While the app is open and in front. Hourly by default. */
  intervalMs?: number;
  /** The least time between two asks, however many events arrive. */
  minGapMs?: number;
  isOnline?: () => boolean;
  isVisible?: () => boolean;
  now?: () => number;
}

export function scheduleUpdateChecks(check: () => void, options: UpdateCheckOptions = {}): () => void {
  const {
    intervalMs = 60 * 60 * 1000,
    minGapMs = 60 * 1000,
    isOnline = () => navigator.onLine,
    isVisible = () => document.visibilityState === "visible",
    now = Date.now,
  } = options;

  // Registering the worker already asked once; this is the clock from there.
  let lastAsked = now();

  const ask = () => {
    if (!isOnline() || !isVisible()) return;
    const at = now();
    if (at - lastAsked < minGapMs) return;
    lastAsked = at;
    check();
  };

  const timer = setInterval(ask, intervalMs);
  document.addEventListener("visibilitychange", ask);
  window.addEventListener("online", ask);

  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", ask);
    window.removeEventListener("online", ask);
  };
}
