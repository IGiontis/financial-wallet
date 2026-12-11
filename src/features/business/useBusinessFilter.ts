import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import type { Business } from "../../shared/types/IndexTypes";

/**
 * Which business a page shows — `?business=<id>` (an opaque id), absent (or no
 * longer there) = all of them. Replaced in the address, not pushed. Shared by
 * «Δουλειά» and the business statement, so the two pick the same way.
 */
export function useBusinessFilter(businesses: readonly Business[]): [string | undefined, (id: string | undefined) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get("business") ?? undefined;
  const id = asked && businesses.some((b) => b.id === asked) ? asked : undefined;
  const choose = useCallback(
    (next: string | undefined) =>
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next) p.set("business", next);
          else p.delete("business");
          return p;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [id, choose];
}
