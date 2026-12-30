import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Row, Col, Card, CardBody } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useAuth } from "../../../shared/hooks/useAuth";
import { getUser } from "../../../firebase/firestore";
import { SettingsSection } from "../components/SettingsSection";
import { SettingsSkeleton } from "../components/SettingsSkeleton";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { isGoogleUser } from "../../../firebase/auth";
import { exchangeRateKeys } from "../../../shared/hooks/useCurrencyConverter";
import type { User } from "../../../shared/types/IndexTypes";
import { useQuery } from "@tanstack/react-query";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { usePageLoad } from "../../../shared/hooks/usePageLoad";
import { useDataReady } from "../../../shared/hooks/useDataReady";
import { useTranslation } from "react-i18next";
import { PageShell } from "../../../shared/components/PageShell";
import { useSignOut } from "../../layout/useProfile";
import { PageTabs } from "../../../shared/components/PageTabs";
import { PageHeader } from "../../../shared/components/PageHeader";
import { pageTabIds } from "../../../shared/utils/pageTabIds";
import { DEFAULT_SETTINGS_TAB, isSettingsTab, SETTINGS_TABS, SETTINGS_TABS_BASE, settingsTabPath } from "../settingsTabs";
import { FiLogOut } from "react-icons/fi";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { isDemo } from "../../../demo/demoMode";
import { DemoAccountNote } from "../../../demo/DemoChrome";
import { DataTab } from "../components/DataTab";
import { DeleteAccountDialog } from "../components/DeleteAccountDialog";
import { PreferencesTab } from "../components/PreferencesTab";
import { ProfileCard } from "../components/ProfileCard";
import { SignInCards } from "../components/SignInCards";
import { usePreferencesForm, useProfileForm } from "../useProfileForms";
import { useSignInForms } from "../useSignInForms";

export function SettingsPage() {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const googleUser = isGoogleUser();
  const { t } = useTranslation();
  const signOut = useSignOut();
  // Which tab the address names; anything else is sent to Profile below.
  const { tab: tabParam } = useParams();
  const tab = isSettingsTab(tabParam) ? tabParam : null;

  const [userData, setUserData] = useState<User | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // The user document, read afresh on opening through the shared query (`exchangeRateKeys.user`), so a failed read is retried
  // (`installQueryAutoRetry`). One that never answers holds the skeleton for a few seconds only (`usePageLoad`): then Profile
  // and Preferences say so and take a copy already on the device; the other tabs need none of it.
  const uid = currentUser?.uid ?? "";
  const userQuery = useQuery({ queryKey: exchangeRateKeys.user(uid), queryFn: () => getUser(uid), enabled: !!uid, staleTime: 0 });
  const userLoad = usePageLoad(loadingUser);
  // Taken once, while rendering (React's «adjust state on a change» pattern):
  // after that the page's own copy is what its forms compare with and save.
  if (loadingUser && userQuery.data !== undefined && (userQuery.isFetchedAfterMount || userLoad === "waiting")) {
    setUserData(userQuery.data);
    setLoadingUser(false);
  }

  // Held here, not in the tabs: what is typed stays while another tab is open.
  const profileForm = useProfileForm({ uid, userData, setUserData });
  const prefsForm = usePreferencesForm({ uid, userData, setUserData });
  const signInForms = useSignInForms();

  const deleteGuard = useOfflineGuard("delete");
  // Not before the account's data has come.
  const dataReady = useDataReady();

  // /settings/anything-else lands on Profile rather than on an empty page.
  if (!tab) return <Navigate to={settingsTabPath(DEFAULT_SETTINGS_TAB)} replace />;

  // The title and the tabs draw at once, while the account is still loading:
  // the tab you asked for is already known, and only its cards wait.
  const header = (
    <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")}>
      {/* Each tab its own address (/settings/<id>): «back» steps back through them, a link opens any one. */}
      <PageTabs
        base={SETTINGS_TABS_BASE}
        label={t("settings.title")}
        tabs={SETTINGS_TABS.map(({ id, labelKey, icon }) => ({ id, label: t(labelKey), icon }))}
        value={tab}
        onChange={(next) => {
          if (next !== tab) navigate(settingsTabPath(next));
        }}
      />
    </PageHeader>
  );
  const tabIds = pageTabIds(SETTINGS_TABS_BASE, tab);
  const panelProps = { id: tabIds.panel, role: "tabpanel", "aria-labelledby": tabIds.tab } as const;

  if (userLoad === "waiting" && (tab === "profile" || tab === "preferences")) {
    return (
      <PageShell>
        {header}
        <div {...panelProps}>
          <PageWaiting />
        </div>
      </PageShell>
    );
  }
  // «Δεδομένα» and «Λογαριασμός» show nothing of the account: they wait for nothing.
  if (userLoad === "loading" && (tab === "profile" || tab === "preferences")) {
    return (
      <PageShell>
        {header}
        <div {...panelProps}>
          <SettingsSkeleton tab={tab} />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      {header}

      <div {...panelProps}>
        {tab === "profile" && <ProfileCard form={profileForm} userData={userData} googleUser={googleUser} />}
        {tab === "preferences" && <PreferencesTab form={prefsForm} userData={userData} />}
        {tab === "data" && <DataTab />}

        {/* The demo's account has no Firebase behind it: its email, password, signing out and deleting would only be refused
           (`firebase/auth`). One card says so and leads to a real one. */}
        {tab === "account" && isDemo() && <DemoAccountNote />}

        {tab === "account" && !isDemo() && (
          <>
            {googleUser ? (
              <SettingsSection title={t("settings.accountSecurity")} subtitle={t("settings.googleSecuritySubtitle")}>
                <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", margin: 0 }}>
                  {t("settings.googleSecurityBody")}
                </p>
              </SettingsSection>
            ) : (
              <SignInCards {...signInForms} />
            )}

            <Row className="g-3 mb-3">
              <Col xs={12} lg={6}>
                {/* ── Sign out ──────────────────────────────────────────────── */}
                <SettingsSection title={t("nav.signOut")} subtitle={t("settings.signOutSubtitle")} fill>
                  <ActionButton intent="secondary" onClick={signOut} className="d-inline-flex align-items-center gap-2">
                    <FiLogOut size={16} aria-hidden />
                    {t("nav.signOut")}
                  </ActionButton>
                </SettingsSection>
              </Col>
              <Col xs={12} lg={6}>
                {/* ── Danger zone ───────────────────────────────────────────── */}
                <Card style={{ border: "0.5px solid var(--bs-danger)", borderRadius: "var(--radius-card)", boxShadow: "none", marginBottom: 0, height: "100%" }}>
                  <CardBody style={{ padding: "1.5rem" }}>
                    <p style={{ fontWeight: 500, fontSize: "var(--fs-lead)", margin: "0 0 4px", color: "var(--bs-danger)" }}>{t("settings.dangerZone")}</p>
                    <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", margin: "0 0 1rem" }}>
                      {t("settings.dangerZoneBody")}
                    </p>
                    <DeleteButton opensConfirm label={t("settings.deleteAccount")} onClick={() => setShowDeleteModal(true)} disabled={deleteGuard.locked || !dataReady} title={dataReady ? deleteGuard.reason : t("common.loadingData")} />
                  </CardBody>
                </Card>
              </Col>
            </Row>
          </>
        )}
      </div>

      <DeleteAccountDialog isOpen={showDeleteModal} uid={uid} googleUser={googleUser} onClose={() => setShowDeleteModal(false)} />
    </PageShell>
  );
}
