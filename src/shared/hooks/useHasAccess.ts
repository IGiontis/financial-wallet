import { useWorkspaceMissing, useWorkspaceSetting } from "./useWorkspaceSetting";
import { BUSINESS_ON_KEY } from "../../features/business/businessKeys";

// The ONE place the app asks whether a page that not everyone uses is open to this account: the menu, the route and the page
// all ask this hook. The answer is a setting on the user document, read with the rest of the workspace.

/** The pages that can be switched on and off. */
export type Feature = "business";

/** The user-document key that holds each one's switch. */
export const FEATURE_KEYS: Record<Feature, string> = {
  business: BUSINESS_ON_KEY,
};

/** Whether this account has `feature` switched on. Off until it is. */
export function useHasAccess(feature: Feature): boolean {
  const [on] = useWorkspaceSetting<boolean>(FEATURE_KEYS[feature], false);
  return on === true;
}

/**
 * The same, with "not known yet": the user document has not arrived, or its read FAILED, and this device holds no answer. The
 * route waits on it (`usePageLoad`) rather than saying «δεν βρέθηκε» for a page that is on.
 */
export function useAccessState(feature: Feature): "on" | "off" | "unknown" {
  const on = useHasAccess(feature);
  const missing = useWorkspaceMissing(FEATURE_KEYS[feature]);
  if (on) return "on";
  return missing ? "unknown" : "off";
}
