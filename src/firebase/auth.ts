import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  updatePassword,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  EmailAuthProvider,
  deleteUser,
  verifyBeforeUpdateEmail,
  type User,
} from "firebase/auth";
import { auth } from "./config";
import { forgetAllLocal } from "./syncList";
import { queuedWritesLanded } from "./queuedWrites";
import { clearFirestoreCopy } from "./deviceCopy";
import { isDemo, leaveDemo, showDemo } from "../demo/demoMode";
import { forgetAccountStorage, rememberSignedOut } from "../lib/sessionHint";
import { sendResetLink } from "../features/auth/passwordReset";

// There is no Firebase Auth behind the demo (`config`): signing out leaves for the sign-in page, and what only a real
// account can do is refused with a code the screens recognise.

export const DEMO_UNAVAILABLE = "demo/unavailable";

function refuseInDemo() {
  if (isDemo()) throw Object.assign(new Error("Not available in the demo."), { code: DEMO_UNAVAILABLE });
}

// ─── Google provider ──────────────────────────────────────────────────────────

const googleProvider = new GoogleAuthProvider();

// ─── Register with email & password ──────────────────────────────────────────

export const registerWithEmail = async (email: string, password: string) => {
  refuseInDemo();
  const result = await createUserWithEmailAndPassword(auth, email, password);
  return result.user;
};

// ─── Login with email & password ─────────────────────────────────────────────

export const loginWithEmail = async (email: string, password: string) => {
  refuseInDemo();
  const result = await signInWithEmailAndPassword(auth, email, password);
  return result.user;
};

// ─── Login with Google ────────────────────────────────────────────────────────

export const loginWithGoogle = async () => {
  refuseInDemo();
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
};

// ─── Forgotten password ───────────────────────────────────────────────────────
// Firebase emails the link itself. The demo's dialog has its own (demoSignIn).

export const sendPasswordReset = async (email: string) => {
  refuseInDemo();
  await sendResetLink(auth, email);
};

// ─── Logout ───────────────────────────────────────────────────────────────────

export const logout = async () => {
  if (isDemo()) {
    // Left pending on purpose: the page is going, and a caller that went on to navigate would flash the demo's own redirect.
    leaveDemo("/login");
    return new Promise<void>(() => {});
  }
  await signOut(auth);
  // The lists kept on this device for the delta sync go with the session.
  await forgetAllLocal();
};

/** How long signing out waits for saves still on their way. */
const UNSENT_WAIT_MS = 2_000;

/**
 * «Αποσύνδεση»: signs out, leaves nothing of the account on this device (the sync's lists, its keys in storage, Firestore's own
 * copy) and no longer counts it as known (`rememberSignedOut`), then a full page load opens the demo (`startsInDemo`), so the
 * query cache goes with the old page. Firestore's copy stays when it holds a save the server has not taken: it is sent when the
 * account signs in here again. In the demo itself `logout` leaves for the sign-in page and never returns.
 */
export const signOutToDemo = async (leave: (path: string) => void = showDemo) => {
  // Asked before signing out: the queue is the signed-in account's.
  const allSent = !isDemo() && (await queuedWritesLanded(UNSENT_WAIT_MS));
  await logout();
  forgetAccountStorage();
  rememberSignedOut();
  if (allSent) await clearFirestoreCopy();
  leave("/");
};

// ─── Re-authenticate ──────────────────────────────────────────────────────────
// Required before sensitive operations (email/password change, delete account)

export const reauthenticate = async (currentPassword: string) => {
  refuseInDemo();
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error("No authenticated user");
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
};

/** The same with Google's own window. Another Google account is refused by Firebase with `auth/user-mismatch`. */
export const reauthenticateWithGoogle = async () => {
  refuseInDemo();
  const user = auth.currentUser;
  if (!user) throw new Error("No authenticated user");
  await reauthenticateWithPopup(user, googleProvider);
};

// Sends a verification link; the email changes only after it is clicked. `updateEmail` is rejected by Firebase when
// email-enumeration protection is on (the default).

export const updateUserEmail = async (newEmail: string) => {
  refuseInDemo();
  const user = auth.currentUser;
  if (!user) throw new Error("No authenticated user");
  await verifyBeforeUpdateEmail(user, newEmail);
};

// ─── Update password ──────────────────────────────────────────────────────────

export const updateUserPassword = async (newPassword: string) => {
  refuseInDemo();
  const user = auth.currentUser;
  if (!user) throw new Error("No authenticated user");
  await updatePassword(user, newPassword);
};

// ─── Delete account ───────────────────────────────────────────────────────────

export const deleteAccount = async () => {
  refuseInDemo();
  const user = auth.currentUser;
  if (!user) throw new Error("No authenticated user");
  await deleteUser(user);
};

// ─── Check if user signed in with Google ─────────────────────────────────────

export const isGoogleUser = (): boolean => {
  // The demo's user signs in with a password, as far as any screen can tell.
  if (isDemo()) return false;
  const user = auth.currentUser;
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === "google.com");
};

// ─── Auth state listener ──────────────────────────────────────────────────────

export const onAuthStateChange = (callback: (user: User | null) => void) => {
  return onAuthStateChanged(auth, callback);
};
