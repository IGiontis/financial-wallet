import { useTranslation } from "react-i18next";
import { Col, FormGroup, Input, Label, Row } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { SelectField } from "../../../shared/components/SelectField";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import type { User } from "../../../shared/types/IndexTypes";
import { formInUse } from "../../../shared/utils/formOpen";
import { DISPLAY_NAME_MAX } from "../displayName";
import { profileStored, type ProfileForm } from "../useProfileForms";
import { SettingsField } from "./SettingsField";
import { SettingsSection } from "./SettingsSection";

const COUNTRIES = ["Greece", "United States", "United Kingdom", "Germany", "France", "Spain", "Italy", "Netherlands", "Portugal", "Other"];

const getInitials = (first: string, last: string) => `${first?.[0] ?? ""}${last?.[0] ?? ""}`.toUpperCase() || "?";

/** Settings › Profile. A Google account's name and email are Google's: shown, not edited. */
export function ProfileCard({ form, userData, googleUser }: { form: ProfileForm; userData: User | null; googleUser: boolean }) {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const guard = useOfflineGuard("settings");
  // Compared with what is stored by meaning: a name with a trailing space, or age "30" against 30, is no change.
  const { unchanged } = useFormChanged(profileStored(userData), form.values);
  const initials = getInitials(userData?.firstName ?? currentUser?.displayName?.split(" ")[0] ?? "", userData?.lastName ?? currentUser?.displayName?.split(" ")[1] ?? "");

  return (
    <SettingsSection title={t("settings.profile")} subtitle={t("settings.profileSubtitle")}>
      {/* Avatar row */}
      <div className="d-flex align-items-center gap-3 mb-4">
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: "var(--radius-round)",
            background: "linear-gradient(135deg, var(--brand-active), var(--brand))",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 20,
            fontWeight: 600,
            color: "var(--on-brand)",
            flexShrink: 0,
          }}
        >
          {initials}
        </div>
        <div>
          <p style={{ fontWeight: 500, fontSize: "var(--fs-lead)", margin: 0 }}>{userData?.firstName ? `${userData.firstName} ${userData.lastName}` : (currentUser?.displayName ?? "—")}</p>
          <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", margin: 0 }}>{currentUser?.email}</p>
        </div>
      </div>

      {/* Google users — read only message */}
      {googleUser ? (
        <div
          style={{
            background: "var(--color-background-secondary)",
            borderRadius: "var(--radius-card)",
            padding: "1rem",
            fontSize: "var(--fs-text)",
            color: "var(--color-text-secondary)",
          }}
        >
          {t("settings.googleManaged")}
        </div>
      ) : (
        /* Email/password users — editable form */
        <form onSubmit={form.handleSubmit} noValidate {...formInUse(form.dirty)}>
          <Row className="g-3">
            <Col xs={12} md={6}>
              <SettingsField form={form} name="firstName" label={t("auth.firstName")} required />
            </Col>
            <Col xs={12} md={6}>
              <SettingsField form={form} name="lastName" label={t("auth.lastName")} required />
            </Col>
            <Col xs={12} md={6}>
              <SettingsField form={form} name="username" label={t("auth.username")} required />
            </Col>
            <Col xs={12} md={6}>
              <FormGroup className="mb-0">
                <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
                  {t("settings.displayName")} <span style={{ fontWeight: 400, color: "var(--color-text-secondary)" }}>({t("common.optional")})</span>
                </Label>
                <Input
                  type="text"
                  name="displayName"
                  placeholder={t("settings.displayNameHint")}
                  value={form.values.displayName}
                  onChange={form.handleChange}
                  onBlur={form.handleBlur}
                  maxLength={DISPLAY_NAME_MAX}
                  invalid={!!(form.touched.displayName && form.errors.displayName)}
                  aria-describedby="display-name-count"
                />
                {/* What the top bar will show, and how much room is left for it. */}
                <div id="display-name-count" className="d-flex justify-content-between gap-2 mt-1 small text-body-secondary">
                  <span>{t("settings.displayNameShown")}</span>
                  <span className="tabular-nums">
                    {Array.from(form.values.displayName.trim()).length}/{DISPLAY_NAME_MAX}
                  </span>
                </div>
              </FormGroup>
            </Col>
            <Col xs={12} md={4}>
              <SettingsField form={form} name="age" label={t("settings.age")} type="number" min={13} max={120} />
            </Col>
            <Col xs={12} md={4}>
              <SettingsField form={form} name="city" label={t("settings.city")} />
            </Col>
            <Col xs={12} md={4}>
              <FormGroup className="mb-0">
                <Label for="settings-country" style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
                  {t("settings.country")} <span style={{ fontWeight: 400, color: "var(--color-text-secondary)" }}>({t("common.optional")})</span>
                </Label>
                <SelectField
                  id="settings-country"
                  label={t("settings.country")}
                  options={[{ value: "", label: t("settings.selectCountry") }, ...COUNTRIES.map((c) => ({ value: c, label: c }))]}
                  value={form.values.country}
                  // A stored value that is not on the list is shown as it is.
                  placeholder={form.values.country}
                  onChange={(country) => form.setFieldValue("country", country)}
                />
              </FormGroup>
            </Col>
          </Row>
          <div className="d-flex flex-wrap justify-content-end align-items-center gap-2 mt-4">
            <UnchangedHint show={unchanged} />
            <ActionButton intent="save" type="submit" disabled={form.isSubmitting || unchanged || guard.locked} title={guard.reason}>
              {form.isSubmitting ? t("common.saving") : t("settings.saveProfile")}
            </ActionButton>
          </div>
        </form>
      )}
    </SettingsSection>
  );
}
