import { ActionButton } from "../../shared/buttons";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { switchLanguage } from "../../i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../shared/hooks/useAuth";
import { updateUser } from "../../firebase/firestore";
import { exchangeRateKeys } from "../../shared/hooks/useCurrencyConverter";
import type { User } from "../../shared/types/IndexTypes";
import { BritishFlag, GreekFlag } from "../../shared/components/Flags";
import styles from "./css/Topbar.module.css";

/**
 * Ελληνικά ↔ English, from the top bar. Also saved to the account's `locale`, as Settings does: the app sets the language
 * from the account on every load, so a change made only on screen would be undone by the next one.
 */
export function LanguageToggle() {
  const { t, i18n } = useTranslation();
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const greek = (i18n.resolvedLanguage ?? "en") === "el";
  const next = greek ? "en" : "el";

  const toggle = async () => {
    if (!(await switchLanguage(next))) return void toast.error(t("nav.languageFailed"));
    if (!currentUser) return;
    queryClient.setQueryData(exchangeRateKeys.user(currentUser.uid), (old: User | null) => ({ ...(old ?? {}), locale: next }) as User);
    // The screen has already changed; a failed save only means the next load
    // opens in the language the account still holds.
    updateUser(currentUser.uid, { locale: next }).catch(() => undefined);
  };

  const label = greek ? t("nav.switchToEnglish") : t("nav.switchToGreek");
  return (
    <ActionButton intent="link" className={`${styles.iconButton} ${styles.languageToggle}`} onClick={toggle} aria-label={label} title={label}>
      {greek ? <GreekFlag /> : <BritishFlag />}
    </ActionButton>
  );
}

export default LanguageToggle;
