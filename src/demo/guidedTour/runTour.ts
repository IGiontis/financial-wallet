import { driver, type Driver, type DriveStep, type PopoverDOM } from "driver.js";
import "driver.js/dist/driver.css";
import "./css/guidedTour.css";
import type { TFunction } from "i18next";
import { openAuthDialog } from "../authDialog";
import { TOUR_STEPS, type TourStep } from "./tourSteps";
import { TARGET_TIMEOUT_MS, findShown, waitForTarget } from "./waitForTarget";
import { prefersReducedMotion } from "../../shared/motion/reducedMotion";

/**
 * The dim behind the popover, as a colour driver.js can take: the theme's darkest role (the text colour in light, the
 * page itself in dark), read as the tour starts.
 */
function dimInk(): string {
  if (typeof window === "undefined") return "";
  const root = document.documentElement;
  const role = root.getAttribute("data-bs-theme") === "dark" ? "--page" : "--text";
  return getComputedStyle(root).getPropertyValue(role).trim();
}

// One lazy chunk with driver.js and its stylesheets, fetched only when the tour is asked for. driver.js knows one page:
// moving between pages is `go`, which changes the route, waits for the element (`waitForTarget`), then points at it. A
// step whose element never comes is passed over. While it runs only the popover takes clicks.

export interface TourOptions {
  navigate: (path: string) => void;
  t: TFunction;
  /** Once it is closed, however that happened. */
  onEnd?: () => void;
  steps?: readonly TourStep[];
  /** How long a step waits for its element. */
  timeoutMs?: number;
  /** The page shown now; the address bar's, unless a test says otherwise. */
  currentPath?: () => string;
}

export interface TourHandle {
  /** Closes it from outside — the button going away with the top bar. */
  stop: () => void;
}

// driver.js writes the title and the words in as HTML; ours are text.
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Two frames, by when the page has laid the element out. A background tab gets no frames, so a timer stands in. */
const settle = () =>
  new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 120);
    if (typeof requestAnimationFrame !== "function") return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        window.clearTimeout(timer);
        resolve();
      }),
    );
  });

export function runTour({ navigate, t, onEnd, steps = TOUR_STEPS, timeoutMs = TARGET_TIMEOUT_MS, currentPath = () => window.location.pathname }: TourOptions): TourHandle {
  const total = steps.length;
  /** The element each step found, handed to driver.js as that step's. */
  const found: (Element | undefined)[] = [];
  // Each move takes a number; a wait that finds its number is no longer the
  // latest one stops — a second Next while a page is loading wins.
  let move = 0;
  let ended = false;
  let resizeWatch: ResizeObserver | undefined;

  // driver.js re-measures on window scroll or resize only, but this app scrolls inside its own column and pages settle
  // after drawing: so also on any scroll (capture, since it does not bubble) and on a timer. Never while `moving`: during
  // the slide driver.js's active element is still the previous step's, and the cut-out would snap to a corner.
  const follow = () => {
    if (tour.isActive() && waiting === 0 && !moving) tour.refresh();
  };
  let waiting = 0;
  let moving = false;

  /** Over: whatever is waiting stops, and the button is told. Once. */
  const finish = () => {
    if (ended) return;
    ended = true;
    move++;
    resizeWatch?.disconnect();
    document.removeEventListener("scroll", follow, { capture: true });
    window.clearInterval(tick);
    onEnd?.();
  };
  /**
   * Closes it, from anywhere. Not through driver.js's `onDestroyed`, which is called only once a highlight has finished
   * drawing, on an animation frame a background tab does not get.
   */
  const close = () => {
    if (tour.isActive()) tour.destroy();
    finish();
  };

  const hidePopover = (tour: Driver) => {
    const popover = tour.getState("popover") as PopoverDOM | undefined;
    if (popover) popover.wrapper.style.display = "none";
  };

  const addSignUp = (popover: PopoverDOM) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mfw-tour-cta";
    button.textContent = t("guidedTour.createAccount");
    button.addEventListener("click", () => {
      close();
      openAuthDialog("register");
    });
    popover.footer.before(button);
  };

  const driveSteps: DriveStep[] = steps.map((step, index) => ({
    element: () => found[index] ?? document.body,
    popover: {
      title: escapeHtml(t(`guidedTour.steps.${step.id}.title`)),
      description: escapeHtml(t(`guidedTour.steps.${step.id}.body`)),
      side: step.side,
      align: "center",
      progressText: t("guidedTour.progress", { current: index + 1, total }),
      ...(step.finale ? { onPopoverRender: (popover: PopoverDOM) => addSignUp(popover) } : {}),
    },
  }));

  const reduced = prefersReducedMotion();
  const tour = driver({
    steps: driveSteps,
    animate: !reduced,
    smoothScroll: false,
    allowClose: true,
    // A stray tap on the dim, on a phone, should not throw the tour away.
    overlayClickBehavior: "none",
    // The app's own ink rather than pure black: a dim, not a blackout.
    overlayColor: dimInk(),
    overlayOpacity: 0.55,
    disableActiveInteraction: true,
    allowKeyboardControl: true,
    showProgress: true,
    showButtons: ["next", "previous", "close"],
    stagePadding: 6,
    stageRadius: 12,
    popoverOffset: 12,
    popoverClass: "mfw-tour",
    nextBtnText: t("guidedTour.next"),
    prevBtnText: t("guidedTour.back"),
    doneBtnText: t("guidedTour.done"),
    closeBtnLabel: t("guidedTour.close"),
    onNextClick: () => void go((tour.getActiveIndex() ?? -1) + 1, 1),
    onPrevClick: () => void go((tour.getActiveIndex() ?? 1) - 1, -1),
    // A page whose figures arrive after it has been pointed at grows under the
    // cut-out; following its size keeps the hole round what is there now.
    onHighlighted: (element) => {
      moving = false;
      resizeWatch?.disconnect();
      if (!element || typeof ResizeObserver === "undefined") return;
      resizeWatch = new ResizeObserver(follow);
      resizeWatch.observe(element);
    },
    // ×, Esc: driver.js asks before closing, so that the closing is ours.
    onDestroyStarted: close,
  });

  document.addEventListener("scroll", follow, { capture: true, passive: true });
  const tick = window.setInterval(follow, 400);

  async function go(index: number, direction: 1 | -1): Promise<void> {
    const mine = ++move;
    const stale = () => ended || mine !== move;
    const from = tour.getActiveIndex();
    // Between steps the popover is hidden and there is nothing to measure.
    waiting++;
    let shown: number | undefined;
    try {
      shown = await walk(index, direction, stale);
    } finally {
      waiting--;
    }
    if (stale()) return;
    if (shown !== undefined) {
      moving = true;
      if (tour.isActive()) tour.moveTo(shown);
      else tour.drive(shown);
      return;
    }
    // Nothing left that way. Forward, that is the end; back, there was nothing
    // before this step to show, so it goes back to the step it was on.
    if (direction === 1 || from === undefined) close();
    else void go(from, 1);
  }

  /** From step `index` on, in `direction`: the first step whose element turns up on its page, or `undefined` when none does. */
  async function walk(index: number, direction: 1 | -1, stale: () => boolean): Promise<number | undefined> {
    for (let i = index; i >= 0 && i < total; i += direction) {
      const step = steps[i];
      if (currentPath() !== step.route) navigate(step.route);
      if (tour.isActive()) hidePopover(tour);

      if (step.activate) {
        const control = await waitForTarget(step.activate, timeoutMs, stale);
        if (stale()) return undefined;
        // A tab says it is chosen with aria-selected, a view switch's option with aria-pressed.
        if (control instanceof HTMLElement && control.getAttribute("aria-selected") !== "true" && control.getAttribute("aria-pressed") !== "true") control.click();
      }

      const element = await waitForTarget(step.target, timeoutMs, stale);
      if (stale()) return undefined;
      if (!element) continue;

      await settle();
      if (stale()) return undefined;
      // The page may have drawn it again since: point at what is there now.
      found[i] = findShown(step.target) ?? element;
      return i;
    }
    return undefined;
  }

  void go(0, 1);

  return { stop: close };
}
