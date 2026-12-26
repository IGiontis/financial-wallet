import type { User as FirebaseUser } from "firebase/auth";
import { createUser, getUser } from "../../firebase/firestore";

/**
 * The profile document for someone who has just come in with Google, made only if there is none: Google does not tell
 * signing up from signing in, and `createUser` replaces the whole document, so it would empty an existing account. Returns
 * whether a new profile was created.
 */
export async function ensureGoogleProfile(firebaseUser: Pick<FirebaseUser, "uid" | "email" | "displayName">, locale: string): Promise<boolean> {
  const existing = await getUser(firebaseUser.uid);
  if (existing) return false;

  const [firstName = "", lastName = ""] = (firebaseUser.displayName ?? "").split(" ");
  await createUser(firebaseUser.uid, {
    email: firebaseUser.email ?? "",
    username: firebaseUser.uid.slice(0, 12),
    firstName,
    lastName,
    locale,
  });
  return true;
}
