import { createContext } from "react";

// ─── Types ────────────────────────────────────────────────────────────────────

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

/**
 * The colourway: «Μπλε εμπιστοσύνης» (blue) or «Μαύρο & χρυσό» (gold). Colour and nothing else (palettes in
 * styles/tokens.css). Named and stored as `nav-style` because devices already hold the choice under that key.
 */
export type NavStyle = "blue" | "gold";

/** In the order Settings offers them. Blue is the default. */
export const NAV_STYLES: readonly NavStyle[] = ["blue", "gold"];

/** What a stored value means now: anything but today's colourways (an older or later version's, a hand-edited key) is blue. */
export const toNavStyle = (stored: unknown): NavStyle => (NAV_STYLES as readonly unknown[]).includes(stored) ? (stored as NavStyle) : "blue";

export interface ThemeContextType {
  preference: ThemePreference; // what the user chose ("system" = follow OS)
  theme: ResolvedTheme; // what is actually rendered right now
  setPreference: (p: ThemePreference) => void;
  toggleTheme: () => void; // flips between light and dark
  navStyle: NavStyle; // the menu's finish, on this device
  setNavStyle: (s: NavStyle) => void;
}

// Kept out of ThemeContext.tsx so that file only exports a component and
// React Fast Refresh can hot-reload it.
export const ThemeContext = createContext<ThemeContextType>({
  preference: "system",
  theme: "light",
  setPreference: () => {},
  toggleTheme: () => {},
  navStyle: "blue",
  setNavStyle: () => {},
});

/**
 * Gives the phone's own bar above the app the shell's colour (`--shell-mid`). Call it once the attributes on <html>
 * are set: a theme change (ThemeProvider) or a change of menu group (`useShellGroup`). The fallbacks are for a
 * stylesheet that has not loaded.
 */
export function syncBrowserBarColour(theme: ResolvedTheme = document.documentElement.getAttribute("data-bs-theme") === "dark" ? "dark" : "light") {
  const shell = getComputedStyle(document.documentElement).getPropertyValue("--shell-mid").trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", shell || (theme === "dark" ? "#0e1b2e" : "#b4cce6"));
}
