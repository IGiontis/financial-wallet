import { useCallback, useLayoutEffect, useRef } from "react";
import { motionEffectsOn } from "../hooks/useMotionEffects";
import { flightTo } from "./dialogFlight";

/**
 * Rows that move instead of jumping (R55, owner's «Α», 2026-12-14): when a
 * record is added the rows under it are pushed down to make room; when one is
 * deleted it turns red and slides away to the left, and the rows under it
 * close the gap. The same on every list that lights its saves
 * (`useSavedFlash`), cards in a grid included — they move in both directions.
 *
 * FLIP: each row's place is noted at every change of the list; when the list
 * changes by a few records (never a filter, a sort to a new page, or the next
 * page of a long list), the rows that stay are drawn where they were and slide
 * to where they are now. A deleted row is gone from the page by the time the
 * list hears of it, so its likeness — taken the moment the delete was asked for
 * (`noteLeaving`) — stands in its place, under the dialog, until the dialog has
 * gone. With «Κινούμενα εφέ» off in Settings nothing moves: the rows simply change.
 */

/**
 * The class every row of a list carries so it can be found by its record
 * (`useSavedFlash` adds it). Anything a class cannot hold is written as its
 * code, never dropped: a payee's id is its name, and two Greek names of the
 * same length must not end up with one mark.
 */
export const motionClass = (collection: string, id: string) => `mk-${collection}-${id}`.replace(/[^A-Za-z0-9-]/g, (c) => `_${c.charCodeAt(0).toString(36)}_`);

/** The row of `id` on screen — the visible one, where a list is drawn twice (a table, and cards on a phone). */
export function rowElement(collection: string, id: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  for (const el of document.querySelectorAll<HTMLElement>(`.${motionClass(collection, id)}`)) {
    // Never a likeness of it: a row on its way out, or one drawn inside a closing dialog.
    if (el.getClientRects().length > 0 && !el.closest(".row-leaving, .dialog-flight-layer")) return el;
  }
  return null;
}

/** How long the rows take to slide to their new places. */
export const SLIDE_MS = 300;
/** How long a deleted row takes to turn red and slide away. */
export const LEAVE_MS = 300;
/** A change bigger than this is a different list (a filter, a page), not a record added or deleted. */
const SMALL = 3;
/** The longest a new row stays hidden waiting for the dialog to fly into it. */
const HIDE_MAX_MS = 1100;

const EASE = "cubic-bezier(0.2, 0.7, 0.3, 1)";
/**
 * Whether to play it: the app's own «Κινούμενα εφέ», not the system's «reduce motion» — a short
 * answer to the reader's own tap, under half a second, which the owner, whose Windows asks for
 * less motion, wants to see (2026-12-14, as for the shell's colour). Off in Settings, nothing moves.
 */
const stillness = () => !motionEffectsOn();

interface Place {
  el: HTMLElement;
  top: number;
  left: number;
}

/** A row about to go: its likeness, its size, and its place inside what holds it. */
interface Leaving {
  likeness: HTMLElement;
  rect: DOMRect;
  holder: Element | null;
  top: number;
  left: number;
}

/** Rows whose delete has been asked for (`noteLeaving`), by `motionClass`. */
const leavingRows = new Map<string, Leaving>();

/**
 * Takes a likeness of the row of each record about to be deleted, where it is
 * now — called the moment the delete is asked for (`answerOrLetGo`), before the
 * row can go: a quick answer (the demo's at once) leaves no moment between.
 * Returns how to forget them: the delete failed, and the rows stay.
 */
export function noteLeaving(records: readonly (readonly [string, string])[]): () => void {
  const keys: string[] = [];
  for (const [collection, id] of records) {
    const el = rowElement(collection, id);
    if (!el) continue;
    const key = motionClass(collection, id);
    leavingRows.set(key, { likeness: rowLikeness(el), rect: el.getBoundingClientRect(), holder: el.offsetParent, top: el.offsetTop, left: el.offsetLeft });
    keys.push(key);
  }
  return () => keys.forEach((key) => leavingRows.delete(key));
}

/** Where the row stood, on the screen as it is now — the page may have been scrolled since. */
function standsAt({ rect, holder, top, left }: Leaving): { top: number; left: number } {
  if (!holder?.isConnected) return { top: rect.top, left: rect.left };
  const at = holder.getBoundingClientRect();
  return { top: at.top + holder.clientTop + top - holder.scrollTop, left: at.left + holder.clientLeft + left - holder.scrollLeft };
}

/** A copy of a row that can stand on its own: a table row keeps its table's look and its cells' widths. */
function rowLikeness(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  copy.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
  copy.classList.remove("row-pending");
  if (el.tagName !== "TR") return copy;
  const table = document.createElement("table");
  table.className = el.closest("table")?.className ?? "";
  table.style.tableLayout = "fixed";
  table.style.margin = "0";
  Array.from(el.children).forEach((cell, i) => {
    const width = (cell as HTMLElement).offsetWidth;
    const copied = copy.children[i] as HTMLElement | undefined;
    if (copied) copied.style.width = `${width}px`;
  });
  const body = document.createElement("tbody");
  body.append(copy);
  table.append(body);
  return table;
}

/**
 * Moves the rows of `collection`'s list as records come and go. `whenDialogsGone`
 * runs its callback once the dialog that acted (and its likeness) has gone — a
 * deleted row leaves only then, so it is seen leaving. Returns `reveal(id)`: a
 * new row stays hidden until the dialog has flown into it. `moves: false` for a
 * second light on rows another call already moves (a goal and its money).
 */
export function useListMotion(collection: string, ids: readonly string[], whenDialogsGone: (run: () => void) => () => void, moves: boolean = true) {
  const places = useRef<Map<string, Place>>(new Map());
  const lastKey = useRef<string>("");
  const hidden = useRef<Map<string, Animation>>(new Map());

  const reveal = useCallback((id: string) => {
    hidden.current.get(id)?.cancel();
    hidden.current.delete(id);
  }, []);

  useLayoutEffect(() => {
    if (typeof document === "undefined" || !moves) return;
    const key = ids.join("|");
    const prev = places.current;
    const next = new Map<string, Place>();
    for (const id of ids) {
      const el = rowElement(collection, id);
      if (!el) continue;
      next.set(id, { el, top: el.offsetTop, left: el.offsetLeft });
    }
    places.current = next;
    const changed = key !== lastKey.current;
    lastKey.current = key;
    if (!changed || prev.size === 0 || stillness() || typeof HTMLElement.prototype.animate !== "function") return;

    const kept = new Set(ids);
    const added = [...next.keys()].filter((id) => !prev.has(id));
    const removed = [...prev.keys()].filter((id) => !kept.has(id));
    if (added.length > SMALL || removed.length > SMALL) return;

    // The rows that stay, from where they were.
    const shifts: { el: HTMLElement; dx: number; dy: number }[] = [];
    for (const [id, place] of next) {
      const was = prev.get(id);
      if (!was) continue;
      const dx = was.left - place.left;
      const dy = was.top - place.top;
      if (dx !== 0 || dy !== 0) shifts.push({ el: place.el, dx, dy });
    }
    const slide = () =>
      shifts.forEach(({ el, dx, dy }) => el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: SLIDE_MS, easing: EASE }));

    // One row may stand for several records (a person's debts, one category in two kinds): it is
    // new only if it was not there, and leaves only if it is not still there.
    const before = new Set([...prev.values()].map((place) => place.el));
    const now = new Set([...next.values()].map((place) => place.el));

    // A new row stays out of sight until the dialog has flown into it (`reveal`) — only when one is
    // on its way here: a row a filter, another device or a delete further up brought is simply there.
    for (const id of flightTo(collection) ? added : []) {
      const el = next.get(id)?.el;
      if (!el || before.has(el)) continue;
      hidden.current.get(id)?.cancel();
      hidden.current.set(id, el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: HIDE_MAX_MS }));
    }

    const leaving = removed
      .map((id) => {
        const key = motionClass(collection, id);
        const noted = leavingRows.get(key);
        leavingRows.delete(key);
        const was = prev.get(id);
        return noted && !(was && now.has(was.el)) ? noted : null;
      })
      .filter((row): row is Leaving => !!row);
    if (leaving.length === 0) {
      // Something new: the rows under it make room at once, while the dialog flies into it.
      slide();
      return;
    }

    // A delete: everything holds as it was — the likeness in the deleted row's place — until the
    // dialog has gone; then the row turns red and slides away, and the others close the gap.
    const holds = shifts.map(({ el, dx, dy }) => el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: `translate(${dx}px, ${dy}px)` }], { duration: 10_000 }));
    const stands = leaving.map((row) => {
      const at = standsAt(row);
      const stand = document.createElement("div");
      stand.className = "row-leaving";
      stand.setAttribute("aria-hidden", "true");
      Object.assign(stand.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${row.rect.width}px`, height: `${row.rect.height}px` });
      stand.append(row.likeness);
      document.body.append(stand);
      return stand;
    });
    // Runs to its end even if the list draws again meanwhile — stopping half way would make the rows jump.
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      stands.forEach((stand) => stand.remove());
      holds.forEach((hold) => hold.cancel());
      slide();
    };
    setTimeout(end, 4000);
    whenDialogsGone(() => {
      Promise.all(
        stands.map(
          (stand) =>
            stand.animate(
              [
                { transform: "none", opacity: 1 },
                { transform: "none", opacity: 1, offset: 0.25 },
                { transform: "translateX(-110%)", opacity: 0 },
              ],
              { duration: LEAVE_MS + 120, easing: "ease-in", fill: "forwards" },
            ).finished,
        ),
      ).finally(end);
    });
  }, [collection, ids, whenDialogsGone, moves]);

  return reveal;
}
