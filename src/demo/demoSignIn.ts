import { createUserWithEmailAndPassword, GoogleAuthProvider, signInWithEmailAndPassword, signInWithPopup } from "firebase/auth";
import { authForDemoSignIn } from "../firebase/config";
import { rememberKnownDevice, rememberSession, rememberWelcomeName } from "../lib/sessionHint";
import { savePendingSignUp, type PendingSignUp } from "../features/auth/pendingSignUp";
import type { AuthActions } from "../features/auth/authActions";
import { sendResetLink } from "../features/auth/passwordReset";

// The app's own sign-in functions refuse in the demo, so nothing reaches Firebase by accident. These reach it on
// purpose, through an Auth started only when one is called (`authForDemoSignIn`). A new account's profile is noted
// on the device (`savePendingSignUp`) and written by the real app once the page has loaded again.

const googleProvider = new GoogleAuthProvider();

/** What the forms call in the dialog. Each one, synchronous up to the request, so Google's popup keeps the tap. */
export const demoAuthActions: AuthActions = {
  loginWithEmail: async (email, password) => (await signInWithEmailAndPassword(authForDemoSignIn(), email, password)).user,
  registerWithEmail: async (email, password) => (await createUserWithEmailAndPassword(authForDemoSignIn(), email, password)).user,
  loginWithGoogle: async () => (await signInWithPopup(authForDemoSignIn(), googleProvider)).user,
  sendPasswordReset: (email) => sendResetLink(authForDemoSignIn(), email),
};

/**
 * Into the real app: notes what is left to write, marks the device as known (so the next load is not the demo) and
 * loads "/". Replaces the demo in the history, so Back does not bring it out of the cache.
 */
export function enterRealApp(pending?: PendingSignUp) {
  if (pending) savePendingSignUp(pending);
  rememberSession(true);
  // No name from before: the welcome waits for the real profile to give one.
  rememberWelcomeName("");
  rememberKnownDevice();
  window.location.replace("/");
}
