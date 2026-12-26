/**
 * Loads the page again once the new worker is in charge. The plugin's own reload on `controlling` skips the visit that
 * installed the worker (`isUpdate` is false throughout it), which would run on with old code over a swapped cache.
 */
export interface ApplyUpdateDeps {
  /** `navigator.serviceWorker`, or nothing on a browser without one. */
  container?: Pick<ServiceWorkerContainer, "addEventListener">;
  reload: () => void;
  setTimer: (fn: () => void, ms: number) => void;
  /** How long to wait for the handover before reloading anyway. */
  fallbackMs?: number;
}

export function reloadOnNewWorker({ container, reload, setTimer, fallbackMs = 3000 }: ApplyUpdateDeps): void {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    reload();
  };

  container?.addEventListener("controllerchange", go, { once: true });

  // If the handover never comes (the worker was already gone), reload regardless: the new build is on the server either way.
  setTimer(go, fallbackMs);
}
