import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiFileText } from "react-icons/fi";

/**
 * The printable record of a period — a page of its own now (`/statement`,
 * R17), which comes back here with «‹ Πίσω».
 *
 * Worth being plain about what this is not: a statement is a document to read,
 * hand over or file, and there is no way to load one back in. It is not a
 * backup, and the line below says so rather than letting the presence of an
 * export button imply a safety net that isn't there.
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
