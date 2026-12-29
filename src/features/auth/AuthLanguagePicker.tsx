import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { switchLanguage } from "../../i18n";
import { ViewSwitch } from "../../shared/components/ViewSwitch";
import { BritishFlag, GreekFlag } from "../../shared/components/Flags";

/**
 * «Ελληνικά | English» above the sign-in and sign-up forms, each name in its own language: there is no top bar yet. A new
 * account is made with the language picked here (`i18n.resolvedLanguage`); the browser keeps it until then.
 */
export function AuthLanguagePicker() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === "el" ? "el" : "en";
  return (
    <div className="d-flex justify-content-center mb-3">
      <ViewSwitch
        label={t("nav.language")}
        value={language}
        onChange={(next) => void switchLanguage(next).then((done) => done || toast.error(t("nav.languageFailed")))}
        options={[
          { id: "el", label: "Ελληνικά", icon: GreekFlag },
          { id: "en", label: "English", icon: BritishFlag },
        ]}
      />
    </div>
  );
}

export default AuthLanguagePicker;
