import { useContext, useEffect, useState } from "react";
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from "react-router-dom";

/**
 * The record a link asked this page to open — `<Link to="/bills" state={{ bill: id }}>` — in the route's state, not the
 * address. Taken once: coming back to the page, or loading it again, opens nothing. The contexts, not the hooks, which
 * throw outside a router (a page's own tests).
 */
export function useArrivedId(kind: string): [id: string | undefined, done: () => void] {
  const location = (useContext(UNSAFE_LocationContext) as { location?: { pathname: string; search: string; state: unknown } } | null)?.location;
  const navigator = useContext(UNSAFE_NavigationContext)?.navigator;
  const asked = (location?.state as Record<string, unknown> | null | undefined)?.[kind];
  const [seen, setSeen] = useState(asked);
  const [id, setId] = useState(typeof asked === "string" ? asked : undefined);
  // Asked again with the page already open: a link on it, or in a dialog over it.
  if (asked !== seen) {
    setSeen(asked);
    if (typeof asked === "string") setId(asked);
  }

  // A moment later: the page may write its open tab in the address as it arrives, and that must stay.
  useEffect(() => {
    if (!asked || !location) return;
    const spent = setTimeout(() => navigator?.replace({ pathname: location.pathname, search: location.search }, null));
    return () => clearTimeout(spent);
  }, [asked, location, navigator]);

  return [id, () => setId(undefined)];
}
