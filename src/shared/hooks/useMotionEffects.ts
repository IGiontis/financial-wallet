import { useSyncExternalStore } from "react";

/**
 * «Κινούμενα εφέ»: Settings, on this device, on by default. Off, `data-motion="off"` on <html> pauses every endless animation
 * (`--loop-play`, index.css), and a closing dialog's flight and the moving rows stop too (shared/feedback). For people who need
 * stillness: the system's «reduce motion» does not still the tanks' wave, only the other one-off effects.
 */
export const MOTION_KEY = "motion-effects";

const listeners = new Set<() => void>();

/** Is it on? Anything but a stored "off" is on — a private window included. */
export function motionEffectsOn(): boolean {
  try {
    return localStorage.getItem(MOTION_KEY) !== "off";
  } catch {
    return true;
  }
}

function apply(on: boolean) {
  if (typeof document !== "undefined") document.documentElement.setAttribute("data-motion", on ? "on" : "off");
}

/** Called once, before anything renders (App.tsx), so a still device never sees a frame of movement. */
export function installMotionEffects() {
  apply(motionEffectsOn());
}

export function setMotionEffects(on: boolean) {
  try {
    localStorage.setItem(MOTION_KEY, on ? "on" : "off");
  } catch {
    // Storage refused (a private window): it still applies until the page is closed.
  }
  apply(on);
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The switch, for the Settings control. */
export function useMotionEffects(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, motionEffectsOn, () => true);
  return [on, setMotionEffects];
}
