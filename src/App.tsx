import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";
import { CookieBanner } from "./features/legal/CookieBanner";
import { ToastContainer } from "react-toastify";
import { lazy, Suspense, useEffect } from "react";
import "react-toastify/dist/ReactToastify.css";
import { queryClient } from "./lib/queryClient";
import { router } from "./lib/router";
import { AuthProvider } from "./context/AuthContext";
import { useAuth } from "./shared/hooks/useAuth";
import { LanguageSync } from "./features/layout/LanguageSync";
import { ThemeProvider } from "./context/ThemeContext";
import { seedDefaultCategories } from "./firebase/seedCategories";
import { OfflineBanner } from "./shared/components/OfflineBanner";
import { UpdatePrompt } from "./shared/components/UpdatePrompt";
import { installKeyboardRoom } from "./shared/utils/keyboardRoom";
import { installModalMotion } from "./shared/components/modalMotion";
import { installDialogClickGuard } from "./shared/components/dialogClickGuard";
import { installMotionEffects } from "./shared/hooks/useMotionEffects";
import { installToastDefaults, TOAST_CONTAINER } from "./lib/toastDefaults";

// Before the first dialog or toast: every dialog fades and rises the same way,
// and errors and warnings stay longer than the rest (see each for why).
installModalMotion();
// The second click of a double-click on a dialog never reaches the row under it.
installDialogClickGuard();
installToastDefaults();
installKeyboardRoom();
// «Κινούμενα εφέ» from this device, before the first frame (Settings).
installMotionEffects();

// Devtools are a development-only aid — lazily imported so the bundle Vite ships
// to users never contains them.
const ReactQueryDevtools = import.meta.env.DEV
  ? lazy(() => import("@tanstack/react-query-devtools").then((m) => ({ default: m.ReactQueryDevtools })))
  : null;

// ─── Seeds default categories once the user is authenticated ────────────────
// Gated on auth so anonymous visitors never trigger Firestore reads/writes.
function CategorySeeder() {
  const { currentUser } = useAuth();
  useEffect(() => {
    if (currentUser) seedDefaultCategories();
  }, [currentUser]);
  return null;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <CategorySeeder />
          <LanguageSync />
          <RouterProvider router={router} />
          <OfflineBanner />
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
