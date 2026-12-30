import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { getTransactions } from "../../../firebase/firestore";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";
import { useWorkspaceSetting } from "../../../shared/hooks/useWorkspaceSetting";
import { toISODay } from "../../../shared/utils/dates";
import { deliverFile, onPhone } from "../../../shared/utils/deliverFile";
import { ACCOUNTS_KEY, type MoneyAccount } from "../../accounts/accountsUtils";
import { useCategories } from "../../transactions/hooks/useTransactions";
import { accountDataFile } from "./accountData";
import { transactionsSheet } from "./transactionsSheet";
import { buildXlsx } from "./xlsx";

/** The transactions for a spreadsheet, or everything in one file for keeping. */
export type DownloadKind = "sheet" | "all";

const NO_ACCOUNTS: MoneyAccount[] = [];

/** Makes a file of the account's data and hands it over. A made file whose share sheet wants a fresh tap waits in `ready` for it. */
export function useDownload() {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { baseCurrency } = useCurrencyConverter();
  const [accounts] = useWorkspaceSetting<MoneyAccount[]>(ACCOUNTS_KEY, NO_ACCOUNTS);
  const { data: categories = [] } = useCategories();
  const [runOnce] = useRunOnce();
  const [making, setMaking] = useState<DownloadKind>();
  const [made, setMade] = useState<{ kind: DownloadKind; blob: Blob; name: string }>();

  const make = async (kind: DownloadKind) => {
    const userId = currentUser!.uid;
    const day = toISODay(new Date());
    if (kind === "all") return { kind, blob: await accountDataFile(userId), name: `myfiwallet-data-${day}.json` };
    const { columns, rows } = transactionsSheet(await getTransactions(userId), { categories, accounts, currency: baseCurrency, t });
    return { kind, blob: buildXlsx(t("nav.transactions"), columns, rows), name: `myfiwallet-transactions-${day}.xlsx` };
  };

  const download = (kind: DownloadKind) =>
    void runOnce(async () => {
      if (!currentUser) return;
      setMaking(kind);
      try {
        const file = made?.kind === kind ? made : await make(kind);
        setMade(file);
        try {
          const how = await deliverFile(file.blob, file.name, t("settings.download.title"), onPhone());
          setMade(undefined);
          if (how === "downloaded") toast.success(t("settings.download.done"));
        } catch {
          // The sheet wants a tap of its own: `made` stays for it.
        }
      } catch {
        toast.error(t("settings.download.failed"));
      } finally {
        setMaking(undefined);
      }
    });

  return { download, making, ready: made && !making ? made.kind : undefined };
}
