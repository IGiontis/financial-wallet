import { useContext, useSyncExternalStore } from "react";
import { matchPath, useLocation, UNSAFE_DataRouterContext, type Location } from "react-router-dom";

/**
 * The address being opened while its page is still on its way, or null. The router navigates inside a transition, so
 * `useLocation()` still names the old page; its own state has moved on at once and is read here outside the transition
 * (`useSyncExternalStore` updates are never deferred). Different, and a page is pending.
 */
export function usePendingLocation(): Location | null {
  const shown = useLocation();
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  const target = useSyncExternalStore(
    router ? router.subscribe : noSubscribe,
    () => router?.state.location ?? shown,
  );
  return target.key !== shown.key ? target : null;
}

function noSubscribe() {
  return () => {};
}

/** The path the menu should mark as current: the one being opened, as soon as it is tapped. */
export function useShownPathname(): string {
  const { pathname } = useLocation();
  return usePendingLocation()?.pathname ?? pathname;
}

/** Whether `pathname` is on the page a menu link `to` points at (NavLink's own rule). */
export function linkMatches(to: string, pathname: string, end: boolean): boolean {
  return matchPath({ path: to, end }, pathname) !== null;
}
