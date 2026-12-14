import { useCallback, useEffect, useRef } from "react";
import { ROW_FLASH, useRowFlash } from "../hooks/useRowFlash";
import { MODAL_MS } from "../components/modalMotion";
import { usePendingRecords } from "../hooks/usePendingRecords";
import { captureDialog, claimDialog, fadeAway, flyInto, holdForList, likenessOnScreen } from "./dialogFlight";
import { motionClass, noteLeaving, rowElement, useListMotion } from "./listMotion";

/** A card's flash (theme.css): a ring round it, a colour, nothing that moves. */
export const CARD_FLASH = "card-flash";
/** On top of either flash for a record that is NEW: it slides in, in green (R55). */
export const FLASH_NEW = "flash-new";

/**
 * «Did that save?» — the one answer every form gives after a successful save
 * (item 81). Three parts, all from here, so every form feels the same:
 *
 *   1. the dialog goes back to its place (R55, owner's «Α», 2026-12-14): it
 *      shrinks and flies into the row it made or changed (dialogFlight.ts), or,
 *      after a delete (`answerOrLetGo`), fades where it stood;
 *   2. that row lights up as the dialog lands (`useSavedFlash` below): a new
 *      one in green, the rows under it pushed down to make room; a changed one
 *      in the brand. A deleted one turns red and slides away, and the rows close
 *      the gap (listMotion.ts);
 *   3. light confetti, ONLY for a milestone — a goal reached, a debt paid off.
 *
 * Under reduced motion all three are colour and fades only: the dialog fades
 * where it stood, no row moves, and the confetti becomes a soft wash of colour
 * over the screen that fades out.
 *
 * In a form, after the save resolved:
 *
 *   celebrateSave({ collection: "transactions", kind: "new" });
 *   celebrateSave({ collection: "debts", id, kind: "edit", milestone: true }); // paid off
 *
 * On the list page that shows those records:
 *
 *   const flashClass = useSavedFlash("transactions", rows.map((r) => r.id));
 *   <tr className={flashClass(row.id)}>
 *
 * Costs nothing in Firestore: it is all in the page.
 */

export interface SaveFeedback {
  /** Something new (a record, a payment, a reading) or a change to one already there. */
  kind: "new" | "edit";
  /** Which list shows the record (e.g. "transactions") — its row will flash. */
  collection?: string;
  /** The saved record's id. Left out for a new record whose id the form never
   *  sees (optimistic saves): the list then flashes the row that appears. */
  id?: string;
  /** A goal completed, a debt paid off: confetti on top. */
  milestone?: boolean;
  /** The dialog that saved; by default the open dialog on top. */
  dialog?: Element | null;
}

interface Announcement {
  collection: string;
  id?: string;
  kind: "new" | "edit";
}

const listeners = new Set<(a: Announcement) => void>();
/** How many lists of each collection are on screen (`useSavedFlash`): a dialog flies only to one that is. */
const lists = new Map<string, number>();

/** Tells the list showing `collection` that a record was saved. */
export function announceSaved(collection: string, id?: string, kind: "new" | "edit" = id ? "edit" : "new") {
  for (const listen of listeners) listen({ collection, id, kind });
}

/**
 * Hears every save announced for `collection` — for a view that answers a save
 * in its own way rather than with a row flash (the goal card's tanks, item 95).
 * Returns the unsubscribe.
 */
export function onSaved(collection: string, listener: (id?: string) => void): () => void {
  const listen = (a: Announcement) => {
    if (a.collection === collection) listener(a.id);
  };
  listeners.add(listen);
  return () => {
    listeners.delete(listen);
  };
}

/** How long the confetti stays on screen. */
export const CONFETTI_MS = 1600;

const prefersReducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The pieces' colours: roles, so they follow the theme and the colourway. */
const CONFETTI_COLOURS = ["var(--brand)", "var(--income)", "var(--goal)", "var(--invest)", "var(--pending)"];

/**
 * Light confetti for a milestone: forty small pieces falling from the top in
 * the app's colours, gone in under two seconds, never in the way (no pointer
 * events, hidden from screen readers). Under reduced motion: a soft wash of the
 * brand that fades — colour, not movement.
 */
export function confetti() {
  if (typeof document === "undefined") return;
  const layer = document.createElement("div");
  layer.className = prefersReducedMotion() ? "mfw-confetti mfw-confetti--calm" : "mfw-confetti";
  layer.setAttribute("aria-hidden", "true");
  if (!prefersReducedMotion()) {
    for (let i = 0; i < 40; i++) {
      const piece = document.createElement("span");
      piece.className = "mfw-confetti__piece";
      piece.style.setProperty("--x", `${Math.round(Math.random() * 100)}vw`);
      piece.style.setProperty("--drift", `${Math.round((Math.random() - 0.5) * 30)}vw`);
      piece.style.setProperty("--spin", `${Math.round(Math.random() * 720 - 360)}deg`);
      piece.style.setProperty("--delay", `${Math.round(Math.random() * 250)}ms`);
      piece.style.setProperty("--c", CONFETTI_COLOURS[i % CONFETTI_COLOURS.length]);
      layer.appendChild(piece);
    }
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), CONFETTI_MS + 300);
}

/** The whole answer to a successful save — call it once, after the save resolved. */
export function celebrateSave({ kind, collection, id, milestone = false, dialog }: SaveFeedback) {
  // The dialog's likeness, for its list to fly into the row — or to fade where it stands.
  const likeness = captureDialog(dialog);
  if (collection && (lists.get(collection) ?? 0) > 0) holdForList(collection, likeness);
  else fadeAway(likeness);
  if (collection) announceSaved(collection, id, kind);
  if (milestone) confetti();
}

/**
 * The same for a delete that does not wait for the server (a limit, an income,
 * a bank — kept on the user's own document): called BEFORE the record goes. The
 * dialog fades where it stands, the row turns red and leaves its list. A delete
 * that waits goes through `answerOrLetGo`, which does this itself.
 */
export function sendOff(collection: string, id: string) {
  noteLeaving([[collection, id]]);
  fadeAway(captureDialog());
}

/** One row that stands for several records (a person's debts): all their marks and lights, each once. */
export const joinFlash = (classes: readonly string[]) => [...new Set(classes.join(" ").split(" ").filter(Boolean))].join(" ");

/** After the last dialog lost `.show`: its fade-out (modalMotion.ts) and a frame. */
export const DIALOG_GONE_MS = MODAL_MS + 30;

/**
 * Runs `run` once the dialog on top has closed and faded out. A form
 * says it saved while its dialog is still up, over the list: a row lit then
 * was lit under the dialog, and had faded by the time it went (the owner saw
 * nothing). Returns the cancel.
 */
export function afterDialogs(run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The dialog on top now is the one that saved. Only it is waited for: a
  // list shown inside a sheet below it (a person's debts) lights as soon as
  // the form over it has gone.
  const shown = typeof document !== "undefined" ? document.querySelectorAll(".modal.show") : [];
  const saving = shown.length > 0 ? shown[shown.length - 1] : null;
  // Its likeness still flying or fading (dialogFlight.ts) is the dialog still there.
  const open = () => (!!saving && saving.isConnected && saving.classList.contains("show")) || likenessOnScreen();
  const look = () => {
    timer = open() ? setTimeout(look, 100) : setTimeout(run, DIALOG_GONE_MS);
  };
  look();
  return () => clearTimeout(timer);
}

/** An id that showed up before the form announced its save still counts this long. */
const ARRIVED_MS = 1500;
/** How long a save without an id waits for its row to appear. */
const WAIT_MS = 5000;

/**
 * Did the list GROW — the same rows plus a new one or two — rather than change
 * wholesale? The new id when it grew; `null` when nothing new came in;
 * `undefined` when it is a different list (a filter, the next page): more than
 * three new ids, or under half of the old rows still there.
 */
export function grewBy(before: ReadonlySet<string>, ids: readonly string[]): string | null | undefined {
  const fresh = ids.filter((id) => !before.has(id));
  if (fresh.length === 0) return null;
  const kept = ids.length - fresh.length;
  if (fresh.length > 3 || (before.size > 0 && kept < before.size * 0.5)) return undefined;
  return fresh[0];
}

/**
 * The list side: lights the row that was just saved in `collection`. Pass the
 * ids on screen; when the save named no id, the first id that appears after it
 * (the new record arriving in the list) is the one lit. Returns the class for
 * a row, as `useRowFlash`'s `flashClass` does — plus `.row-pending` while an
 * online-only action runs on that record (`usePendingRecords`), unless
 * `withPending: false`. `moves: false` when another call already moves these
 * same rows (a goal and its money).
 */
export function useSavedFlash(collection: string, ids: readonly string[], kind: "row" | "card" = "row", { withPending = true, moves = true }: { withPending?: boolean; moves?: boolean } = {}) {
  const { flash: flashNow, flashClass: rowClass } = useRowFlash<string>();
  // A record with an online-only action on its way (a delete, a merge) wears
  // `.row-pending` as well: faded, nothing on it pressable, until the answer —
  // on every list that lights its saves, with nothing more to wire.
  const { pendingClass } = usePendingRecords();
  // Lit once the dialog that saved it has gone (see `afterDialogs`).
  const cancel = useRef<() => void>(() => {});
  useEffect(() => () => cancel.current(), []);
  // Which lit records are NEW (R55): they slide in, green; a changed one glows in the brand.
  const fresh = useRef<Set<string>>(new Set());
  // This list is on screen: a dialog that saves one of its records flies into it.
  useEffect(() => {
    lists.set(collection, (lists.get(collection) ?? 0) + 1);
    return () => {
      const left = (lists.get(collection) ?? 1) - 1;
      if (left > 0) lists.set(collection, left);
      else lists.delete(collection);
    };
  }, [collection]);
  // Rows that make room and close gaps; a new one hidden until the dialog lands in it.
  const reveal = useListMotion(collection, ids, afterDialogs, moves);
  const flash = useCallback(
    (id: string, isNew: boolean) => {
      if (isNew) fresh.current.add(id);
      else fresh.current.delete(id);
      cancel.current();
      const light = () => {
        reveal(id);
        flashNow(id);
      };
      const likeness = claimDialog(collection);
      if (!likeness) {
        cancel.current = afterDialogs(light);
        return;
      }
      // A new record may not be drawn yet: look for its row for a moment, then fly into it.
      let tries = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let stopped = false;
      const look = () => {
        if (stopped) return;
        const row = rowElement(collection, id);
        if (row) return flyInto(likeness, row, light);
        if (++tries > 12) {
          fadeAway(likeness);
          return light();
        }
        timer = setTimeout(look, 40);
      };
      look();
      cancel.current = () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
    [collection, flashNow, reveal],
  );
  // A card (a goal, a bank card) answers with a ring round it rather than a
  // row's wash: its own background is a picture or a surface of its own.
  const flashClass = useCallback(
    (id: string) => {
      const lit = rowClass(id) ? `${kind === "card" ? CARD_FLASH : ROW_FLASH}${fresh.current.has(id) ? ` ${FLASH_NEW}` : ""}` : "";
      const pending = withPending ? pendingClass(collection, id) : "";
      // Always the row's own mark too, so the list's motion and the dialog's flight can find it.
      return [motionClass(collection, id), lit, pending].filter(Boolean).join(" ");
    },
    [rowClass, kind, withPending, pendingClass, collection],
  );
  const known = useRef<Set<string>>(new Set(ids));
  // The id that arrived as a GROWTH of the list (see `grewBy` below), with when —
  // an optimistic save can draw its row a moment BEFORE the form says it saved.
  // One entry at most, and only for ARRIVED_MS.
  const arrived = useRef<{ id: string; at: number } | null>(null);
  const waiting = useRef<{ since: number; isNew: boolean } | null>(null);

  useEffect(() => {
    const listen = (a: Announcement) => {
      if (a.collection !== collection) return;
      if (a.id) {
        waiting.current = null;
        flash(a.id, a.kind === "new");
        return;
      }
      const recent = arrived.current && Date.now() - arrived.current.at < ARRIVED_MS ? arrived.current : null;
      arrived.current = null;
      if (recent) {
        waiting.current = null;
        flash(recent.id, a.kind === "new");
      } else {
        waiting.current = { since: Date.now(), isNew: a.kind === "new" };
      }
    };
    listeners.add(listen);
    return () => {
      listeners.delete(listen);
    };
  }, [collection, flash]);

  useEffect(() => {
    const fresh = grewBy(known.current, ids);
    known.current = new Set(ids);
    if (arrived.current && Date.now() - arrived.current.at >= ARRIVED_MS) arrived.current = null;
    if (waiting.current && Date.now() - waiting.current.since >= WAIT_MS) waiting.current = null;
    if (fresh === undefined) {
      // A filter, a sort or another page: a different list, not a new row in
      // this one. Whatever we were waiting for landed out of sight — let it go,
      // or the next page would light a row nobody saved.
      waiting.current = null;
      arrived.current = null;
      return;
    }
    if (fresh === null) return;
    if (waiting.current) {
      const { isNew } = waiting.current;
      waiting.current = null;
      flash(fresh, isNew);
    } else {
      arrived.current = { id: fresh, at: Date.now() };
    }
  }, [ids, flash]);

  return flashClass;
}
