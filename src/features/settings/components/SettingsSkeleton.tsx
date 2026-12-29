import { useTranslation } from "react-i18next";
import { Col, Row } from "reactstrap";
import { Skeleton, SkeletonControl } from "../../../shared/components/Skeletons";
import type { SettingsTab } from "../settingsTabs";
import { SettingsSection } from "./SettingsSection";

// The settings until the account comes: each card under its own words, its controls as bars. The route loader draws it too
// (`lib/routeSkeletons`), so nothing here may load the page.

/** A labelled field, under the words it will have. */
const field = (label: string, md: number) => (
  <Col key={label} xs={12} md={md}>
    <div className="mb-2" style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
      {label}
    </div>
    <SkeletonControl className="mb-3" />
  </Col>
);

const save = (width: number) => (
  <div className="d-flex justify-content-end mt-4">
    <SkeletonControl width={width} />
  </div>
);

export function SettingsSkeleton({ tab }: { tab: SettingsTab }) {
  const { t } = useTranslation();

  if (tab === "profile")
    return (
      <SettingsSection title={t("settings.profile")} subtitle={t("settings.profileSubtitle")}>
        <div className="d-flex align-items-center gap-3 mb-4" aria-busy>
          <Skeleton circle height={56} width={56} />
          <div>
            <div style={{ fontSize: "var(--fs-lead)" }}>
              <Skeleton width={130} />
            </div>
            <div style={{ fontSize: "var(--fs-text)" }}>
              <Skeleton width={160} />
            </div>
          </div>
        </div>
        <Row className="g-3">
          {field(t("auth.firstName"), 6)}
          {field(t("auth.lastName"), 6)}
          {field(t("auth.username"), 6)}
          {field(t("settings.displayName"), 6)}
          {field(t("settings.age"), 4)}
          {field(t("settings.city"), 4)}
          {field(t("settings.country"), 4)}
        </Row>
        {save(150)}
      </SettingsSection>
    );

  if (tab === "preferences") {
    const cards = [
      { title: "nav.theme", subtitle: "settings.themeSubtitle", lg: 6, height: 44 },
      { title: "settings.colourway", subtitle: "settings.colourwaySubtitle", lg: 12, height: 130 },
      { title: "settings.motion", subtitle: "settings.motionSubtitle", lg: 6, height: 44 },
      { title: "settings.business", subtitle: "settings.businessSubtitle", lg: 6, height: 44 },
      { title: "tour.settingsTitle", subtitle: "tour.settingsSubtitle", lg: 12, height: 38 },
      { title: "settings.notifications", subtitle: "settings.notificationsSubtitle", lg: 12, height: 200 },
    ];
    return (
      <Row className="g-3 mb-3" aria-busy>
        <Col xs={12} lg={6}>
          <SettingsSection title={t("settings.preferences")} subtitle={t("settings.preferencesSubtitle")} fill>
            <Row className="g-3">
              {field(t("settings.currency"), 6)}
              {field(t("settings.language"), 6)}
            </Row>
            {save(180)}
          </SettingsSection>
        </Col>
        {cards.map(({ title, subtitle, lg, height }) => (
          <Col key={title} xs={12} lg={lg}>
            <SettingsSection title={t(title)} subtitle={t(subtitle)} fill>
              <SkeletonControl height={height} />
            </SettingsSection>
          </Col>
        ))}
      </Row>
    );
  }

  // These two need nothing of the account's: only the page's code can be missing.
  const cards =
    tab === "data"
      ? [
          { title: "categories.manageTitle", subtitle: "names.settingsHint", height: 31 },
          { title: "statement.sectionTitle", subtitle: "statement.sectionSubtitle", height: 80 },
          { title: "settings.resetTitle", subtitle: "settings.resetSubtitle", height: 110 },
        ]
      : [
          { title: "settings.accountSecurity", height: 60 },
          { title: "nav.signOut", subtitle: "settings.signOutSubtitle", height: 38 },
          { title: "settings.dangerZone", subtitle: "settings.dangerZoneBody", height: 38 },
        ];
  return (
    <div aria-busy>
      {cards.map(({ title, subtitle, height }) => (
        <SettingsSection key={title} title={t(title)} subtitle={subtitle && t(subtitle)}>
          <SkeletonControl height={height} />
        </SettingsSection>
      ))}
    </div>
  );
}
