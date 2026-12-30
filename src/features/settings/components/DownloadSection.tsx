import { FiDownload } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { ActionList, ActionRow } from "../../../shared/components/ActionList";
import { useDataReady } from "../../../shared/hooks/useDataReady";
import { useDownload } from "../download/useDownload";

/** A copy of the user's data on their device: one Excel file, a sheet for each thing. */
export default function DownloadSection() {
  const { t } = useTranslation();
  const dataReady = useDataReady();
  const { download, making, ready } = useDownload();

  return (
    <>
      <ActionList label={t("settings.download.title")}>
        <ActionRow
          icon="📊"
          label={t("settings.download.all")}
          line={t(ready ? "settings.download.tapAgain" : "settings.download.allLine")}
          onClick={download}
          disabled={!dataReady}
          reason={dataReady ? undefined : t("common.loadingData")}
          busy={making}
          end={<FiDownload size={18} />}
        />
      </ActionList>
      <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", margin: "0.75rem 0 0" }}>{t("settings.download.private")}</p>
    </>
  );
}
