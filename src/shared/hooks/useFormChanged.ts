import { sameValues } from "../utils/sameValues";

/**
 * «No change, no Save» (`.claude/rules/ui.md`): THE check every edit form makes, for its button and in its save handler.
 * `stored` is what the form opened with, `undefined` for a new record (never «unchanged»); compared by meaning (`sameValues`).
 * `normalize` maps both sides first: pick the saved fields, `asNumber` a typed figure, `asSet` a list whose order means nothing.
 */
export function useFormChanged<T>(stored: T | null | undefined, current: T, normalize?: (value: T) => unknown): { unchanged: boolean; changed: boolean } {
  const unchanged = stored !== undefined && stored !== null && (normalize ? sameValues(normalize(stored), normalize(current)) : sameValues(stored, current));
  return { unchanged, changed: !unchanged };
}
