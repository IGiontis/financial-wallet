import { useTranslation } from "react-i18next";
import { Col, FormGroup, Input, Label, Row } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { formInUse } from "../../../shared/utils/formOpen";
import type { SignInForms } from "../useSignInForms";
import { SettingsField } from "./SettingsField";
import { SettingsSection } from "./SettingsSection";

/** Settings › Account: the email and the password of someone who signs in with them. */
export function SignInCards({ emailForm, passwordForm }: SignInForms) {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const guard = useOfflineGuard("settings");

  return (
    <Row className="g-3 mb-3">
      <Col xs={12} lg={6}>
        {/* ── Email (email/password users only) ───────────────────────────────── */}
        <SettingsSection title={t("settings.emailAddress")} subtitle={t("settings.emailSubtitle")} fill>
          <form onSubmit={emailForm.handleSubmit} noValidate {...formInUse(emailForm.dirty)}>
            <Row className="g-3">
              <Col xs={12}>
                <FormGroup className="mb-0">
                  <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("settings.currentEmail")}</Label>
                  <Input type="text" value={currentUser?.email ?? ""} disabled style={{ background: "var(--color-background-secondary)" }} />
                </FormGroup>
              </Col>
              <Col xs={12} md={6}>
                <SettingsField form={emailForm} name="newEmail" label={t("settings.newEmail")} type="email" required />
              </Col>
              <Col xs={12} md={6}>
                <SettingsField form={emailForm} name="currentPassword" label={t("settings.currentPassword")} type="password" required placeholder={t("settings.requiredToConfirm")} />
              </Col>
            </Row>
            <div className="d-flex justify-content-end mt-4">
              <ActionButton intent="confirm" type="submit" disabled={emailForm.isSubmitting || !emailForm.dirty || guard.locked} title={guard.reason}>
                {emailForm.isSubmitting ? t("settings.updating") : t("settings.updateEmail")}
              </ActionButton>
            </div>
          </form>
        </SettingsSection>
      </Col>
      <Col xs={12} lg={6}>
        {/* ── Password (email/password users only) ─────────────────────────────── */}
        <SettingsSection title={t("settings.changePassword")} subtitle={t("settings.passwordSubtitle")} fill>
          <form onSubmit={passwordForm.handleSubmit} noValidate {...formInUse(passwordForm.dirty)}>
            <Row className="g-3">
              <Col xs={12}>
                <SettingsField form={passwordForm} name="currentPassword" label={t("settings.currentPassword")} type="password" required />
              </Col>
              <Col xs={12} md={6}>
                <SettingsField form={passwordForm} name="newPassword" label={t("settings.newPassword")} type="password" required />
              </Col>
              <Col xs={12} md={6}>
                <SettingsField form={passwordForm} name="confirmPassword" label={t("settings.confirmNewPassword")} type="password" required />
              </Col>
            </Row>
            <div className="d-flex justify-content-end mt-4">
              <ActionButton intent="confirm" type="submit" disabled={passwordForm.isSubmitting || !passwordForm.dirty || guard.locked} title={guard.reason}>
                {passwordForm.isSubmitting ? t("settings.changing") : t("settings.changePassword")}
              </ActionButton>
            </div>
          </form>
        </SettingsSection>
      </Col>
    </Row>
  );
}
