import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { celebrateSave, grewBy, useSavedFlash } from "./saveFeedback";
import { FADE_MS, UNCLAIMED_MS } from "./dialogFlight";
import { motionClass } from "./listMotion";

/** A row's light, without the mark every row carries for its motion (`mk-…`). */
const lit = (cls: string) => cls.split(" ").filter((c) => c && !c.startsWith("mk-")).join(" ");

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return 0;
  });
  document.body.innerHTML = '<div class="modal show"><div class="modal-content"></div></div>';
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("celebrateSave", () => {
  // R55 (owner's «Α», 2026-12-14): the dialog goes back to its place — a likeness of it, left where it
  // stood with the dimmed page behind, flies into the row it made or changed; with no list of its kind on
  // screen it simply fades where it is.
  it("leaves a likeness of the dialog over the dimmed page, and fades it when no list of its kind is on screen", () => {
    document.body.innerHTML = '<div class="modal show"><div class="modal-content" id="dlg"><p id="field">x</p></div></div><div class="modal-backdrop show"></div>';
    vi.spyOn(document.querySelector(".modal-content")!, "getBoundingClientRect").mockReturnValue({ left: 10, top: 20, width: 300, height: 200, right: 310, bottom: 220, x: 10, y: 20, toJSON: () => ({}) } as DOMRect);
    celebrateSave({ kind: "new", collection: "nobody-shows-this" });
    const layer = document.querySelector(".dialog-flight-layer")!;
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.querySelector(".dialog-flight-veil")).not.toBeNull();
    // The likeness carries no ids of its own: never two of the same in the page.
    expect(layer.querySelector("[id]")).toBeNull();
    expect((layer.querySelector(".dialog-flight-ghost") as HTMLElement).style.width).toBe("300px");
    vi.advanceTimersByTime(FADE_MS + 40);
    expect(document.querySelector(".dialog-flight-layer")).toBeNull();
  });

  it("leaves nothing when no dialog is open", () => {
    document.body.innerHTML = "";
    celebrateSave({ kind: "edit", collection: "x", id: "a" });
    expect(document.querySelector(".dialog-flight-layer")).toBeNull();
  });

  it("is claimed by the list on screen and lands in the record's row, which then lights", () => {
    const { result } = renderHook(() => useSavedFlash("trips", ["a", "b"]));
    document.body.innerHTML = '<div class="modal show"><div class="modal-content" id="dlg"><p id="field">x</p></div></div><div class="modal-backdrop show"></div>';
    vi.spyOn(document.querySelector(".modal-content")!, "getBoundingClientRect").mockReturnValue({ left: 10, top: 20, width: 300, height: 200, right: 310, bottom: 220, x: 10, y: 20, toJSON: () => ({}) } as DOMRect);
    const row = document.createElement("div");
    row.className = motionClass("trips", "b");
    document.body.append(row);
    act(() => celebrateSave({ kind: "edit", collection: "trips", id: "b" }));
    act(() => {
      vi.advanceTimersByTime(UNCLAIMED_MS + 100);
    });
    expect(document.querySelector(".dialog-flight-layer")).toBeNull();
    expect(lit(result.current("b"))).toBe("row-flash");
    // Every row carries its own mark, lit or not, for the motion and the flight to find it.
    expect(result.current("a")).toBe(motionClass("trips", "a"));
  });

  it("throws confetti for a milestone only, and clears it away", () => {
    celebrateSave({ kind: "new", collection: "x" });
    expect(document.querySelector(".mfw-confetti")).toBeNull();
    celebrateSave({ kind: "new", milestone: true });
    expect(document.querySelectorAll(".mfw-confetti__piece").length).toBeGreaterThan(0);
    vi.advanceTimersByTime(2000);
    expect(document.querySelector(".mfw-confetti")).toBeNull();
  });
});

/** The dialog that saved closes, and its fade-out ends. */
const dialogGone = () =>
  act(() => {
    document.querySelector(".modal")?.remove();
    vi.advanceTimersByTime(400);
  });

describe("useSavedFlash", () => {
  it("lights the row the save named, in its own list only — once the dialog has gone", () => {
    const { result } = renderHook(() => useSavedFlash("debts", ["a", "b"]));
    act(() => celebrateSave({ kind: "edit", collection: "transactions", id: "b" }));
    dialogGone();
    expect(lit(result.current("b"))).toBe("");
    document.body.innerHTML = '<div class="modal show"></div>';
    act(() => celebrateSave({ kind: "edit", collection: "debts", id: "b" }));
    act(() => void vi.advanceTimersByTime(3000));
    // Not under the dialog, where nobody would see it…
    expect(lit(result.current("b"))).toBe("");
    dialogGone();
    // …but after it.
    expect(lit(result.current("b"))).toBe("row-flash");
    expect(lit(result.current("a"))).toBe("");
  });

  it("lights the new row when the save did not know its id — arriving after the word", () => {
    const { result, rerender } = renderHook(({ ids }) => useSavedFlash("transactions", ids), { initialProps: { ids: ["a"] } });
    act(() => celebrateSave({ kind: "new", collection: "transactions" }));
    rerender({ ids: ["n", "a"] });
    dialogGone();
    expect(lit(result.current("n"))).toBe("row-flash flash-new");
  });

  it("rings a card rather than washing it", () => {
    const { result } = renderHook(() => useSavedFlash("investmentGoals", ["g"], "card"));
    act(() => celebrateSave({ kind: "edit", collection: "investmentGoals", id: "g" }));
    dialogGone();
    expect(lit(result.current("g"))).toBe("card-flash");
  });

  it("…or drawn a moment before it (an optimistic save)", () => {
    const { result, rerender } = renderHook(({ ids }) => useSavedFlash("transactions", ids), { initialProps: { ids: ["a"] } });
    rerender({ ids: ["n", "a"] });
    act(() => celebrateSave({ kind: "new", collection: "transactions" }));
    dialogGone();
    expect(lit(result.current("n"))).toBe("row-flash flash-new");
    expect(lit(result.current("a"))).toBe("");
  });

  it("does not light a row a filter or the next page brings in, after a save landed out of sight", () => {
    const page1 = ["a", "b", "c", "d"];
    const page2 = ["e", "f", "g", "h"];
    const { result, rerender } = renderHook(({ ids }) => useSavedFlash("transactions", ids), { initialProps: { ids: page1 } });
    act(() => celebrateSave({ kind: "new", collection: "transactions" })); // its row is on another page
    rerender({ ids: page2 }); // the reader turns the page
    dialogGone();
    for (const id of page2) expect(lit(result.current(id))).toBe("");
    rerender({ ids: ["x", ...page2] }); // …and later a row really is added
    dialogGone();
    expect(lit(result.current("x"))).toBe(""); // nobody announced it
  });

  it("forgets a row that arrived long before the save said so", () => {
    const { result, rerender } = renderHook(({ ids }) => useSavedFlash("transactions", ids), { initialProps: { ids: ["a", "b"] } });
    rerender({ ids: ["n", "a", "b"] });
    vi.advanceTimersByTime(2000);
    act(() => celebrateSave({ kind: "new", collection: "transactions" }));
    dialogGone();
    expect(lit(result.current("n"))).toBe("");
  });

  it("stops waiting after five seconds", () => {
    const { result, rerender } = renderHook(({ ids }) => useSavedFlash("transactions", ids), { initialProps: { ids: ["a", "b"] } });
    act(() => celebrateSave({ kind: "new", collection: "transactions" }));
    vi.advanceTimersByTime(6000);
    rerender({ ids: ["n", "a", "b"] });
    dialogGone();
    expect(lit(result.current("n"))).toBe("");
  });
});

describe("grewBy", () => {
  const before = new Set(["a", "b", "c", "d"]);
  it("names the one new row when the list grew", () => expect(grewBy(before, ["n", "a", "b", "c", "d"])).toBe("n"));
  it("says nothing came in when nothing did", () => expect(grewBy(before, ["a", "b"])).toBeNull());
  it("calls a filter or another page a different list", () => {
    expect(grewBy(before, ["e", "f", "g", "h"])).toBeUndefined();
    expect(grewBy(before, ["a", "e", "f"])).toBeUndefined(); // under half kept
    expect(grewBy(before, ["a", "b", "c", "d", "e", "f", "g", "h"])).toBeUndefined(); // > 3 new
  });
});
