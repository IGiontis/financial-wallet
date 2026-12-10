import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { SHELL_GROUP_ATTR, SHELL_SWEEP_MS, SWEEP_EDGE_PX, sweepRadius, useShellGroup } from "./useShellGroup";

// The shell takes the colour of the page's menu group (owner's «Γ», «από το κουμπί», 2026-12-10):
// the attribute on <html> picks the colours (tokens.css); a change spreads from the tap.

function Shell({ path }: { path: string }) {
  useShellGroup(path);
  return (
    <>
      <nav data-shell>menu</nav>
      <header data-shell>bar</header>
    </>
  );
}

const group = () => document.documentElement.getAttribute(SHELL_GROUP_ATTR);
const sweeping = () => Array.from(document.querySelectorAll("[data-shell]")).filter((el) => el.classList.contains("shell-sweeping")).length;

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom lays nothing out: give every piece a box, so it counts as on screen.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 10, top: 20, width: 200, height: 50, right: 210, bottom: 70, x: 10, y: 20, toJSON: () => ({}) } as DOMRect);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute(SHELL_GROUP_ATTR);
});

describe("sweepRadius", () => {
  it("reaches the farthest corner of the screen, and the blend past it", () => {
    // From the left edge, half way down a 1000 × 600 screen: the far corners are √(1000² + 300²) ≈ 1044 away.
    expect(sweepRadius(0, 300, 1000, 600)).toBe(Math.ceil(Math.hypot(1000, 300) + SWEEP_EDGE_PX));
    // From the middle: half the diagonal.
    expect(sweepRadius(500, 300, 1000, 600)).toBe(Math.ceil(Math.hypot(500, 300) + SWEEP_EDGE_PX));
  });
});

describe("useShellGroup", () => {
  it("puts the page's group on <html> at once on the first page, with nothing to sweep", () => {
    render(<Shell path="/goals" />);
    expect(group()).toBe("plan");
    expect(sweeping()).toBe(0);
  });

  it("follows the page into another group, sweeping every shell piece, then lets the layer go", () => {
    const { rerender } = render(<Shell path="/" />);
    expect(group()).toBe("standing");

    act(() => {
      document.dispatchEvent(new PointerEvent("pointerdown", { clientX: 40, clientY: 120 }));
    });
    rerender(<Shell path="/accounts" />);
    expect(group()).toBe("holdings");
    expect(sweeping()).toBe(2);
    // The ring starts at the tap, measured from each piece's own corner (40 − 10, 120 − 20).
    const piece = document.querySelector<HTMLElement>("[data-shell]")!;
    expect(piece.style.getPropertyValue("--sweep-x")).toBe("30px");
    expect(piece.style.getPropertyValue("--sweep-y")).toBe("100px");

    act(() => {
      vi.advanceTimersByTime(SHELL_SWEEP_MS + 60);
    });
    expect(sweeping()).toBe(0);
  });

  it("does not sweep between two pages of the same group", () => {
    const { rerender } = render(<Shell path="/planner" />);
    rerender(<Shell path="/goals" />);
    expect(group()).toBe("plan");
    expect(sweeping()).toBe(0);
  });

  it("leaves the colourway's own shell on a page in no group, and when the frame goes", () => {
    const { rerender, unmount } = render(<Shell path="/debts" />);
    rerender(<Shell path="/settings" />);
    expect(group()).toBeNull();
    rerender(<Shell path="/debts" />);
    expect(group()).toBe("holdings");
    unmount();
    expect(group()).toBeNull();
  });

  it("with no tap to start from, spreads from the left edge, half way down", () => {
    const { rerender } = render(<Shell path="/" />);
    rerender(<Shell path="/transactions" />);
    const piece = document.querySelector<HTMLElement>("[data-shell]")!;
    expect(piece.style.getPropertyValue("--sweep-x")).toBe("-10px");
    expect(piece.style.getPropertyValue("--sweep-y")).toBe(`${window.innerHeight / 2 - 20}px`);
  });
});
