import { FiDownload } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { ActionList, ActionRow } from "../../../shared/components/ActionList";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useCachedData } from "../../../shared/hooks/useCachedList";
import { useDataReady } from "../../../shared/hooks/useDataReady";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { transactionKeys } from "../../transactions/hooks/useTransactions";
import { oneRowPerMove } from "../../transactions/transfers";
import { useDownload } from "../download/useDownload";

/** A copy of the user's data on their device: the transactions for a spreadsheet, and everything in one file. */
export default function DownloadSection() {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const dataReady = useDataReady();
  const { download, making, ready } = useDownload();
  // As held, never read for the count alone.
  const transactions = useCachedData<Transaction[]>(transactionKeys.all(currentUser?.uid ?? ""));
  const count = transactions && oneRowPerMove(transactions).length;
  const waiting = dataReady ? undefined : t("common.loadingData");
  const arrow = <FiDownload size={18} />;

  return (
    <>
      <ActionList label={t("settings.download.title")}>
        <ActionRow
          icon="📊"
          label={t("settings.download.sheet")}
          line={ready === "sheet" ? t("settings.download.tapAgain") : count === undefined ? t("settings.download.sheetLine") : t("settings.download.sheetCount", { count })}
          onClick={() => download("sheet")}
          disabled={!dataReady || count === 0 || making === "all"}
          reason={waiting ?? (count === 0 ? t("settings.download.sheetNone") : undefined)}
          busy={making === "sheet"}
          end={arrow}
        />
        <ActionRow
          icon="🗂️"
          label={t("settings.download.all")}
          line={ready === "all" ? t("settings.download.tapAgain") : t("settings.download.allLine")}
          onClick={() => download("all")}
          disabled={!dataReady || making === "sheet"}
          reason={waiting}
          busy={making === "all"}
          end={arrow}
        />
      </ActionList>
      <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", margin: "0.75rem 0 0" }}>{t("settings.download.private")}</p>
    </>
  );
}
