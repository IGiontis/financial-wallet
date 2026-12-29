import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router-dom";

// The tab of a page with state tabs is kept in the address (`?tab=month`), so a refresh, «back» and a kept link land on it,
// and on the device (`storageKey`), for coming back from the menu. The address wins: it is what was just asked for.

/** What this device keeps under `key`; undefined when nothing, or nothing readable, is there. */
export function readStored(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function store(key: string, tab: string) {
  try {
    localStorage.setItem(key, JSON.stringify(tab));
  } catch {
    // A private window or a full disk: the address still carries it.
  }
}

/** The tab a page opens on: the address's, else the one last chosen here, else `first`. For who cannot wait for the page (the route loader). */
export function openPageTab<T extends string>(asked: string | null, tabs: readonly T[], first: T, storageKey: string): T {
  const isTab = (value: unknown): value is T => typeof value === "string" && (tabs as readonly string[]).includes(value);
  if (isTab(asked)) return asked;
  const stored = readStored(storageKey);
  return isTab(stored) ? stored : first;
}

/** `[tab, choose]` for a page's state tabs. `first` is the one a first visit opens on; `storageKey` holds the last chosen, as JSON. */
export function usePageTab<T extends string>(tabs: readonly T[], first: T, storageKey: string): [T, (tab: T) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab = openPageTab(asked, tabs, first, storageKey);

  // Replacing, not pushing: «back» leaves the page rather than stepping through every tab looked at.
  useEffect(() => {
    store(storageKey, tab);
    if (asked !== tab) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", tab);
          return next;
        },
        { replace: true },
      );
    }
  }, [asked, storageKey, setParams, tab]);

  const choose = useCallback(
    (next: T) => {
      store(storageKey, next);
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set("tab", next);
          return p;
        },
        { replace: true },
      );
    },
    [storageKey, setParams],
  );

  return [tab, choose];
}
