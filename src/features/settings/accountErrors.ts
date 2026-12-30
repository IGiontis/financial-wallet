import { AccountDeletionError } from "../../firebase/accountDeletion";
import { OfflineActionError } from "../../shared/utils/offlinePolicy";

/** Firebase rejects with an object carrying a `code`; anything else is unknown. */
const errorCode = (err: unknown): string => (typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : "");

const getErrorKey = (code: string): string => {
  switch (code) {
    case "auth/network-request-failed":
      return "errors.offline";
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "errors.wrongPassword";
    case "auth/email-already-in-use":
      return "errors.emailInUse";
    case "auth/weak-password":
      return "errors.weakPassword";
    case "auth/requires-recent-login":
      return "errors.requiresRecentLogin";
    default:
      return "errors.generic";
  }
};

/**
 * The account deletion's message. Where it stopped decides what is true now: before the data (nothing changed), during it
 * (the account is still there, deleting again carries on), or after it (only the sign-in is left).
 */
export const deleteErrorKey = (err: unknown): string => {
  if (err instanceof OfflineActionError) return "common.offlineDelete";
  if (!(err instanceof AccountDeletionError)) return getErrorKey(errorCode(err));
  if (err.stage === "data") return "settings.deleteUnfinished";
  if (err.stage === "sign-in") return "settings.deleteSignInLeft";
  switch (err.code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
    case "auth/popup-blocked":
      return "settings.deleteGoogleCancelled";
    case "auth/user-mismatch":
      return "settings.deleteGoogleOtherAccount";
    default:
      return getErrorKey(err.code);
  }
};

/** What a refused change of email or password says. */
export const signInErrorKey = (err: unknown): string => getErrorKey(errorCode(err));
