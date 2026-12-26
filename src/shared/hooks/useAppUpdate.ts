import { useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { scheduleUpdateChecks } from "../../lib/updateChecks";
import { reloadOnNewWorker } from "../../lib/applyUpdate";

/**
 * Whether a newer version is waiting, and how to take it. The new worker installs and then stops: taking over a page in the
 * middle of its life breaks it, so nothing moves until `apply` releases it and the page reloads.
 * The only place the service worker is registered: without this hook mounted the app has none.
 */
export function useAppUpdate(): { needRefresh: boolean; apply: () => void } {
  const stopChecks = useRef<(() => void) | undefined>(undefined);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | undefined>();

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, r) {
      setRegistration(r);
    },
  });

  useEffect(() => {
    if (!registration) return;
    // Left in a phone's background, a page is never loaded again and so never asks. This makes a new version turn up anyway.
    stopChecks.current = scheduleUpdateChecks(() => {
      void registration.update().catch(() => {
        // Offline, or the server is having a moment. The next ask will do.
      });
    });
    return () => stopChecks.current?.();
  }, [registration]);

  return {
    needRefresh,
    apply: () => {
      // Arranged before the worker is released, so the handover cannot happen
      // between the two lines.
      reloadOnNewWorker({
        container: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
        reload: () => window.location.reload(),
        setTimer: (fn, ms) => void setTimeout(fn, ms),
      });
      void updateServiceWorker(true);
    },
  };
}
