import { useTranslation } from "react-i18next";
import { useCurrencyConverter } from "../hooks/useCurrencyConverter";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { dateFormat } from "../utils/dates";

/**
 * The strip along the bottom with no connection; it blocks nothing, the app stays usable from what this device holds. With one
 * it says only that a rate did not come.
 */
export function OfflineBanner() {
  const offline = !useOnlineStatus();
  const { t, i18n } = useTranslation();
  // Rates cannot be fetched offline: when the display currency is not the base one, every figure on screen
  // depends on rates this device saved earlier, and the reader must be told.
  const { baseCurrency, displayCurrency, ratesAsOf, ratesMissing } = useCurrencyConverter();
  const rateNote = ratesMissing
    ? t("common.noRate", { chosen: ratesMissing, shown: baseCurrency })
    : offline && ratesAsOf && baseCurrency !== displayCurrency
      ? t("common.offlineRates", { date: dateFormat("dayShort", i18n.resolvedLanguage ?? "en").format(ratesAsOf) })
      : undefined;
  if (!offline && !rateNote) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 2000,
        background: "var(--color-tooltip-bg)",
        color: "var(--color-tooltip-text)",
        textAlign: "center",
        fontSize: "var(--fs-text)",
        fontWeight: 500,
        padding: "8px 16px",
        paddingBottom: "calc(8px + env(safe-area-inset-bottom))",
        boxShadow: "0 -2px 12px color-mix(in srgb, var(--shadow-ink) 20%, transparent)",
      }}
    >
      {offline && <>📡 {t("common.offline")}</>}
      {rateNote && <div style={{ opacity: 0.85, fontWeight: 400 }}>{rateNote}</div>}
    </div>
  );
}
