import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiFileText } from "react-icons/fi";

/**
 * The way to the printable record of a period (`/statement`). Not a backup: there is no way to load one back in, and the
 * line below says so.
 */
export default function StatementSection() {
  const { t } = useTranslation();

  return (
    <>
      <Link to="/statement" className="btn btn-outline-secondary">
        <FiFileText size={16} className="me-2" aria-hidden />
        {t("statement.open")}
      </Link>
      <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", margin: "0.75rem 0 0" }}>{t("statement.notABackup")}</p>
    </>
  );
}
