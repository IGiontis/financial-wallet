import { useEffect, useLayoutEffect, useRef } from "react";
import { pageGroupFor, type NavGroup } from "../../shared/utils/pageIcons";
import { syncBrowserBarColour } from "../../context/themeContextValue";

/**
 * The shell — sidebar, top bar, footer — in the colour of the page's menu
 * group (owner's «Γ» deep, «από το κουμπί», 2026-12-10: «έτσι θα ξέρουμε από
 * το χρώμα πού περίπου βρισκόμαστε»).
 *
 * The colour itself is a matter of tokens: `data-shell-group` on <html> swaps
 * the shell's three stops for the group's (tokens.css). What this adds is the
 * change: going to a page of another group, the new colour spreads out from
 * where the reader tapped — a ring growing over the shell, the two colours
 * blending across its edge — rather than snapping. With no tap to start from
 * (a key, the browser's back button) it spreads from the left edge, where the
 * menu is. It plays under reduced motion too: nothing on the screen moves —
 * the shell only changes colour, from one side — and the owner, whose own
 * laptop asks for less motion, picked it to be seen (2026-12-10).
 *
 * How: before the attribute changes, each shell piece (`[data-shell]`) gets its
 * current paint copied onto a layer of its own (`::before`, theme.css); the
 * attribute then repaints the piece underneath, and a growing transparent hole
 * in that layer uncovers it.
 */

export const SHELL_GROUP_ATTR = "data-shell-group";
export const SHELL_SWEEP_MS = 650;
/** Half the width of the blend between the two colours at the ring's edge. */
export const SWEEP_EDGE_PX = 60;
/** A tap this recent is where the change came from. */
const TAP_FRESH_MS = 1500;

/** How far the ring must grow from (x, y) to clear a w × h screen, blend included. */
export function sweepRadius(x: number, y: number, w: number, h: number): number {
  return Math.ceil(Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + SWEEP_EDGE_PX);
}

function applyGroup(group: NavGroup | undefined) {
  const root = document.documentElement;
  if (group) root.setAttribute(SHELL_GROUP_ATTR, group);
  else root.removeAttribute(SHELL_GROUP_ATTR);
  // The phone's own bar above the app follows the shell's dark end.
  syncBrowserBarColour();
}

export function useShellGroup(pathname: string) {
  const group = pageGroupFor(pathname);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const running = useRef<{ pieces: HTMLElement[]; animations: Animation[]; timer: number } | null>(null);
  const first = useRef(true);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      lastTap.current = { x: e.clientX, y: e.clientY, at: performance.now() };
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      // Off the app's frame (signed out, the sign-in page): the colourway's own shell.
      if (running.current) window.clearTimeout(running.current.timer);
      applyGroup(undefined);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if ((root.getAttribute(SHELL_GROUP_ATTR) ?? undefined) === group) return;
    if (first.current) {
      first.current = false;
      applyGroup(group);
      return;
    }

    // A change still spreading is finished at once: what is on screen now is the start.
    const end = () => {
      const run = running.current;
      if (!run) return;
      window.clearTimeout(run.timer);
      run.animations.forEach((a) => a.cancel());
      run.pieces.forEach((el) => el.classList.remove("shell-sweeping"));
      running.current = null;
    };
    end();

    const w = window.innerWidth;
    const h = window.innerHeight;
    const tap = lastTap.current;
    const fromTap = !!tap && performance.now() - tap.at < TAP_FRESH_MS;
    const ox = fromTap ? tap.x : 0;
    const oy = fromTap ? tap.y : h / 2;

    const pieces = Array.from(document.querySelectorAll<HTMLElement>("[data-shell]")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    for (const el of pieces) {
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      el.style.setProperty("--sweep-color", style.backgroundColor);
      el.style.setProperty("--sweep-image", style.backgroundImage);
      el.style.setProperty("--sweep-x", `${ox - r.left}px`);
      el.style.setProperty("--sweep-y", `${oy - r.top}px`);
      el.classList.add("shell-sweeping");
    }
    applyGroup(group);

    const duration = SHELL_SWEEP_MS;
    const frames: Keyframe[] = [{ "--sweep-r": "0px" }, { "--sweep-r": `${sweepRadius(ox, oy, w, h)}px` }];
    const animations = pieces.filter((el) => typeof el.animate === "function").map((el) => el.animate(frames, { duration, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "forwards" }));
    // The layer goes when the time is up, whether or not the browser could animate it.
    const timer = window.setTimeout(end, duration + 50);
    running.current = { pieces, animations, timer };
  }, [group]);
}
