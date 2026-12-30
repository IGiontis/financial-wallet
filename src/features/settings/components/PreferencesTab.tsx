import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Col, FormGroup, Label, Row } from "reactstrap";
import { SUPPORTED_LANGUAGES } from "../../../i18n";
import { ActionButton } from "../../../shared/buttons";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { SelectField } from "../../../shared/components/SelectField";
import { ThemeSwitch } from "../../../shared/components/ThemeSwitch";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import type { User } from "../../../shared/types/IndexTypes";
import { CURRENCIES, currencyLabel } from "../../../shared/utils/currency";
import { formInUse } from "../../../shared/utils/formOpen";
import { TOUR_PARAM } from "../../tour/tourState";
import { prefsStored, type PreferencesForm } from "../useProfileForms";
import BillAlertSetting from "./BillAlertSetting";
import { BusinessSetting } from "./BusinessSetting";
import { MotionEffectsSetting } from "./MotionEffectsSetting";
import { NavStylePicker } from "./NavStylePicker";
import { SettingsSection } from "./SettingsSection";

const CURRENCY_OPTIONS = CURRENCIES.map((value) => ({ value, label: currencyLabel(value) }));

// Languages the app actually ships translations for — see src/i18n
const LOCALES = SUPPORTED_LANGUAGES.map((l) => ({ value: l.code, label: `${l.flag} ${l.label}` }));

/** Settings › Preferences: currency and language with the account, then what is kept on this device. */
export function PreferencesTab({ form, userData }: { form: PreferencesForm; userData: User | null }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const guard = useOfflineGuard("settings");
  const { unchanged } = useFormChanged(prefsStored(userData, i18n.resolvedLanguage), form.values);

  return (
    <Row className="g-3 mb-3">
      <Col xs={12} lg={6}>
        {/* ── Preferences ─────────────────────────────────────────────────────── */}
        <SettingsSection title={t("settings.preferences")} subtitle={t("settings.preferencesSubtitle")} fill>
          <form onSubmit={form.handleSubmit} noValidate {...formInUse(form.dirty)}>
            <Row className="g-3">
              <Col xs={12} md={6}>
                <FormGroup className="mb-0">
                  <Label for="settings-currency" style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
                    {t("settings.currency")}
                    <RequiredMark />
                  </Label>
                  <SelectField
                    id="settings-currency"
                    label={t("settings.currency")}
                    required
                    options={CURRENCY_OPTIONS}
                    value={form.values.currency}
                    placeholder={form.values.currency}
                    onChange={(currency) => form.setFieldValue("currency", currency)}
                  />
                </FormGroup>
              </Col>
              <Col xs={12} md={6}>
                <FormGroup className="mb-0">
                  <Label for="settings-locale" style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
                    {t("settings.language")}
                    <RequiredMark />
                  </Label>
                  <SelectField
                    id="settings-locale"
                    label={t("settings.language")}
                    required
                    options={LOCALES}
                    value={form.values.locale}
                    placeholder={form.values.locale}
                    onChange={(locale) => form.setFieldValue("locale", locale)}
                  />
                </FormGroup>
              </Col>
            </Row>
            <div className="d-flex flex-wrap justify-content-end align-items-center gap-2 mt-4">
              <UnchangedHint show={unchanged} />
              <ActionButton intent="save" type="submit" disabled={form.isSubmitting || unchanged || guard.locked} title={guard.reason}>
                {form.isSubmitting ? t("common.saving") : t("settings.savePreferences")}
              </ActionButton>
            </div>
          </form>
        </SettingsSection>
      </Col>
      <Col xs={12} lg={6}>
        {/* ── Theme ─────────────────────────────────────────────────────── */}
        {/* Kept on this device, as it always was, and applied the moment it
            is pressed — the same switch as in the menu and the sidebar. */}
        <SettingsSection title={t("nav.theme")} subtitle={t("settings.themeSubtitle")} fill>
          <ThemeSwitch className="w-100" />
        </SettingsSection>
      </Col>
      <Col xs={12}>
        {/* ── Colours ───────────────────────────────────────────────────── */}
        {/* Like the theme: on this device, and applied as it is pressed —
            the sidebar and top bar change behind the card. */}
        <SettingsSection title={t("settings.colourway")} subtitle={t("settings.colourwaySubtitle")} fill>
          <NavStylePicker />
        </SettingsSection>
      </Col>
      <Col xs={12} lg={6}>
        {/* ── Moving effects ────────────────────────────────────────────── */}
        {/* On this device, applied as it is pressed: «Όχι» stops what loops
            for ever (the goal tanks' water, the loading shimmer). */}
        <SettingsSection title={t("settings.motion")} subtitle={t("settings.motionSubtitle")} fill>
          <MotionEffectsSetting />
        </SettingsSection>
      </Col>
      <Col xs={12} lg={6}>
        {/* ── The «Δουλειά» page ────────────────────────────────────────── */}
        {/* With the account: on, the page joins the menu; off, it goes and its records stay. */}
        <SettingsSection title={t("settings.business")} subtitle={t("settings.businessSubtitle")} fill>
          <BusinessSetting />
        </SettingsSection>
      </Col>
      <Col xs={12}>
        {/* ── The welcome tour, again ───────────────────────────────────── */}
        <SettingsSection title={t("tour.settingsTitle")} subtitle={t("tour.settingsSubtitle")} fill>
          <ActionButton intent="accent" onClick={() => navigate(`/?${TOUR_PARAM}=1`)}>
            {t("tour.settingsButton")}
          </ActionButton>
        </SettingsSection>
      </Col>
      <Col xs={12}>
        {/* ── Notifications ─────────────────────────────────────────────── */}
        <SettingsSection title={t("settings.notifications")} subtitle={t("settings.notificationsSubtitle")} fill>
          <BillAlertSetting />
        </SettingsSection>
      </Col>
    </Row>
  );
}
