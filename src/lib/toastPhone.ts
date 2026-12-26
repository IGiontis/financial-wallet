/**
 * Where a toast counts as on a phone: a narrow screen, or a phone on its side
 * (wide but short). The same query as the toast rules in styles/theme.css.
 */
export const TOAST_PHONE_QUERY = "(max-width: 575.98px), (max-height: 500px)";

export const toastOnPhone = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(TOAST_PHONE_QUERY).matches;
