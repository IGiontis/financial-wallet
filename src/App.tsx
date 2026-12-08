import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";
import { CookieBanner } from "./features/legal/CookieBanner";
import { ToastContainer } from "react-toastify";
import { lazy, Suspense, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { getUser } from "./firebase/firestore";
import { exchangeRateKeys } from "./shared/hooks/useCurrencyConverter";
import "react-toastify/dist/ReactToastify.css";
import { queryClient } from "./lib/queryClient";
import { router } from "./lib/router";
import { AuthProvider } from "./context/AuthContext";
import { useAuth } from "./shared/hooks/useAuth";
import { ThemeProvider } from "./context/ThemeContext";
import { seedDefaultCategories } from "./firebase/seedCategories";
import { useOnlineStatus } from "./shared/hooks/useOnlineStatus";
import { useCurrencyConverter } from "./shared/hooks/useCurrencyConverter";
import { UpdatePrompt } from "./shared/components/UpdatePrompt";
import { installModalMotion } from "./shared/components/modalMotion";
import { installDialogClickGuard } from "./shared/components/dialogClickGuard";
import { installMotionEffects } from "./shared/hooks/useMotionEffects";
import { installToastDefaults, TOAST_CONTAINER } from "./lib/toastDefaults";
import { dateFormat } from "./shared/utils/dates";

// Before the first dialog or toast: every dialog fades and rises the same way,
// and errors and warnings stay longer than the rest (see each for why).
installModalMotion();
// The second click of a double-click on a dialog never reaches the row under it.
installDialogClickGuard();
installToastDefaults();
// «Κινούμενα εφέ» from this device, before the first frame (Settings).
installMotionEffects();

// Devtools are a development-only aid — lazily imported so the bundle Vite ships
// to users never contains them.
const ReactQueryDevtools = import.meta.env.DEV
  ? lazy(() => import("@tanstack/react-query-devtools").then((m) => ({ default: m.ReactQueryDevtools })))
  : null;

// ─── Offline banner ─────────────────────────────────────────────────────────
// Non-blocking: the app stays usable (cached data, PWA) while we show a slim
// bar. This replaces the old full-screen block that broke the offline promise.
function OfflineBanner() {
  const { t, i18n } = useTranslation();
  // Rates cannot be fetched with no connection. Where the display currency is
  // the base one that changes nothing; where it is not, every figure on screen
  // depends on numbers this device saved earlier — which the reader is entitled
  // to know before planning against them.
  const { baseCurrency, displayCurrency, ratesAsOf, ratesMissing } = useCurrencyConverter();
  const converting = baseCurrency !== displayCurrency;
  const rateNote = !converting
    ? undefined
    : ratesMissing
      ? t("common.offlineNoRates")
      : ratesAsOf
        ? t("common.offlineRates", { date: dateFormat("dayShort", i18n.resolvedLanguage ?? "en").format(ratesAsOf) })
        : undefined;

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
      📡 {t("common.offline")}
      {rateNote && <div style={{ opacity: 0.85, fontWeight: 400 }}>{rateNote}</div>}
    </div>
  );
}

// ─── Seeds default categories once the user is authenticated ────────────────
// Gated on auth so anonymous visitors never trigger Firestore reads/writes.
function CategorySeeder() {
  const { currentUser } = useAuth();
  useEffect(() => {
    if (currentUser) seedDefaultCategories();
  }, [currentUser]);
  return null;
}

// ─── Applies the language saved on the user's account ───────────────────────
// Keeps the choice consistent across devices; localStorage still wins for the
// very first paint, so there's no flash of the wrong language.
function LanguageSync() {
  const { currentUser } = useAuth();
  const { i18n } = useTranslation();
  const { data: user } = useQuery({
    queryKey: exchangeRateKeys.user(currentUser?.uid ?? ""),
    queryFn: () => getUser(currentUser!.uid),
    enabled: !!currentUser?.uid,
  });

  useEffect(() => {
    // Older accounts were created with "en-US"; the app's languages are "en" and
    // "el", so compare the language part — otherwise every load re-applies it.
    const locale = user?.locale?.split("-")[0];
    if (locale && locale !== i18n.resolvedLanguage) {
      i18n.changeLanguage(locale);
    }
  }, [user?.locale, i18n]);

  return null;
}

export function App() {
  const isOnline = useOnlineStatus();

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <CategorySeeder />
          <LanguageSync />
          <RouterProvider router={router} />
          {!isOnline && <OfflineBanner />}
          {/* Mounted always: the hook inside it is what registers the service
              worker, and it draws nothing until there is a version waiting. */}
          <UpdatePrompt />
          <CookieBanner />
          <ToastContainer {...TOAST_CONTAINER} />
          {ReactQueryDevtools && (
            <Suspense fallback={null}>
              {/* Bottom left: the bottom right is the «+» of a quick expense. */}
              <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
            </Suspense>
          )}
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
