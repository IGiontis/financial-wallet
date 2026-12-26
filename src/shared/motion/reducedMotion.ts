const QUERY = "(prefers-reduced-motion: reduce)";

/** Whether this device asks for less motion; false where it cannot be asked. */
export const prefersReducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches;
