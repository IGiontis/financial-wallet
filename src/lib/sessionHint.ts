// Firebase finds the session asynchronously, so the device remembers whether it was signed in last time: a cold start then
// draws the app's frame or the sign-in form's, never one and then the other (SessionGate).

const SESSION_HINT = "auth:signed-in";

/** Kept by the auth listener: signed in or not, as Firebase last said. */
export function rememberSession(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(SESSION_HINT, "1");
    else {
      localStorage.removeItem(SESSION_HINT);
      // Who it was goes with the session: the next person here is not greeted by it.
      localStorage.removeItem(WELCOME_NAME);
      localStorage.removeItem(LAST_OPEN);
    }
  } catch {
    // Storage blocked: every cold start shows the form's outline, the safe guess.
  }
}

export function hadSession(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT) === "1";
  } catch {
    return false;
  }
}

// Someone signed in on this device and has not signed out since: it opens on their account, not on the demo
// (`demo/demoMode`). Outlives a session that merely ended (expired, password changed elsewhere), which leads to the sign-in
// form. A deliberate «Αποσύνδεση» takes it away and leaves `SIGNED_OUT_KEY`, which also outweighs the older evidence below.

export const KNOWN_DEVICE_KEY = "auth:known-device";

/** Set by a deliberate sign-out, gone with the next sign-in. Kept with the device's own keys. */
export const SIGNED_OUT_KEY = "auth:signed-out";

/** Set by `seedDefaultCategories` for anyone signed in, never by the demo: it knows a device signed out before the hints here existed. */
const SIGNED_IN_BEFORE = "categories-seeded-version";

/** Set by the auth listener whenever someone is signed in. A sign-in undoes a sign-out's mark. */
export function rememberKnownDevice() {
  try {
    localStorage.setItem(KNOWN_DEVICE_KEY, "1");
    localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Storage blocked: the device stays unknown, and opens on the demo.
  }
}

/**
 * «Αποσύνδεση», on purpose: until the next sign-in the device opens on the public demo. The session hint and the name go
 * here too, not in the auth listener: the page is about to load again.
 */
export function rememberSignedOut() {
  rememberSession(false);
  try {
    localStorage.removeItem(KNOWN_DEVICE_KEY);
    localStorage.setItem(SIGNED_OUT_KEY, "1");
  } catch {
    // Storage blocked: nothing was remembered in it either — an unknown device.
  }
}

/**
 * Someone has signed in here and not signed out on purpose since. Failing its own mark, the session hint counts, or the
 * seeded categories' flag — the flag only while no deliberate sign-out has come after it.
 */
export function isKnownDevice(): boolean {
  try {
    if (localStorage.getItem(KNOWN_DEVICE_KEY) === "1" || hadSession()) return true;
    return localStorage.getItem(SIGNED_IN_BEFORE) !== null && localStorage.getItem(SIGNED_OUT_KEY) !== "1";
  } catch {
    return false;
  }
}

/**
 * The device's own preferences, kept for whoever uses it next. Every other key belonged to the account (its plan, its
 * banks, its picks, the welcome name) and goes at sign-out.
 */
export const DEVICE_KEEPS: ReadonlySet<string> = new Set([
  "app-language",
  "theme-preference",
  "nav-style",
  "sidebar-collapsed",
  "motion-effects",
  "analytics-consent",
  KNOWN_DEVICE_KEY,
  SIGNED_OUT_KEY,
  SIGNED_IN_BEFORE,
  "myfiwallet:exchange-rates",
  "demo:tour-hinted",
]);

/** Nothing of the account left in this browser's storage: every key but the device's own, and the tab's session storage. */
export function forgetAccountStorage() {
  try {
    for (const key of Object.keys(localStorage)) if (!DEVICE_KEEPS.has(key)) localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was kept in it either.
  }
  try {
    sessionStorage.clear();
  } catch {
    // As above.
  }
}

const DEVICE_OWNER = "auth:device-owner";

/** Whose account this browser's storage holds; null once it was signed out of, or when storage is blocked. */
export function deviceOwner(): string | null {
  try {
    return localStorage.getItem(DEVICE_OWNER);
  } catch {
    return null;
  }
}

/**
 * Someone is signed in: what this browser keeps is theirs. Another person's, left by a session that ended by itself, goes
 * first — or `useWorkspaceSetting` would save it into the new account.
 */
export function claimDevice(uid: string) {
  try {
    const owner = deviceOwner();
    if (owner && owner !== uid) forgetAccountStorage();
    localStorage.setItem(DEVICE_OWNER, uid);
  } catch {
    // Storage blocked: nothing of anyone's is kept in it.
  }
}

// The name for «Καλώς ήρθες πίσω, <name>» (`WelcomeSplash`), shown before Firebase says who is signed in: the one the
// profile had last time, kept as it is read anyway, so it costs no read. With it, the last open, for «Τελευταία είσοδος».

const WELCOME_NAME = "auth:welcome-name";
const LAST_OPEN = "auth:last-open";

/** The signed-in person's first name, as their profile last said. Empty forgets it. */
export function rememberWelcomeName(name: string) {
  try {
    const trimmed = name.trim();
    if (trimmed) localStorage.setItem(WELCOME_NAME, trimmed);
    else localStorage.removeItem(WELCOME_NAME);
  } catch {
    // Storage blocked: the welcome has no name, and says so neutrally.
  }
}

export function welcomeName(): string {
  try {
    return localStorage.getItem(WELCOME_NAME) ?? "";
  } catch {
    return "";
  }
}

let openedBefore: { previous?: Date } | undefined;

/** When the app was opened before this time, if it was; records this time. Answered once per page load, so it never says "just now". */
export function previousOpen(now: Date = new Date()): Date | undefined {
  if (openedBefore) return openedBefore.previous;
  let previous: Date | undefined;
  try {
    const stored = Number(localStorage.getItem(LAST_OPEN));
    if (Number.isFinite(stored) && stored > 0 && stored <= now.getTime()) previous = new Date(stored);
    localStorage.setItem(LAST_OPEN, String(now.getTime()));
  } catch {
    // Storage blocked: no «last time» to tell.
  }
  openedBefore = { previous };
  return previous;
}

/** For tests: forget this page load's answer. */
export function resetPreviousOpen() {
  openedBefore = undefined;
}
