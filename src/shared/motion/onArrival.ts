import { createContext, use, useCallback, useEffect, useInsertionEffect, useRef, useState } from "react";
import { motionEffectsOn } from "../hooks/useMotionEffects";

/** How long a page's figures take to count up and its charts to be drawn. */
export const ARRIVE_MS = 900;

/** Does what is new here bring its figures and charts in? In a page as it opens, and each tab of it the first time (`PageArrival`); elsewhere they are simply there. */
export const ArrivalContext = createContext(false);

/**
 * It plays where the device asks for less motion too: nothing crosses the screen, a number changes and a line is drawn. Only
 * «Κινούμενα εφέ: Όχι» stops it. False where the browser cannot tell when a thing is seen: a figure must never wait for ever.
 */
const canArrive = () => motionEffectsOn() && typeof IntersectionObserver === "function" && typeof HTMLElement.prototype.animate === "function";

/** Asked once, as the thing is mounted: turned off afterwards, what was waiting to be seen must not wait for ever. */
export function useArrives(): boolean {
  const inside = use(ArrivalContext);
  return useState(() => inside && canArrive())[0];
}

/** How much of a thing must be on screen for it to count as seen: at its first pixel it would play out below the edge. */
const SEEN = 0.25;

/** Runs `then` once, when the element first comes into view; returns the way to call it off. */
export function whenSeen(el: Element, then: () => void): () => void {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= SEEN)) return;
      observer.disconnect();
      then();
    },
    { threshold: [0, SEEN, 0.5] },
  );
  observer.observe(el);
  return () => observer.disconnect();
}

type Shape = { waits: Keyframe; from: Keyframe; to: Keyframe };

/**
 * From nothing to its own shape; at rest the element carries nothing of it. Until it is seen a bar waits transparent, not
 * clipped: the browser counts a thing clipped to nothing as never on screen.
 */
const FROM = {
  /** A bar, or a line's `<svg>`: from its left end. */
  across: { waits: { opacity: 0 }, from: { clipPath: "inset(0 100% 0 0)" }, to: { clipPath: "inset(0 0 0 0)" } },
  /** A column: from its foot. */
  up: { waits: { opacity: 0 }, from: { clipPath: "inset(100% 0 0 0)" }, to: { clipPath: "inset(0 0 0 0)" } },
  /** The empty circle over a ring of 100 (`stroke-dasharray="100 100"`, resting at an offset of −100): it draws back clockwise. */
  ring: { waits: { strokeDashoffset: "0" }, from: { strokeDashoffset: "0" }, to: { strokeDashoffset: "-100" } },
  /** The filled part of a ring of 100, resting at an offset of what is missing (`ProgressRing`): it is drawn clockwise. */
  arc: { waits: { opacity: 0 }, from: { strokeDashoffset: "100" }, to: {} },
} satisfies Record<string, Shape>;

const growing = ({ waits, from, to }: Shape) => (el: Element | null) => {
  if (!el) return;
  let now = el.animate([waits, waits], { duration: 1, fill: "both" });
  const callOff = whenSeen(el, () => {
    now.cancel();
    now = el.animate([from, to], { duration: ARRIVE_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" });
  });
  return () => {
    callOff();
    now.cancel();
  };
};

const GROW = { across: growing(FROM.across), up: growing(FROM.up), ring: growing(FROM.ring), arc: growing(FROM.arc) };

/** The ref of a mark a page draws itself: `across` for a bar, `up` for a column, `ring` for a donut's cover, `arc` for a ring's own part. */
export function useGrow(kind: keyof typeof FROM) {
  // Asked as each mark is put on the page, not once: a tab's bars can come and go in a page that stays.
  const arrives = use(ArrivalContext);
  const now = useRef(arrives);
  // Before the refs of the same render are attached.
  useInsertionEffect(() => {
    now.current = arrives;
  }, [arrives]);
  return useCallback((el: Element | null) => (now.current && canArrive() ? GROW[kind](el) : undefined), [kind]);
}

/**
 * For a Recharts chart, `[box, arriving]`: the ref of its `ResponsiveContainer`, and what every `Bar` and `Line` spreads. They are
 * drawn once, when the chart is first seen; new figures later change it in place. Its axes carry `includeHidden`, so they do not wait.
 */
export function useDrawnChart() {
  const arrives = useArrives();
  const [phase, setPhase] = useState<"waiting" | "drawing" | "drawn">(arrives ? "waiting" : "drawn");
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    return whenSeen(el, () => setPhase((now) => (now === "waiting" ? "drawing" : now)));
  }, []);
  useEffect(() => {
    if (phase !== "drawing") return;
    const done = window.setTimeout(() => setPhase("drawn"), ARRIVE_MS + 100);
    return () => window.clearTimeout(done);
  }, [phase]);

  const arriving = { hide: phase === "waiting", isAnimationActive: phase === "drawing", animationDuration: ARRIVE_MS, animationEasing: "ease-out" as const };
  return [arrives ? ref : undefined, arriving] as const;
}
