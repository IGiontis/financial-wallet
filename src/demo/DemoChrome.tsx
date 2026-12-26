import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../shared/buttons";
import { FiArrowLeft, FiChevronDown, FiLogIn, FiPlay, FiUserPlus } from "react-icons/fi";
import { isKnownDevice } from "../lib/sessionHint";
import { useNarrowScreen } from "../shared/hooks/useNarrowScreen";
import { MENU_DIVIDER, RowMenu } from "../shared/components/RowMenu";
import { useGuidedTour } from "./guidedTour/useGuidedTour";
import { openAuthDialog, useAuthDialogMode } from "./authDialog";
import styles from "./css/DemoChrome.module.css";

// The caller checks `isDemo()`; nothing here reads or writes anything. A phone's top bar has no room for the chip,
// the tour's button and two account buttons: there the chip opens a menu and only «Εγγραφή» stays at the end.

const DemoAuthDialog = lazy(() => import("./DemoAuthDialog"));

/**
 * «DEMO», at the start of the top bar; on a phone it is a menu. Upper case on purpose: a badge, not a word in a
 * sentence. Its meaning is in the hover title and read out too, since a screen reader never sees a title.
 */
export function DemoBadge() {
  const { t } = useTranslation();
  const narrow = useNarrowScreen();
  const meaning = t("demoMode.badgeTitle");
  if (narrow) return <DemoMenu />;
  return (
    <span className={styles.chip} title={meaning} data-demo="badge">
      DEMO
      <span className="visually-hidden"> — {meaning}</span>
    </span>
  );
}

/** The phone's «DEMO ▾»: everything the demo offers, in one place. */
function DemoMenu() {
  const { t } = useTranslation();
  const { start, running, hint } = useGuidedTour(true);
  const meaning = t("demoMode.badgeTitle");
  return (
    <RowMenu
      label={`DEMO — ${t("demoMode.menuLabel")}`}
      className={`${styles.chip} ${styles.chipMenu} ${hint ? styles.hint : ""}`}
      menuClassName={styles.menu}
      header={<p className={styles.menuNote}>{meaning}</p>}
      entries={[
        { label: t("guidedTour.button"), onSelect: () => void start(), disabled: running, icon: <FiPlay size={16} aria-hidden /> },
        MENU_DIVIDER,
        { label: t("demoMode.signIn"), onSelect: () => openAuthDialog("login"), icon: <FiLogIn size={16} aria-hidden /> },
        { label: t("demoMode.createAccount"), onSelect: () => openAuthDialog("register"), icon: <FiUserPlus size={16} aria-hidden /> },
      ]}
    >
      <span data-demo="badge">DEMO</span>
      <FiChevronDown className={styles.chevron} aria-hidden />
    </RowMenu>
  );
}

/** The sign-in dialog's one host, drawn with the account buttons, which the demo's top bar always has. Fetched on first open. */
function DemoAuthDialogHost() {
  const mode = useAuthDialogMode();
  if (!mode) return null;
  return (
    <Suspense fallback={null}>
      <DemoAuthDialog mode={mode} />
    </Suspense>
  );
}

/**
 * «Σύνδεση» and «Δημιουργία λογαριασμού» where the account menu would be. The long word shortens below 768px; on a
 * phone only «Εγγραφή» stays (signing in is in the chip's menu). Each keeps its full name for a screen reader.
 */
export function DemoAccountActions() {
  const { t } = useTranslation();
  const narrow = useNarrowScreen();
  return (
    <div className={styles.actions} data-demo="account-actions">
      {!narrow && (
        <ActionButton intent="accent" className={styles.action} onClick={() => openAuthDialog("login")} title={t("demoMode.signIn")}>
          <FiLogIn className={styles.icon} aria-hidden />
          <span>{t("demoMode.signIn")}</span>
        </ActionButton>
      )}
      <ActionButton intent="confirm" className={styles.action} onClick={() => openAuthDialog("register")} title={t("demoMode.createAccount")}>
        <FiUserPlus className={styles.icon} aria-hidden />
        <span className={styles.longLabel}>{t("demoMode.createAccount")}</span>
        <span className={styles.shortLabel} aria-hidden>
          {t("demoMode.createAccountShort")}
        </span>
      </ActionButton>
      <DemoAuthDialogHost />
    </div>
  );
}

/** In Settings, in place of what only a real account has (email, password, sign-out, deletion): why, and the way to one. */
export function DemoAccountNote() {
  const { t } = useTranslation();
  return (
    <section className={styles.note} aria-labelledby="demo-account-note" data-demo="account-note">
      <h2 id="demo-account-note" className={styles.noteTitle}>
        {t("demoMode.noteTitle")}
      </h2>
      <p className={styles.noteBody}>{t("demoMode.noteBody")}</p>
      <ActionButton intent="confirm" className="d-inline-flex align-items-center gap-2" onClick={() => openAuthDialog("register")}>
        <FiUserPlus aria-hidden />
        {t("demoMode.createAccount")}
      </ActionButton>
    </section>
  );
}

/**
 * «← Πίσω στο demo» under the sign-in and sign-up pages, only on a device that opens on the demo (never signed in, or
 * signed out on purpose). A full page load, since the demo is decided as a page opens (see `demoMode`).
 */
export function BackToDemoLink() {
  const { t } = useTranslation();
  if (isKnownDevice()) return null;
  return (
    <div className="text-center mt-3">
      <a
        href="/"
        className={styles.backLink}
        data-demo="back-link"
        onClick={(event) => {
          event.preventDefault();
          window.location.assign("/");
        }}
      >
        <FiArrowLeft aria-hidden />
        {t("demoMode.backToDemo")}
      </a>
    </div>
  );
}
