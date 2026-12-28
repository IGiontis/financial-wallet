import { useCallback, useMemo } from "react";
import { useWorkspaceSetting } from "../../shared/hooks/useWorkspaceSetting";
import { CATEGORY_PRESETS_KEY, cleanPresets, withPreset, type CategoryPreset } from "../../shared/utils/categoryPresets";

const NONE = {};

/** What this user changed on the ready categories, and the way to change it: one write to the user document. */
export function useCategoryPresets() {
  const [stored, setStored] = useWorkspaceSetting<unknown>(CATEGORY_PRESETS_KEY, NONE);
  const presets = useMemo(() => cleanPresets(stored), [stored]);
  const change = useCallback((ids: readonly string[], to: CategoryPreset) => setStored((old: unknown) => withPreset(cleanPresets(old), ids, to)), [setStored]);
  return { presets, change };
}
