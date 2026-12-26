import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { FirebaseError } from "firebase/app";
import { connectFirestoreEmulator, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, type Firestore } from "firebase/firestore";
import { isDemo } from "../demo/demoMode";

/**
 * Development against the local emulators (`npm run emulators`, then `npm run dev:emu`): development and the live app share
 * one free quota, and a reload that cannot resume its cache re-reads the whole account. Only in a development build, when
 * asked for. The `demo-` project id makes the emulators refuse to reach production for anything.
 */
const useEmulators = import.meta.env.DEV && import.meta.env.VITE_FIREBASE_EMULATOR === "true";
export const EMULATOR_PROJECT_ID = "demo-myfiwallet";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: useEmulators ? EMULATOR_PROJECT_ID : import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  // Google Analytics — see `lib/analytics`. Absent, nothing is measured.
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const app = initializeApp(firebaseConfig);
export const firebaseApp = app;

/**
 * The demo never talks to Firebase, so none of what follows is started for it (no App Check token, no Auth, no Firestore
 * cache) and a visitor costs nothing. The app object above is only configuration. Decided as the page loads.
 */
const demo = isDemo();

/**
 * Stands in for Auth and Firestore in the demo. Every call is sent elsewhere before it gets here (`firestoreApi`,
 * `auth.ts`), so anything that still asks is a path that was missed, and says so.
 */
function notInDemo<T extends object>(service: string): T {
  return new Proxy({} as T, {
    get(_target, key) {
      // What `await`, logging and serialising look for: answered, not refused.
      if (typeof key === "symbol" || key === "then" || key === "toJSON") return undefined;
      throw new Error(`Firebase ${service} is not available in the demo (asked for "${key}").`);
    },
  });
}

/**
 * App Check: every request to Firestore and Auth carries a token saying it came from this app, so both must start after it. By
 * reCAPTCHA Enterprise, which needs only the site key: without one it is off, as it is against the emulators. On localhost
 * reCAPTCHA will not vouch: the console prints a debug token to add under App Check → Manage debug tokens (or
 * VITE_APPCHECK_DEBUG_TOKEN).
 */
const appCheckSiteKey = import.meta.env.VITE_APPCHECK_SITE_KEY as string | undefined;
export const appCheckEnabled = !demo && !useEmulators && !!appCheckSiteKey;
function startAppCheck() {
  if (import.meta.env.DEV) (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  try {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey!), isTokenAutoRefreshEnabled: true });
  } catch (error) {
    // Vite's hot reload runs this module again, and a second initialisation
    // throws; the first one is still in force.
    if (!(error instanceof FirebaseError && error.code === "appCheck/already-initialized")) throw error;
  }
}
if (appCheckEnabled) startAppCheck();

export const auth: Auth = demo ? notInDemo<Auth>("Auth") : getAuth(app);
if (!demo && useEmulators && !auth.emulatorConfig) connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });

let demoSignInAuth: Auth | undefined;

/**
 * The real Auth, for the demo's sign-in dialog only, started when someone presses «Σύνδεση» or «Δημιουργία» there. App Check
 * comes up first, so the request is signed. Firestore stays closed: the real app writes what a new account needs.
 */
export function authForDemoSignIn(): Auth {
  if (!demo) return auth;
  if (!demoSignInAuth) {
    if (!useEmulators && appCheckSiteKey) startAppCheck();
    demoSignInAuth = getAuth(app);
    if (useEmulators && !demoSignInAuth.emulatorConfig) connectAuthEmulator(demoSignInAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  return demoSignInAuth;
}
/**
 * Firestore with an on-disk cache: pending writes survive the app being closed, the screens open with data offline, and
 * queries fetch only what changed (the free tier bills by the document). The multi-tab manager lets tabs share it. A write
 * promise still settles only when the server acknowledges it: not waiting is the caller's job (`saveWithoutWaiting`).
 */
function openFirestore() {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch (error) {
    // `initializeFirestore` may be called once per app, and Vite's hot reload re-evaluates this module, so in development the
    // second call throws; the first instance is already configured. Narrowed to the "already initialised" code: a bad option
    // must stay loud, not fall back to a memory cache that shows up as mystery reads.
    if (error instanceof FirebaseError && error.code === "failed-precondition") return getFirestore(app);
    throw error;
  }
}

export const db: Firestore = demo ? notInDemo<Firestore>("Firestore") : openFirestore();

// Connecting twice throws, and Vite's hot reload re-runs this module; the flag
// on the instance is how the second run knows the first already did it.
const emulatorFlag = "__myfiwalletEmulator";
if (!demo && useEmulators && !(db as unknown as Record<string, unknown>)[emulatorFlag]) {
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  (db as unknown as Record<string, unknown>)[emulatorFlag] = true;
}
