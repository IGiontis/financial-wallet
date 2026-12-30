import { useRef } from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SteadyScreens } from "./SteadyScreens";
import { GROW_MS, useSteadyWindow } from "./steadyWindow";
import { setMotionEffects } from "../hooks/useMotionEffects";

// A window with steps: its top stays, its foot only ever goes down ([wizard:height]).

let tall = 0; // what the step needs; the window is that, or its floor when that is taller
let report: () => void = () => {};
const played: { from: string; to: string; ms: number; done: () => void }[] = [];

const floor = () => parseFloat(screen.getByTestId("window").style.getPropertyValue("--steady-h")) || 0;
const step = (height: number) => {
  tall = height;
  report();
};

function Rail({ step }: { step: string }) {
  const rail = useRef<HTMLDivElement>(null);
  useSteadyWindow(rail, step);
  return <div ref={rail}>{step}</div>;
}
const Window = ({ step }: { step: string }) => (
  <div className="modal-dialog" data-testid="dialog">
    <div className="modal-content" data-testid="window">
      <div className="modal-body" data-testid="body">
        <Rail step={step} />
      </div>
    </div>
  </div>
);

beforeEach(() => {
  tall = 0;
  played.length = 0;
  setMotionEffects(true);
  window.innerWidth = 375;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(fn: () => void) {
        report = fn;
      }
      observe() {}
      disconnect() {
        report = () => {};
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return Math.max(tall, parseFloat(this.style.getPropertyValue("--steady-h")) || 0);
  });
  HTMLElement.prototype.animate = function (frames: Keyframe[], options: KeyframeAnimationOptions) {
    const animation = { onfinish: null as null | (() => void), cancel: vi.fn() };
    played.push({ from: String(frames[0].height), to: String(frames[1].height), ms: Number(options.duration), done: () => animation.onfinish?.() });
    return animation as unknown as Animation;
  } as unknown as typeof HTMLElement.prototype.animate;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

describe("the height of a window with steps", () => {
  it("opens at its own height, grows when a step needs it and never comes back up", () => {
    render(<Window step="a" />);
    step(400);
    expect(floor()).toBe(400);
    expect(played).toEqual([]);

    step(560);
    expect(floor()).toBe(560);
    expect(played).toMatchObject([{ from: "400px", to: "560px", ms: GROW_MS }]);
    played[0].done();

    step(300);
    expect(floor()).toBe(560);
    expect(played).toHaveLength(1);
  });

  it("takes in what grew while it was still moving, once it has arrived", () => {
    render(<Window step="a" />);
    step(400);
    step(500);
    expect(screen.getByTestId("dialog")).toHaveAttribute("data-growing");
    step(620);
    expect(floor()).toBe(500);
    played[0].done();
    expect(floor()).toBe(620);
    expect(played[1]).toMatchObject({ from: "500px", to: "620px" });
    played[1].done();
    expect(screen.getByTestId("dialog")).not.toHaveAttribute("data-growing");
  });

  it("finds its height again when the phone is turned, not when only the screen's height changes", () => {
    render(<Window step="a" />);
    step(600);
    tall = 350;
    window.dispatchEvent(new Event("resize"));
    expect(floor()).toBe(600);
    window.innerWidth = 740;
    window.dispatchEvent(new Event("resize"));
    expect(floor()).toBe(350);
    expect(played).toEqual([]);
  });

  it("goes there at once with «Κινούμενα εφέ» off", () => {
    setMotionEffects(false);
    render(<Window step="a" />);
    step(400);
    step(560);
    expect(floor()).toBe(560);
    expect(played).toEqual([]);
  });

  it("opens each step at its top", () => {
    const { rerender } = render(<Window step="a" />);
    screen.getByTestId("body").scrollTop = 200;
    rerender(<Window step="a" />);
    expect(screen.getByTestId("body").scrollTop).toBe(200);
    rerender(<Window step="b" />);
    expect(screen.getByTestId("body").scrollTop).toBe(0);
  });

  it("is one floor for a form opened inside a window that has its own screens, and stays when the form goes", () => {
    const Menu = ({ form }: { form: boolean }) => (
      <div className="modal-dialog" data-testid="dialog">
        <div className="modal-content" data-testid="window">
          <SteadyScreens step={form ? "edit" : "menu"} depth={form ? 1 : 0} />
          <div className="modal-body" data-testid="body">
            {form && <Rail step="a" />}
          </div>
        </div>
      </div>
    );
    const { rerender } = render(<Menu form={false} />);
    step(300);
    rerender(<Menu form />);
    step(500);
    played[0].done();
    rerender(<Menu form={false} />);
    step(300);
    expect(floor()).toBe(500);
    expect(screen.getByTestId("dialog")).toHaveAttribute("data-steady");
  });

  it("gives the window back as it was when the steps leave it, and leaves a page alone", () => {
    const { rerender } = render(<Window step="a" />);
    step(400);
    const dialog = screen.getByTestId("dialog");
    expect(dialog).toHaveAttribute("data-steady");
    rerender(
      <div className="modal-dialog" data-testid="dialog">
        <div className="modal-content" data-testid="window" />
      </div>,
    );
    expect(dialog).not.toHaveAttribute("data-steady");
    expect(floor()).toBe(0);
    expect(() => render(<Rail step="on a page" />)).not.toThrow();
  });
});

describe("its styles", () => {
  const css = readFileSync("src/index.css", "utf8");
  const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`)).split("}")[0];

  it("hold the top, and never let the floor pass the screen", () => {
    expect(rule(".modal-dialog[data-steady]")).toContain("align-items: flex-start");
    expect(rule(".modal-dialog[data-steady] .modal-content")).toMatch(/min-height: min\(var\(--steady-h, 0px\), var\(--steady-room\)\)/);
  });
});
