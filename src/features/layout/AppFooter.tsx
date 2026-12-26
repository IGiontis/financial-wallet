import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LegalLinks } from "../legal/LegalLinks";
import styles from "./css/AppFooter.module.css";

/**
 * The foot of every page: the app's icon and name, who made it, and the legal lines (LegalLinks). Low on purpose, with no
 * list of pages. Its right end stays free for the floating «+» (AddFab), which would otherwise sit on its last line.
 */
export function AppFooter() {
  const { t } = useTranslation();

  return (
    // `app-shell`: the same frame as the sidebar and the top bar (styles/theme.css).
    <footer data-shell className={`app-shell ${styles.footer}`}>
      <Link to="/" className={styles.brand} aria-label={t("nav.goHome")}>
        <img src="/icon-192.png" alt="" width={28} height={28} className={styles.logo} />
        <span className={styles.name}>MyFiWallet</span>
      </Link>
      <p className={styles.copyright}>
        © {new Date().getFullYear()}{" "}
        <a href="https://igiontisportfolio.netlify.app/#home" target="_blank" rel="noopener noreferrer" className={styles.link}>
          Ilias Giontis
        </a>{" "}
        · MyFiWallet. {t("common.allRightsReserved")}
      </p>
      <div className={styles.legal}>
        <LegalLinks />
      </div>
    </footer>
  );
}

export default AppFooter;
