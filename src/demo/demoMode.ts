import { isKnownDevice, KNOWN_DEVICE_KEY } from "../lib/sessionHint";

// Every read and write goes to an in-memory copy (`firebase/firestoreApi`, `demo/memoryFirestore`) and the user is
// a stand-in (`AuthContext`). Whether this is the demo is decided once, as the page loads; leaving it is a full page
// load, so no cache, store or module of the demo can follow anyone into a real session.

/** Pages that are never the demo: where a real session begins, and the legal texts, which read the same from any link. */
export const NON_DEMO_PATHS = ["/login", "/register", "/terms", "/privacy"] as const;

/** The demo, unless this device is known (a returning user wants the sign-in form) or the page is one of `NON_DEMO_PATHS`. */
export function startsInDemo(pathname: string, knownDevice: boolean): boolean {
  if (knownDevice) return false;
  // The router matches «/Login» as «/login»; so must this, or that page opens signed in as the demo.
  const path = pathname.toLowerCase();
  return !NON_DEMO_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}

function decideAtStart(): boolean {
  // Tests start every module outside the demo, as the app was before it
  // existed, and switch it on themselves where it is what they test.
  if (import.meta.env.MODE === "test") return false;
  if (typeof window === "undefined") return false;
  return startsInDemo(window.location.pathname, isKnownDevice());
}

let demo = decideAtStart();

/** Whether this page is the demo. Read at call time by everything that would reach Firebase. */
export const isDemo = (): boolean => demo;

/**
 * Switches the demo on; by hand only in tests. Firebase is set up (or not) as the page loads, so turning it on later
 * routes the data to memory but does not undo a Firestore already opened.
 */
export function enterDemo() {
  demo = true;
}

/** Off again, for tests only: a page that started as the demo has no Firebase to go back to, so the app uses `leaveDemo`. */
export function exitDemo() {
  demo = false;
}

/**
 * Out of the demo as a full page load, so nothing of it stays. Replaces the demo in the history: after signing in,
 * Back must not bring its page out of the browser's cache.
 */
export function leaveDemo(path: string = "/login") {
  window.location.replace(path);
}

/**
 * Onto the demo as a full page load, after a deliberate sign-out has left the device unknown. Replaces the signed-in
 * page in the history: Back must not bring the account's page out of the browser's cache.
 */
export function showDemo(path: string = "/") {
  window.location.replace(path);
}

/**
 * Loads the page again, as the real app, when someone has signed in since it loaded: in another tab, or before it came
 * back out of the back-forward cache. Returns the removal, for tests.
 */
export function watchForSignIn(): () => void {
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted && isKnownDevice()) window.location.reload();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === KNOWN_DEVICE_KEY && event.newValue === "1") window.location.reload();
  };
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("storage", onStorage);
  };
}

// What else keeps a copy of the demo's account and must drop it when it is made again (`demoSession`). Those modules
// register here, so making it again needs none of them loaded.
const reseedListeners = new Set<() => void>();

/** Called whenever the demo's account is made afresh. Returns the removal. */
export function onDemoReseed(listener: () => void): () => void {
  reseedListeners.add(listener);
  return () => reseedListeners.delete(listener);
}

/** Tells every copy-keeper the account was made afresh. */
export function notifyDemoReseed() {
  reseedListeners.forEach((listener) => listener());
}
