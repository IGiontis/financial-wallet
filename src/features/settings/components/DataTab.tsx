import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import DownloadSection from "./DownloadSection";
import ResetDataSection from "./ResetDataSection";
import { SettingsSection } from "./SettingsSection";
import StatementSection from "./StatementSection";

/** Settings › Data. One column, because its order is the point: the copies of the records come before the button that clears them. */
export function DataTab() {
  const { t } = useTranslation();

  return (
    <>
      {/* ── Categories: managed on their own page, with the payees ──────────── */}
      {/* One place for them (item 85): «Δικαιούχοι & κατηγορίες», its own
          entry in the menu. Here only the way there. */}
      <SettingsSection title={t("categories.manageTitle")} subtitle={t("names.settingsHint")}>
        <Link to="/names/categories" className="btn btn-outline-secondary btn-sm">
          {t("names.settingsLink")} ›
        </Link>
      </SettingsSection>

      {/* ── Statement ───────────────────────────────────────────────────────── */}
      {/* Deliberately just above "start over": a copy of the records comes before the button that clears them. */}
      <SettingsSection title={t("statement.sectionTitle")} subtitle={t("statement.sectionSubtitle")}>
        <StatementSection />
      </SettingsSection>

      {/* ── The data as files ───────────────────────────────────────────────── */}
      <SettingsSection title={t("settings.download.title")} subtitle={t("settings.download.subtitle")}>
        <DownloadSection />
      </SettingsSection>

      {/* ── Start over ──────────────────────────────────────────────────────── */}
      <SettingsSection title={t("settings.resetTitle")} subtitle={t("settings.resetSubtitle")}>
        <ResetDataSection />
      </SettingsSection>
    </>
  );
}
