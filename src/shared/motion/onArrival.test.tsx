import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOTION_KEY } from "../hooks/useMotionEffects";
import { Arrival } from "./Arrival";
import { ARRIVE_MS, useDrawnChart, useGrow } from "./onArrival";
import { RollingFigure } from "./RollingFigure";

type Watch = (ratio: number) => void;
let watched: Watch[] = [];
const cancel = vi.fn();
const animate = vi.fn((_frames: Keyframe[], _options: unknown) => ({ cancel }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  localStorage.clear();
  watched = [];
  vi.clearAllMocks();
  Element.prototype.animate = animate as unknown as typeof Element.prototype.animate;
  // The device asks for less motion throughout: all of this plays all the same.
  window.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      tell: Watch;
      constructor(then: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {
        this.tell = (ratio) => then([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]);
      }
      observe() {
        watched.push(this.tell);
      }
      disconnect() {
        watched = watched.filter((tell) => tell !== this.tell);
      }
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "animate");
});

const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const see = (ratio = 1) => act(() => watched.forEach((tell) => tell(ratio)));
const counter = () => document.querySelector("p [aria-hidden]")?.textContent;
const figure = (text: string) => (
  <Arrival>
    <p data-testid="p">
      <RollingFigure>{text}</RollingFigure>
    </p>
  </Arrival>
);

describe("a figure that arrives", () => {
  it("waits at zero until it is seen, counts up, and is plain text at the end", () => {
    render(figure("800,00 €"));
    expect(counter()).toBe("0,00 €");
    pass(5000);
    see(0.1);
    pass(500);
    expect(counter()).toBe("0,00 €");
    see();
    let last = 0;
    for (let ms = 0; ms < ARRIVE_MS - 100; ms += 100) {
      pass(100);
      const now = Number(counter()?.replace(/[^\d]/g, ""));
      expect(now).toBeGreaterThan(last);
      expect(now).toBeLessThanOrEqual(80000);
      last = now;
    }
    pass(300);
    expect(screen.getByTestId("p").innerHTML).toBe("800,00 €");
  });

  it("is read whole from the start", () => {
    render(figure("800,00 €"));
    expect(screen.getByText("800,00 €")).not.toHaveAttribute("aria-hidden");
  });

  it("changed while it counts, ends on the new figure without turning its digits", () => {
    const { rerender } = render(figure("800,00 €"));
    see();
    pass(300);
    rerender(figure("900,00 €"));
    pass(ARRIVE_MS);
    expect(screen.getByTestId("p").innerHTML).toBe("900,00 €");
    expect(document.querySelector("[data-strip]")).toBeNull();
  });

  it("is simply there with «Κινούμενα εφέ» off, in a browser that cannot tell, and outside the two pages", () => {
    localStorage.setItem(MOTION_KEY, "off");
    const { unmount } = render(figure("800,00 €"));
    expect(screen.getByTestId("p").innerHTML).toBe("800,00 €");
    unmount();
    localStorage.clear();
    vi.stubGlobal("IntersectionObserver", undefined);
    render(figure("800,00 €"));
    expect(screen.getByTestId("p").innerHTML).toBe("800,00 €");
    render(<b data-testid="b"><RollingFigure>5 €</RollingFigure></b>);
    expect(screen.getByTestId("b").innerHTML).toBe("5 €");
  });
});

describe("what a page draws", () => {
  function Bar() {
    return <i ref={useGrow("across")} />;
  }

  it("a bar of our own waits transparent until seen, then grows; gone, it lets go", () => {
    const { unmount } = render(<Arrival><Bar /></Arrival>);
    // Never clipped while it waits: a browser would not count it as on screen, and it would wait for ever.
    expect(animate.mock.calls.map(([frames]) => frames)).toEqual([[{ opacity: 0 }, { opacity: 0 }]]);
    see();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[1][0]).toEqual([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }]);
    see();
    expect(animate).toHaveBeenCalledTimes(2);
    unmount();
    expect(cancel).toHaveBeenCalledTimes(2);
    render(<Bar />);
    expect(animate).toHaveBeenCalledTimes(2);
  });

  function Chart() {
    const [box, arriving] = useDrawnChart();
    return <div ref={box} data-testid="chart">{`${arriving.hide} ${arriving.isAnimationActive}`}</div>;
  }

  it("a chart hides its marks until seen, draws them once, and then changes in place", () => {
    render(<Arrival><Chart /></Arrival>);
    const chart = screen.getByTestId("chart");
    expect(chart).toHaveTextContent("true false");
    see();
    expect(chart).toHaveTextContent("false true");
    pass(ARRIVE_MS + 100);
    expect(chart).toHaveTextContent("false false");
    see();
    expect(chart).toHaveTextContent("false false");
  });

  it("a chart outside the two pages is simply there", () => {
    render(<Chart />);
    expect(screen.getByTestId("chart")).toHaveTextContent("false false");
  });
});
