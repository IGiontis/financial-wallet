import { useLayoutEffect } from "react";
import { syncBrowserBarColour, type NavStyle, type ResolvedTheme } from "../../context/themeContextValue";

/** One of the four dresses of the app: a colourway by day or by night. */
export interface KitLook {
  colour: NavStyle;
  theme: ResolvedTheme;
}

export const WIDTHS = { phone: 375, desktop: 1366 } as const;
export type FrameWidth = keyof typeof WIDTHS;

export const LOOKS: readonly KitLook[] = (["blue", "gold"] as const).flatMap((colour) => (["light", "dark"] as const).map((theme) => ({ colour, theme })));

/** The look the address asks for; what it does not say is the reader's own. */
export function lookOf(params: URLSearchParams, own: KitLook): KitLook {
  const colour = params.get("colour");
  const theme = params.get("theme");
  return {
    colour: colour === "blue" || colour === "gold" ? colour : own.colour,
    theme: theme === "light" || theme === "dark" ? theme : own.theme,
  };
}

/** The same page with nothing but the pieces, in one look: what a frame loads. */
export const frameAddress = (tab: string, { colour, theme }: KitLook) => `/kit?${new URLSearchParams({ tab, colour, theme, frame: "1" })}`;

/**
 * Dresses the page in a look for as long as it is open, by the two attributes on <html> alone: the reader's saved theme and
 * colourway are never written, and come back when the page goes. Watched, because `ThemeProvider` puts the reader's own back
 * on start-up and when the device turns to night.
 */
export function useWornLook({ colour, theme }: KitLook, own: KitLook) {
  const { colour: ownColour, theme: ownTheme } = own;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const wear = (style: NavStyle, mode: ResolvedTheme) => {
      if (root.getAttribute("data-bs-theme") === mode && root.getAttribute("data-nav-style") === style) return;
      // No colour fades between the two looks: they are settled in one pass, as in `ThemeProvider`.
      root.classList.add("theme-switching");
      root.setAttribute("data-bs-theme", mode);
      root.setAttribute("data-nav-style", style);
      void document.body.offsetHeight;
      root.classList.remove("theme-switching");
      syncBrowserBarColour(mode);
    };
    wear(colour, theme);
    const watch = new MutationObserver(() => wear(colour, theme));
    watch.observe(root, { attributes: true, attributeFilter: ["data-bs-theme", "data-nav-style"] });
    return () => {
      watch.disconnect();
      wear(ownColour, ownTheme);
    };
  }, [colour, theme, ownColour, ownTheme]);
}
