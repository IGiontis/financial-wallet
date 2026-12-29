import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { getUser } from "../../firebase/firestore";
import { switchLanguage } from "../../i18n";
import { useAuth } from "../../shared/hooks/useAuth";
import { exchangeRateKeys } from "../../shared/hooks/useCurrencyConverter";

/**
 * Applies the language saved on the user's account, so it is the same on every device; localStorage still decides the very
 * first paint, so the wrong language never flashes.
 */
export function LanguageSync() {
  const { currentUser } = useAuth();
  const { i18n } = useTranslation();
  const { data: user } = useQuery({
    queryKey: exchangeRateKeys.user(currentUser?.uid ?? ""),
    queryFn: () => getUser(currentUser!.uid),
    enabled: !!currentUser?.uid,
  });

  useEffect(() => {
    // Older accounts were created with "en-US"; the app's languages are "en" and "el", so compare the language part —
    // otherwise every load re-applies it.
    const locale = user?.locale?.split("-")[0];
    if (locale && locale !== i18n.resolvedLanguage) void switchLanguage(locale);
  }, [user?.locale, i18n]);

  return null;
}
