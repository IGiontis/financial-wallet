import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { tellFailure } from "../../../shared/feedback/tellFailure";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { withWaiting } from "../../../shared/hooks/useWorkspaceSetting";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";
import { toISODay } from "../../../shared/utils/dates";
import { deliverFile, onPhone } from "../../../shared/utils/deliverFile";
import { useCategories } from "../../transactions/hooks/useTransactions";

/** Makes the Excel file of the account's data and hands it over. A made file whose share sheet wants a fresh tap waits (`ready`) for it. */
export function useDownload() {
  const { t, i18n } = useTranslation();
  const { currentUser } = useAuth();
  const { baseCurrency } = useCurrencyConverter();
  const { data: categories = [] } = useCategories();
  const [runOnce] = useRunOnce();
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ blob: Blob; name: string }>();

  const make = async (userId: string) => {
    const [{ accountData }, { accountSheets }, { buildXlsx }] = await Promise.all([import("./accountData"), import("./accountSheets"), import("./xlsx")]);
    const data = await accountData(userId);
    // What was changed here with no connection is not in the account yet, and belongs in the file.
    const profile = data.profile && { ...data.profile, workspace: withWaiting(userId, data.profile.workspace) };
    const sheets = accountSheets({ ...data, profile }, { categories, currency: baseCurrency, t, lang: i18n.resolvedLanguage ?? "en" });
    return { blob: buildXlsx(sheets), name: `myfiwallet-${toISODay(new Date())}.xlsx` };
  };

  const download = () =>
    void runOnce(async () => {
      if (!currentUser) return;
      setMaking(true);
      try {
        const file = made ?? (await make(currentUser.uid));
        setMade(file);
        try {
          const how = await deliverFile(file.blob, file.name, t("settings.download.title"), onPhone());
          setMade(undefined);
          if (how === "downloaded") toast.success(t("settings.download.done"));
        } catch {
          // The sheet wants a tap of its own: `made` stays for it.
        }
      } catch (error) {
        tellFailure(t("settings.download.failed"), error);
      } finally {
        setMaking(false);
      }
    });

  return { download, making, ready: !!made && !making };
}
