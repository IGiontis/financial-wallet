import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOTION_KEY } from "../hooks/useMotionEffects";
import { RowsShift } from "./RowsShift";
import { StepSlide } from "./StepSlide";

let calls: { text: string; from: Keyframe }[] = [];
const cancel = vi.fn();
let lessMotion = false;
beforeEach(() => {
  localStorage.clear();
  calls = [];
  cancel.mockReset();
  lessMotion = false;
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    calls.push({ text: this.textContent ?? "", from: frames[0] });
    return { cancel } as unknown as Animation;
  } as unknown as typeof HTMLElement.prototype.animate;
  window.matchMedia = ((query: string) => ({ matches: lessMotion && query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  // Every row is 50px tall, where it stands among its own.
  HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const top = [...(this.parentElement?.children ?? [])].indexOf(this) * 50;
    return { top, left: 0, bottom: top + 50, right: 100, width: 100, height: 50 } as DOMRect;
  };
});
afterEach(() => {
  for (const name of ["animate", "getClientRects", "getBoundingClientRect"]) Reflect.deleteProperty(HTMLElement.prototype, name);
});

describe("StepSlide", () => {
  const month = (at: number) => <StepSlide at={at}>{`month ${at}`}</StepSlide>;

  it("arrives still, comes from the right going forward and from the left going back", () => {
    const { rerender } = render(month(1));
    expect(calls).toEqual([]);
    rerender(month(2));
    rerender(month(2));
    rerender(month(1));
    expect(calls).toEqual([
      { text: "month 2", from: { opacity: 0, transform: "translateX(36px)" } },
      { text: "month 1", from: { opacity: 0, transform: "translateX(-36px)" } },
    ]);
  });

  it("a second step does not wait for the first, and a dialog's body gets its scrolling back", () => {
    const inDialog = (at: number) => <div className="modal-body">{month(at)}</div>;
    const { rerender } = render(inDialog(1));
    const body = document.querySelector<HTMLElement>(".modal-body")!;
    rerender(inDialog(2));
    rerender(inDialog(3));
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.style.overflowX).toBe("hidden");
    rerender(<div className="modal-body" />);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(body.style.overflowX).toBe("");
  });

  it("only fades with less motion asked for, and does nothing with «Κινούμενα εφέ» off", () => {
    lessMotion = true;
    const { rerender } = render(month(1));
    rerender(month(2));
    expect(calls.map((c) => c.from)).toEqual([{ opacity: 0 }]);
    localStorage.setItem(MOTION_KEY, "off");
    rerender(month(3));
    expect(calls).toHaveLength(1);
  });

  it("is words in a line when asked", () => {
    const title = (at: number, name: string) => (
      <h2>
        <StepSlide inline at={at}>
          {name}
        </StepSlide>
      </h2>
    );
    const { rerender } = render(title(7, "July"));
    expect(screen.getByRole("heading", { name: "July" }).firstElementChild?.tagName).toBe("SPAN");
    rerender(title(8, "August"));
    expect(calls).toEqual([{ text: "August", from: { opacity: 0, transform: "translateX(12px)" } }]);
  });
});

describe("RowsShift", () => {
  const list = (by: string, rows: string[]) => (
    <RowsShift by={by}>
      <ul>
        {rows.map((id) => (
          <li key={id} className={`row mk-goals-${id}`}>
            {id}
          </li>
        ))}
      </ul>
    </RowsShift>
  );

  it("sorted: each row slides from where it was; one that has not moved stays", () => {
    const { rerender } = render(list("name", ["a", "b", "c"]));
    rerender(list("amount", ["c", "b", "a"]));
    expect(calls).toEqual([
      { text: "c", from: { transform: "translate(0px, 100px)" } },
      { text: "a", from: { transform: "translate(0px, -100px)" } },
    ]);
  });

  it("filtered: the ones that stay close up, the ones that come fade in", () => {
    const { rerender } = render(list("all", ["a", "b"]));
    rerender(list("open", ["b", "c"]));
    expect(calls).toEqual([
      { text: "b", from: { transform: "translate(0px, 50px)" } },
      { text: "c", from: { opacity: 0 } },
    ]);
  });

  it("leaves records that come and go to their own motion", () => {
    const { rerender } = render(list("all", ["a", "b"]));
    rerender(list("all", ["b"]));
    expect(calls).toEqual([]);
  });

  it("only fades with less motion asked for, and does nothing with «Κινούμενα εφέ» off", () => {
    lessMotion = true;
    const { rerender } = render(list("name", ["a", "b"]));
    rerender(list("amount", ["b", "a"]));
    expect(calls.map((c) => c.from)).toEqual([{ opacity: 0 }, { opacity: 0 }]);
    localStorage.setItem(MOTION_KEY, "off");
    rerender(list("name", ["a", "b"]));
    expect(calls).toHaveLength(2);
  });
});
