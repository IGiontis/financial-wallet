import { useEffect, useState } from "react";

/** Bootstrap's `sm` boundary: below this, a phone held in one hand. */
export const NARROW_QUERY = "(max-width: 575.98px)";

/** True on a screen too narrow for a menu or calendar anchored to its field: there it becomes a sheet instead. */
export function useNarrowScreen(query: string = NARROW_QUERY): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);

  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setNarrow(media.matches);

    // On mount as well as on change: the width can differ from what the initial render saw, and a listener alone would keep the
    // stale answer until the next resize.
    sync();
    media.addEventListener("change", sync);
    // Rotation is the case that matters, and not every engine fires the media
    // query listener for it — resize always arrives.
    window.addEventListener("resize", sync);

    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("resize", sync);
    };
  }, [query]);

  return narrow;
}

export default useNarrowScreen;
