import { useWorkspaceMissing, useWorkspaceSetting } from "./useWorkspaceSetting";
import { BUSINESS_ON_KEY } from "../../features/business/businessKeys";

// ─── Who may open what ────────────────────────────────────────────────────────
//
// The ONE place the app asks whether a page that not everyone uses is open to
// this account. Today the answer is the user's own choice, a setting on the
// user document (Settings → «Σελίδα Δουλειά»), read with the rest of the
// workspace — no read of its own. Later tiers plug in here, and nowhere else:
// the menu, the route and the page all ask this hook.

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
 * The same, with "not known yet": the user document has not arrived and this
 * device holds no answer. A route waits on it rather than turning a page that
 * is on away during the first moment of a cold start.
 *
 * A read that FAILED is not an answer either (R14): it used to count as "off",
 * and a page switched on said «δεν βρέθηκε» until the app was opened again.
 * Now the route keeps waiting (`usePageLoad`: the skeleton, then
 * `PageWaiting`) while the read is retried on its own, and the page comes up
 * the moment it gets through.
 */
export function useAccessState(feature: Feature): "on" | "off" | "unknown" {
  const on = useHasAccess(feature);
  const missing = useWorkspaceMissing(FEATURE_KEYS[feature]);
  if (on) return "on";
  return missing ? "unknown" : "off";
}
