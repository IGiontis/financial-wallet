import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { tellFailure } from "../../shared/feedback/tellFailure";
import { getUser } from "../../firebase/firestore";
import { signOutToDemo } from "../../firebase/auth";
import { useAuth } from "../../shared/hooks/useAuth";
import { exchangeRateKeys } from "../../shared/hooks/useCurrencyConverter";
import { sendWorkspaceNow } from "../../shared/hooks/useWorkspaceSetting";
import { cleanDisplayName, resolveDisplayName } from "../settings/displayName";

/**
 * Who is signed in, as the navigation shows them. Read under the currency converter's query key, so there is one copy of
 * the user document in the cache: a name saved in Settings shows here without a read.
 */
export function useProfile() {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid ?? "";

  const { data: firestoreUser, isFetched } = useQuery({
    queryKey: exchangeRateKeys.user(uid),
    queryFn: () => getUser(uid),
    enabled: !!uid,
    // Fetched once when the shell mounts, so a name changed on another device shows up on the next launch.
    staleTime: 0,
  });

  const isGoogle = currentUser?.providerData?.[0]?.providerId === "google.com";

  // The name set in Settings, else Google's, else the username — see `resolveDisplayName`.
  const custom = cleanDisplayName(firestoreUser?.displayName);
  const displayName = resolveDisplayName({
    custom,
    isGoogle,
    googleName: currentUser?.displayName,
    firstName: firestoreUser?.firstName,
    lastName: firestoreUser?.lastName,
    username: firestoreUser?.username,
    email: currentUser?.email,
  });

  const initials = (() => {
    // A name of their own choosing: its initials, not the legal name's.
    if (custom) {
      const words = custom.split(" ");
      return `${Array.from(words[0])[0] ?? ""}${words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : ""}`.toUpperCase();
    }
    if (firestoreUser?.firstName) return `${firestoreUser.firstName[0]}${firestoreUser.lastName?.[0] ?? ""}`.toUpperCase();
    if (currentUser?.displayName) {
      return currentUser.displayName
        .split(" ")
        .map((part) => part[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);
    }
    return (currentUser?.email?.[0] ?? "?").toUpperCase();
  })();

  return {
    signedIn: !!currentUser,
    displayName,
    email: currentUser?.email ?? "",
    initials,
    isGoogle,
    /** Once the document has been read (or failed to be): before that the name would flash from the email's to the real one. */
    loaded: !uid || firestoreUser !== undefined || isFetched,
  };
}

/**
 * Signs out and lands on the demo, as a full page load (`signOutToDemo`). In the demo, it leaves for the sign-in page. Settings
 * still waiting go first: signed out, the account refuses them.
 */
export function useSignOut() {
  const { t } = useTranslation();
  return async () => {
    try {
      sendWorkspaceNow({ leaving: true });
      await signOutToDemo();
    } catch (err) {
      tellFailure(t("nav.signOutFailed"), err);
    }
  };
}
