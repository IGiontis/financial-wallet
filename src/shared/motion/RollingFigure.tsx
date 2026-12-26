import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motionEffectsOn } from "../hooks/useMotionEffects";
import { prefersReducedMotion } from "./reducedMotion";
import { StepContext } from "./stepContext";
import { ARRIVE_MS, ArrivalContext, whenSeen } from "./onArrival";
import { countable, countText } from "./countText";
import styles from "../css/RollingFigure.module.css";

const ROLL_MS = 420;
/** Each digit starts a little after the one on its left. */
const NEXT_MS = 25;
const FADE_MS = 200;

/** Each place's faces, the last one the figure's own — by place from the END, so the cents stay the cents when a figure grows. */
type Reel = { faces: string[][] } | { faces: null };

function nextReel(was: string, now: string, running: Reel | null): Reel | null {
  if (!was || !now || typeof HTMLElement.prototype.animate !== "function" || !motionEffectsOn()) return null;
  if (prefersReducedMotion()) return { faces: null };
  const before = running?.faces ?? [...was].reverse().map((ch) => [ch]);
  return {
    faces: [...now].reverse().map((ch, i) => {
      const strip = before[i] ?? ["\u00a0"];
      return !/\d/.test(ch) ? [ch] : strip[strip.length - 1] === ch ? strip : [...strip, ch];
    }),
  };
}

/**
 * A figure that changes while it is on screen: only the digits that are different turn over, from where they are if one is
 * already turning. On a page that brings its figures in (`Arrival`) it first counts up from zero, when it is seen. At rest it is
 * the plain text, with nothing around it. Anything but a string is drawn as it is.
 */
export function RollingFigure({ children }: { children: ReactNode }) {
  const step = use(StepContext);
  const text = typeof children === "string" ? children : "";
  const [seen, setSeen] = useState({ text, step });
  const [reel, setReel] = useState<Reel | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const arrives = use(ArrivalContext);
  const [counting, setCounting] = useState(() => arrives && countable(text));
  const counter = useRef<HTMLSpanElement>(null);
  const goal = useRef(text);
  const turned = useRef(new WeakMap<Element, number>());

  if (text !== seen.text || step !== seen.step) {
    setSeen({ text, step });
    if (text !== seen.text) setReel(step === seen.step && !counting ? nextReel(seen.text, text, reel) : null);
  }

  useLayoutEffect(() => {
    const el = box.current;
    if (!reel || !el) return;
    let longest = FADE_MS;
    if (!reel.faces) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS });
    else {
      const strips = [...el.querySelectorAll<HTMLElement>("[data-strip]")];
      longest = ROLL_MS + strips.length * NEXT_MS;
      strips.forEach((strip, i) => {
        const count = strip.childElementCount;
        if (count < 2 || turned.current.get(strip) === count) return;
        turned.current.set(strip, count);
        const at = getComputedStyle(strip).transform;
        strip.animate([{ transform: at === "none" ? "translateY(0)" : at }, { transform: `translateY(${(-100 * (count - 1)) / count}%)` }], {
          duration: ROLL_MS,
          delay: i * NEXT_MS,
          easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
          fill: "both",
        });
      });
    }
    const timer = window.setTimeout(() => setReel(null), longest);
    return () => window.clearTimeout(timer);
  }, [reel]);

  useEffect(() => {
    goal.current = text;
  }, [text]);

  useLayoutEffect(() => {
    const el = counter.current;
    if (!counting || !el) return;
    let frame = 0;
    let end = 0;
    el.textContent = countText(goal.current, 0);
    const callOff = whenSeen(el, () => {
      const start = performance.now();
      const tick = (now: number) => {
        const left = 1 - Math.min(Math.max((now - start) / ARRIVE_MS, 0), 1);
        el.textContent = countText(goal.current, 1 - left ** 3);
        if (left > 0) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      // By the clock, not by the frames: a page left in the background draws none, and the figure must still be right.
      end = window.setTimeout(() => setCounting(false), ARRIVE_MS + 50);
    });
    return () => {
      callOff();
      cancelAnimationFrame(frame);
      window.clearTimeout(end);
    };
  }, [counting]);

  if (counting && text)
    return (
      <span className={styles.figure}>
        <span className={styles.under}>{text}</span>
        <span ref={counter} className={styles.counter} aria-hidden />
      </span>
    );
  if (!text || !reel) return <>{children}</>;
  return (
    <span ref={box} className={styles.figure}>
      <span className={reel.faces ? styles.under : undefined}>{text}</span>
      {reel.faces && (
        <span className={styles.reel} aria-hidden>
          {reel.faces
            .map((strip, i) => (
              <span key={i} className={styles.place}>
                <span className={styles.width}>{strip[strip.length - 1]}</span>
                <span className={styles.strip} data-strip>
                  {strip.map((face, n) => (
                    <span key={n}>{face}</span>
                  ))}
                </span>
              </span>
            ))
            .reverse()}
        </span>
      )}
    </span>
  );
}

export default RollingFigure;
