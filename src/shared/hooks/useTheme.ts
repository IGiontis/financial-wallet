import { useContext } from "react";
import { ThemeContext, type ThemePreference } from "../../context/themeContextValue";

export type { NavStyle, ResolvedTheme, ThemePreference } from "../../context/themeContextValue";
export { NAV_STYLES } from "../../context/themeContextValue";

/** Read and control the active colour theme. */
export const useTheme = () => useContext(ThemeContext);

/** In the order they are offered. "Auto" is stored as `"system"`: renaming it would make every saved value an unknown one. */
export const THEME_PREFERENCES: readonly ThemePreference[] = ["light", "dark", "system"];

/** The one after `current`, for a single button that steps through all three. */
export const nextThemePreference = (current: ThemePreference): ThemePreference => THEME_PREFERENCES[(THEME_PREFERENCES.indexOf(current) + 1) % THEME_PREFERENCES.length];
