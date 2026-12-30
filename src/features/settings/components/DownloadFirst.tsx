import { useTranslation } from "react-i18next";
import { FiDownload } from "react-icons/fi";
import { ActionButton } from "../../../shared/buttons";
import { useDownload } from "../download/useDownload";

/** Before everything is deleted: the whole of it in one file, from inside the dialog that asks. */
export default function DownloadFirst() {
  const { t } = useTranslation();
  const { download, making, ready } = useDownload();
  return (
    <p className="mb-3">
      <ActionButton intent="link" size="sm" className="p-0 text-decoration-none text-start" onClick={() => download("all")} disabled={!!making} aria-busy={!!making || undefined}>
        <FiDownload size={14} className="me-1" aria-hidden />
        {t(ready ? "settings.download.tapAgain" : "settings.download.first")}
      </ActionButton>
    </p>
  );
}
