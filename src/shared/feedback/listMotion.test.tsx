import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { motionClass, noteLeaving, rowElement, useListMotion } from "./listMotion";
import { holdForList, type DialogLikeness } from "./dialogFlight";
import { MOTION_KEY } from "../hooks/useMotionEffects";

// R55 (owner's «Α», 2026-12-14): a new row pushes the others down, a deleted one turns red and leaves
// while they close the gap. jsdom lays nothing out, so every row is given a place — 50px each, in order —
// and what is checked is what each row is ASKED to do: the animations it is given.

type Call = { text: string; from: string; opacity?: number };
let calls: Call[] = [];
/** A dialog that has just saved one of this list's records, on its way to its row. */
const flying = (): DialogLikeness => ({ layer: document.createElement("div"), ghost: document.createElement("div"), veil: null, rect: {} as DOMRect, done: false });
/** Dialogs "go" when the test says so. */
let gone: (() => void)[] = [];
const whenDialogsGone = (run: () => void) => {
  gone.push(run);
  return () => {};
};

/** One row per group of records: `["a"]`, or `["a", "b"]` for a person with two debts. */
function List({ rows }: { rows: string[][] }) {
  const ids = rows.flat();
  useListMotion("things", ids, whenDialogsGone);
  return (
    <div>
      {rows.map((group) => (
        <p key={group[0]} data-row className={group.map((id) => motionClass("things", id)).join(" ")}>
          {group[0]}
        </p>
      ))}
    </div>
  );
}

const original = HTMLElement.prototype.animate;
beforeEach(() => {
  calls = [];
  gone = [];
  localStorage.removeItem(MOTION_KEY);
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.parentElement ? [...this.parentElement.children].indexOf(this) * 50 : 0;
  });
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    calls.push({ text: this.textContent ?? "", from: String(frames[0].transform ?? ""), opacity: frames[0].opacity as number | undefined });
    return { cancel() {}, finished: Promise.resolve() } as unknown as Animation;
  } as unknown as typeof HTMLElement.prototype.animate;
});
afterEach(() => {
  vi.restoreAllMocks();
  HTMLElement.prototype.animate = original;
  document.body.innerHTML = "";
  localStorage.removeItem(MOTION_KEY);
});

const leaving = () => [...document.querySelectorAll(".row-leaving")].map((el) => el.textContent);

describe("motionClass", () => {
  it("never gives two records one mark: Greek names of the same length stay apart", () => {
    expect(motionClass("payees", "καφες")).not.toBe(motionClass("payees", "ψωμια"));
    expect(motionClass("payees", "a b")).not.toBe(motionClass("payees", "a_b"));
    // And it is a class a selector can ask for as it stands.
    const row = document.createElement("div");
    row.className = motionClass("payees", "ο φουρνος & σια");
    document.body.append(row);
    expect(rowElement("payees", "ο φουρνος & σια")).toBe(row);
  });
});

describe("the rows of a list", () => {
  it("make room for a new one: each slides from where it was", () => {
    const { rerender } = render(<List rows={[["a"], ["b"]]} />);
    rerender(<List rows={[["n"], ["a"], ["b"]]} />);
    expect(calls).toEqual([
      { text: "a", from: "translate(0px, -50px)", opacity: undefined },
      { text: "b", from: "translate(0px, -50px)", opacity: undefined },
    ]);
  });

  it("hide a new one only while a dialog is on its way to it — never one a filter brought", () => {
    const { rerender } = render(<List rows={[["a"]]} />);
    rerender(<List rows={[["n"], ["a"]]} />);
    expect(calls.some((c) => c.opacity === 0)).toBe(false);

    // One on its way to another list is nothing to this one…
    holdForList("others", flying());
    rerender(<List rows={[["k"], ["n"], ["a"]]} />);
    expect(calls.some((c) => c.opacity === 0)).toBe(false);
    // …one on its way here is.
    holdForList("things", flying());
    rerender(<List rows={[["m"], ["k"], ["n"], ["a"]]} />);
    expect(calls.filter((c) => c.opacity === 0).map((c) => c.text)).toEqual(["m"]);
  });

  it("a deleted one stands in its place until the dialog has gone, then leaves, and the rest close the gap", async () => {
    const { rerender } = render(<List rows={[["a"], ["b"], ["c"]]} />);
    noteLeaving([["things", "b"]]);
    rerender(<List rows={[["a"], ["c"]]} />);
    expect(leaving()).toEqual(["b"]);
    // c is held where it was, 50px lower, and has not closed the gap yet.
    expect(calls).toEqual([{ text: "c", from: "translate(0px, 50px)", opacity: undefined }]);

    gone.forEach((run) => run());
    await vi.waitFor(() => expect(leaving()).toEqual([]));
    expect(calls.map((c) => c.text)).toEqual(["c", "b", "c"]);
  });

  it("a failed delete is forgotten: the row does not leave red when something else takes it off", () => {
    const { rerender } = render(<List rows={[["a"], ["b"]]} />);
    noteLeaving([["things", "b"]])();
    rerender(<List rows={[["a"]]} />);
    expect(leaving()).toEqual([]);
  });

  it("a row that stands for two records stays when one of them goes, and is not new when one comes", () => {
    const { rerender } = render(<List rows={[["a", "b"], ["c"]]} />);
    noteLeaving([["things", "b"]]);
    rerender(<List rows={[["a"], ["c"]]} />);
    expect(leaving()).toEqual([]);

    holdForList("things", flying());
    rerender(<List rows={[["a", "d"], ["c"]]} />);
    expect(calls.some((c) => c.opacity === 0)).toBe(false);
  });

  it("do not move for a different list (a filter, another page), nor with «Κινούμενα εφέ» off", () => {
    const { rerender } = render(<List rows={[["a"], ["b"]]} />);
    rerender(<List rows={[["p"], ["q"], ["r"], ["s"], ["a"], ["b"]]} />);
    expect(calls).toEqual([]);
    localStorage.setItem(MOTION_KEY, "off");
    rerender(<List rows={[["n"], ["p"], ["q"], ["r"], ["s"], ["a"], ["b"]]} />);
    expect(calls).toEqual([]);
  });
});
