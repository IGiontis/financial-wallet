import type { Ref, RefObject } from "react";
import { Navbar, Container } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useNavigate } from "react-router-dom";
import { useDataReady } from "../../shared/hooks/useDataReady";
import styles from "./css/Topbar.module.css";
import { FiSettings, FiLogOut, FiMenu, FiSun, FiMoon } from "react-icons/fi";
import { IoChevronDown } from "react-icons/io5";
import { useTheme } from "../../shared/hooks/useTheme";
import { useTranslation } from "react-i18next";
import { MENU_DIVIDER, RowMenu } from "../../shared/components/RowMenu";
import { useBillsNeedingAttention } from "../bills/useBills";
import { useProfile, useSignOut } from "./useProfile";
import { LanguageToggle } from "./LanguageToggle";
import { isDemo } from "../../demo/demoMode";
import { DemoAccountActions, DemoBadge } from "../../demo/DemoChrome";
import demoStyles from "../../demo/css/DemoChrome.module.css";
import { GuidedTourButton } from "../../demo/guidedTour/GuidedTourButton";

interface TopbarProps {
  toggleSidebar: () => void;
  /** ☰, so the layout can hand focus back to it when the drawer is dismissed. */
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  isDrawerOpen: boolean;
  /** Where the page's title is drawn (`TopbarTitle`); not in the demo, whose bar is full. */
  titleRef?: Ref<HTMLDivElement>;
}

export function Topbar({ toggleSidebar, menuButtonRef, isDrawerOpen, titleRef }: TopbarProps) {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { t } = useTranslation();
  const billsDue = useBillsNeedingAttention();
  // The same cached user document the sidebar reads — one read, two places.
  const { displayName, email, initials, loaded } = useProfile();
  const signOut = useSignOut();
  // The account menu — Settings, signing out — opens only once the account's data is here (R51, owner 2026-12-08).
  const ready = useDataReady();
  // Decided as the page loads and fixed while it is open (see `demo/demoMode`).
  const demo = isDemo();

  return (
    // `container={false}`: reactstrap otherwise wraps the bar in a second
    // container-fluid, and its gutter doubled the inset ☰ sits at on a phone.
    // `app-shell`: one frame with the sidebar and the footer (styles/theme.css).
    <Navbar container={false} data-shell className={`app-shell border-bottom ${styles.topbar}`}>
      <Container fluid className={`${styles.topbarContainer} d-flex align-items-center flex-nowrap`}>
        <ActionButton
          intent="link"
          innerRef={menuButtonRef}
          className={`d-lg-none ${styles.iconButton} ${styles.menuButton}`}
          onClick={toggleSidebar}
          aria-expanded={isDrawerOpen}
          aria-controls="app-sidebar"
          aria-label={billsDue ? `${t("nav.menu")} — ${t("bills.dueCount", { count: billsDue })}` : t("nav.menu")}
        >
          <FiMenu aria-hidden />
          {!!billsDue && <span className={styles.menuDot} aria-hidden />}
        </ActionButton>

        {!demo && <div ref={titleRef} className={styles.title} />}

        {/* In the demo, what this is and the tour of it, at the start of the bar. */}
        {demo && (
          <div className={demoStyles.lead}>
            <DemoBadge />
            <GuidedTourButton />
          </div>
        )}

        <div className={styles.rightContent}>
          <ActionButton
            intent="link"
            className={styles.iconButton}
            onClick={toggleTheme}
            aria-label={theme === "dark" ? t("nav.lightMode") : t("nav.darkMode")}
            title={theme === "dark" ? t("nav.lightMode") : t("nav.darkMode")}
          >
            {theme === "dark" ? <FiSun aria-hidden /> : <FiMoon aria-hidden />}
          </ActionButton>

          {/* The two display controls, kept apart: light/dark | language. */}
          <span className={styles.controlDivider} aria-hidden />
          <LanguageToggle />

          {/* A hairline parts the account from the controls. */}
          <span className={`${styles.divider} d-none d-md-block`} aria-hidden />

          {/* The demo's user is no one: in place of their menu, the way to an
              account of your own. */}
          {demo ? (
            <DemoAccountActions />
          ) : (
            <RowMenu
              label={displayName || email || t("nav.settings")}
              disabled={!ready}
              title={ready ? undefined : t("common.loadingData")}
              className={styles.userButton}
              menuClassName={styles.userDropdown}
              header={
                <div className={styles.userInfo}>
                  <div className={`${styles.userAvatar} ${styles.userInfoAvatar}`}>{initials}</div>
                  {displayName && <div className={styles.userInfoName}>{displayName}</div>}
                  <div className={styles.userInfoEmail}>{email}</div>
                </div>
              }
              entries={[
                { label: t("nav.settings"), onSelect: () => navigate("/settings"), icon: <FiSettings size={18} /> },
                MENU_DIVIDER,
                { label: t("nav.signOut"), onSelect: signOut, icon: <FiLogOut size={18} />, danger: true },
              ]}
            >
              <div className={styles.userAvatar}>{initials}</div>
              {/* Only show name once Firestore has loaded — prevents flash */}
              {loaded && displayName && <span className={`${styles.userName} d-none d-md-inline`}>{displayName}</span>}
              <IoChevronDown className={`${styles.userChevron} d-none d-md-inline`} aria-hidden />
            </RowMenu>
          )}
        </div>
      </Container>
    </Navbar>
  );
}
