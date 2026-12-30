import { firebaseApp } from "../firebase/config";
import { isDemo } from "../demo/demoMode";

// Google Analytics for Firebase, only in the live build and only with consent: the library is not even downloaded before
// «Αποδοχή». A "no" is kept; the footer's «Cookies» asks again. Nothing personal is sent: page views carry the path, so an
// address may hold only opaque ids (a document id, `personKey`'s hash), never a name.

const KEY = "analytics-consent";
/** A yes as it is kept. It names what it was given for: when that grows, the word changes and those who had said yes are asked again. */
const YES = "granted-with-errors";
const CHANGED = "analytics-consent-change";

export type Consent = "granted" | "denied";

const measurementId = import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined;

/** Whether there is anything to ask about: the live build with a measurement id, and never the demo, which sends Firebase nothing. */
export const analyticsConfigured = import.meta.env.PROD && !!measurementId && !isDemo();

export function readConsent(): Consent | undefined {
  try {
    const value = localStorage.getItem(KEY);
    return value === YES ? "granted" : value === "denied" ? value : undefined;
  } catch {
    return undefined;
  }
}

export function setConsent(value: Consent) {
  try {
    localStorage.setItem(KEY, value === "granted" ? YES : value);
  } catch {
    // Private mode: the choice holds for this visit only.
  }
  window.dispatchEvent(new Event(CHANGED));
  void applyConsent(value);
}

/** The footer's «Cookies»: forget the answer, so the banner asks again. */
export function reopenConsent() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to forget.
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function onConsentChange(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

let started: Promise<void> | undefined;

/** Starts analytics on a yes; on a no after a yes, stops it collecting. The library is imported only here, so a "no" costs no download. */
export async function applyConsent(value: Consent | undefined = readConsent()) {
  if (!analyticsConfigured) return;
  if (value === "granted") {
    started ??= import("firebase/analytics").then(async ({ getAnalytics, isSupported, setAnalyticsCollectionEnabled }) => {
      if (!(await isSupported())) return;
      setAnalyticsCollectionEnabled(getAnalytics(firebaseApp), true);
    });
    await started;
  } else if (value === "denied" && started) {
    // Not before the yes has had its turn, or that would be the last word.
    await started;
    const { getAnalytics, setAnalyticsCollectionEnabled } = await import("firebase/analytics");
    setAnalyticsCollectionEnabled(getAnalytics(firebaseApp), false);
  }
}

export const analyticsAllowed = () => analyticsConfigured && readConsent() === "granted";

/** One event, after a yes. It never fails out loud: an error on its way to being told must not become another. */
export async function sendEvent(name: string, params: Record<string, string>) {
  if (!analyticsAllowed()) return;
  try {
    await applyConsent();
    const { getAnalytics, isSupported, logEvent } = await import("firebase/analytics");
    if (await isSupported()) logEvent(getAnalytics(firebaseApp), name, params);
  } catch {
    // No connection for the library: this one is lost.
  }
}
