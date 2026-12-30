import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { SteadyScreens } from "./SteadyScreens";
import { setMotionEffects } from "../hooks/useMotionEffects";

// A window's other view comes in from the side it is on: further in from the right, back from the left.

const moved: { what: string; from: string }[] = [];
const Window = ({ step, depth, title = "Water" }: { step: string; depth: number; title?: string }) => (
  <div className="modal-content">
    <SteadyScreens step={step} depth={depth} />
    <h5 className="modal-title">{title}</h5>
    <div className="modal-body">
      <p>{step}</p>
    </div>
    <div className="modal-footer">
      <button>Pay</button>
    </div>
  </div>
);

beforeEach(() => {
  moved.length = 0;
  setMotionEffects(true);
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    moved.push({ what: this.textContent!, from: String(frames[0].transform) });
    return { cancel: vi.fn() } as unknown as Animation;
  } as unknown as typeof HTMLElement.prototype.animate;
});
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

it("opens still, goes in from the right and back from the left", () => {
  const { rerender } = render(<Window step="read" depth={0} />);
  expect(moved).toEqual([]);
  rerender(<Window step="actions" depth={1} title="Actions" />);
  expect(moved).toEqual([
    { what: "actions", from: "translateX(36px)" },
    { what: "Pay", from: "translateX(36px)" },
    { what: "Actions", from: "translateX(36px)" },
  ]);
  moved.length = 0;
  rerender(<Window step="read" depth={0} />);
  expect(moved.map((m) => m.from)).toEqual(Array(3).fill("translateX(-36px)"));
});

it("a title that stays the same stands still", () => {
  const { rerender } = render(<Window step="menu" depth={0} />);
  rerender(<Window step="date" depth={1} />);
  expect(moved.map((m) => m.what)).toEqual(["date", "Pay"]);
});

it("does not move with the motion turned off", () => {
  setMotionEffects(false);
  const { rerender } = render(<Window step="read" depth={0} />);
  rerender(<Window step="actions" depth={1} />);
  expect(moved).toEqual([]);
});
