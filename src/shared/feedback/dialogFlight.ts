import { motionEffectsOn } from "../hooks/useMotionEffects";

/**
 * How a dialog leaves (R55, owner's «Α», 2026-12-14 — «πίσω στη θέση του»):
 * after something new or a change it shrinks and flies into the row it made or
 * changed, which then lights up; after a delete it fades where it stood, and
 * the row turns red and slides away while the list closes the gap.
 *
 * Done on a likeness of the dialog left where it stood — never on the dialog
 * itself — so no form has to change how or when it closes: it closes as it
 * always did, and the likeness (with the dimmed page behind it) carries on.
 * The list that shows the record claims it (`useSavedFlash`) and flies it to
 * the row; nobody claims it within `UNCLAIMED_MS` — no list of that kind on
 * screen, the row out of sight — and it simply fades where it is. Hidden from
 * screen readers (the toast says it in words) and never in the way of a tap.
 */

/** A likeness of a dialog that has just closed, waiting to be flown or faded. */
export interface DialogLikeness {
  layer: HTMLElement;
  ghost: HTMLElement;
  veil: HTMLElement | null;
  rect: DOMRect;
  done: boolean;
  /** The list it is on its way to. */
  collection?: string;
}

/** How long a likeness waits for its row before it fades where it is. */
export const UNCLAIMED_MS = 700;
/** The flight into the row. */
export const FLIGHT_MS = 380;
/** A fade where it stood (a delete, or nobody to fly to). */
export const FADE_MS = 200;

/**
 * Whether to play it: the app's own «Κινούμενα εφέ», not the system's «reduce motion» — a short
 * answer to the reader's own tap, under half a second, which the owner, whose Windows asks for
 * less motion, wants to see (2026-12-14, as for the shell's colour). Off in Settings, nothing moves.
 */
const stillness = () => !motionEffectsOn();
const EASE = "cubic-bezier(0.2, 0.7, 0.3, 1)";

const waiting = new Map<string, DialogLikeness>();
/** The lists a dialog is on its way to — held for them, or already flying. */
const bound = new Set<string>();
const arrived = ({ collection }: DialogLikeness) => {
  if (collection) bound.delete(collection);
};

/** Is a dialog on its way to a row of this list? Its new row waits for it out of sight (listMotion.ts). */
export const flightTo = (collection: string) => bound.has(collection);

/** Copies the dialog on top — and the dim behind it — into a layer of their own. Null when none is open. */
export function captureDialog(dialog?: Element | null): DialogLikeness | null {
  if (typeof document === "undefined") return null;
  const open = document.querySelectorAll(".modal.show .modal-content");
  const card = (dialog ?? open[open.length - 1]) as HTMLElement | undefined;
  if (!card) return null;
  const rect = card.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;

  const layer = document.createElement("div");
  layer.className = "dialog-flight-layer";
  layer.setAttribute("aria-hidden", "true");
  let veil: HTMLElement | null = null;
  const backdrop = document.querySelector(".modal-backdrop.show");
  if (backdrop) {
    veil = document.createElement("div");
    veil.className = "dialog-flight-veil";
    const look = getComputedStyle(backdrop);
    veil.style.backgroundColor = look.backgroundColor;
    veil.style.opacity = look.opacity;
    layer.append(veil);
  }
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  ghost.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
  ghost.classList.add("dialog-flight-ghost");
  // Outside its dialog it has none of the dialog's own variables: its surface and edge go with it, its corners are a dialog's.
  const look = getComputedStyle(card);
  Object.assign(ghost.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    backgroundColor: look.backgroundColor,
    borderRadius: "var(--radius-modal)",
    boxShadow: look.boxShadow,
  });
  layer.append(ghost);
  document.body.append(layer);
  return { layer, ghost, veil, rect, done: false };
}

const finish = (likeness: DialogLikeness) => {
  likeness.done = true;
  arrived(likeness);
  likeness.layer.remove();
};

/** The dim behind it lifts as the likeness goes. */
const liftVeil = (likeness: DialogLikeness, ms: number) => {
  if (likeness.veil && typeof likeness.veil.animate === "function") likeness.veil.animate([{ opacity: likeness.veil.style.opacity || "1" }, { opacity: 0 }], { duration: ms, fill: "forwards" });
};

/** Fades the likeness where it stands — a delete, or nobody to fly to. */
export function fadeAway(likeness: DialogLikeness | null) {
  if (!likeness || likeness.done) return;
  likeness.done = true;
  arrived(likeness);
  liftVeil(likeness, FADE_MS);
  const frames = stillness() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.96)" }];
  if (typeof likeness.ghost.animate === "function") likeness.ghost.animate(frames, { duration: FADE_MS, easing: "ease-in", fill: "forwards" });
  setTimeout(() => likeness.layer.remove(), FADE_MS + 30);
}

/** Flies the likeness into `target` (a row or a card on screen), then `landed`. Falls back to a fade when it cannot. */
export function flyInto(likeness: DialogLikeness, target: Element, landed: () => void) {
  if (likeness.done) return landed();
  const to = target.getBoundingClientRect();
  const seen = to.width > 0 && to.height > 0 && to.bottom > 0 && to.top < window.innerHeight;
  if (!seen || stillness() || typeof likeness.ghost.animate !== "function") {
    fadeAway(likeness);
    landed();
    return;
  }
  likeness.done = true;
  const from = likeness.rect;
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  liftVeil(likeness, FLIGHT_MS);
  likeness.ghost.style.transformOrigin = "center";
  likeness.ghost
    .animate(
      [
        { transform: "none", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.55 },
      ],
      { duration: FLIGHT_MS, easing: EASE, fill: "forwards" },
    )
    .finished.then(
      () => {
        finish(likeness);
        landed();
      },
      () => {
        finish(likeness);
        landed();
      },
    );
}

/**
 * Leaves the likeness for the list that shows `collection` to claim
 * (`claimDialog`); unclaimed after `UNCLAIMED_MS`, it fades where it is.
 */
export function holdForList(collection: string, likeness: DialogLikeness | null) {
  if (!likeness) return;
  const before = waiting.get(collection);
  if (before && before !== likeness) fadeAway(before);
  likeness.collection = collection;
  bound.add(collection);
  waiting.set(collection, likeness);
  setTimeout(() => {
    if (waiting.get(collection) === likeness) waiting.delete(collection);
    fadeAway(likeness);
  }, UNCLAIMED_MS);
}

/** The likeness a dialog of `collection` left, if it is still waiting for its row. */
export function claimDialog(collection: string): DialogLikeness | null {
  const likeness = waiting.get(collection) ?? null;
  waiting.delete(collection);
  return likeness && !likeness.done ? likeness : null;
}

/** A dialog's likeness still on screen (flying or fading): the dialog is not gone yet. */
export const likenessOnScreen = () => typeof document !== "undefined" && document.querySelector(".dialog-flight-layer") !== null;
