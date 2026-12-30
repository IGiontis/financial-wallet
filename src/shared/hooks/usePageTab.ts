import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router-dom";

// The tab of a page with state tabs is kept in the address and nowhere else (`?tab=month`): a refresh, «back» and a kept link
// land on it, and coming in from the menu opens the first.

/** The tab a page opens on: the address's, else the first. For who cannot wait for the page (the route loader). */
export function openPageTab<T extends string>(asked: string | null, tabs: readonly T[]): T {
  return tabs.find((tab) => tab === asked) ?? tabs[0];
}

/** `[tab, choose]` for a page's state tabs; it opens on the first of `tabs`. */
export function usePageTab<T extends string>(tabs: readonly T[]): [T, (tab: T) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab = openPageTab(asked, tabs);

  // Replacing, not pushing: «back» leaves the page rather than stepping through every tab looked at.
  const choose = useCallback(
    (next: T) =>
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set("tab", next);
          return p;
        },
        { replace: true },
      ),
    [setParams],
  );

  useEffect(() => {
    if (asked !== tab) choose(tab);
  }, [asked, choose, tab]);

  return [tab, choose];
}
