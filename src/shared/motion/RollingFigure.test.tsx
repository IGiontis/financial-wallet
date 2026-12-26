import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOTION_KEY } from "../hooks/useMotionEffects";
import { RollingFigure } from "./RollingFigure";
import { StepContext } from "./stepContext";

const animate = vi.fn();
let lessMotion = false;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  lessMotion = false;
  animate.mockReset();
  HTMLElement.prototype.animate = animate;
  window.matchMedia = ((query: string) => ({ matches: lessMotion && query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
});

const shown = (text: string, step?: number) => (
  <StepContext value={step}>
    <p data-testid="p">
      <RollingFigure>{text}</RollingFigure>
    </p>
  </StepContext>
);
const strips = () => [...document.querySelectorAll("[data-strip]")].map((el) => el.textContent);
const rest = () => act(() => void vi.runAllTimers());

describe("RollingFigure", () => {
  it("arrives still, as plain text with nothing around it", () => {
    render(shown("720,00 €"));
    expect(screen.getByTestId("p").innerHTML).toBe("720,00 €");
    expect(animate).not.toHaveBeenCalled();
  });

  it("turns only the digits that changed, and is plain text again when they have", () => {
    const { rerender } = render(shown("720,00 €"));
    rerender(shown("900,00 €"));
    expect(strips()).toEqual(["79", "20", "0", ",", "0", "0", " ", "€"]);
    expect(animate).toHaveBeenCalledTimes(2);
    // The figure itself is there all along for a screen reader; what turns over it is not.
    expect(screen.getByText("900,00 €")).toBeInTheDocument();
    expect(document.querySelector("[aria-hidden]")).toHaveTextContent("79");
    rest();
    expect(screen.getByTestId("p").innerHTML).toBe("900,00 €");
  });

  it("lines figures up by their end, so a longer one does not turn every digit", () => {
    const { rerender } = render(shown("950,00 €"));
    rerender(shown("1.050,00 €"));
    expect(strips()).toEqual(["\u00a01", ".", "90", "5", "0", ",", "0", "0", " ", "€"]);
    rerender(shown("1.050,00 €"));
    rest();
    rerender(shown("50,00 €"));
    expect(strips()).toEqual(["5", "0", ",", "0", "0", " ", "€"]);
  });

  it("changed again while turning goes on from there, to the last figure", () => {
    const { rerender } = render(shown("1 €"));
    rerender(shown("2 €"));
    rerender(shown("3 €"));
    expect(strips()[0]).toBe("123");
    rest();
    expect(screen.getByTestId("p").innerHTML).toBe("3 €");
  });

  it("does not turn when what is around it slides in as a whole", () => {
    const { rerender } = render(shown("1 €", 1));
    rerender(shown("2 €", 2));
    expect(screen.getByTestId("p").innerHTML).toBe("2 €");
  });

  it("only fades with less motion asked for, and does nothing with «Κινούμενα εφέ» off", () => {
    lessMotion = true;
    const { rerender } = render(shown("1 €"));
    rerender(shown("2 €"));
    expect(strips()).toEqual([]);
    expect(animate.mock.calls.map(([frames]) => frames)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    rest();
    animate.mockClear();
    localStorage.setItem(MOTION_KEY, "off");
    rerender(shown("3 €"));
    expect(animate).not.toHaveBeenCalled();
    expect(screen.getByTestId("p").innerHTML).toBe("3 €");
  });

  it("draws what is not a figure in words as it is", () => {
    render(<RollingFigure><b>—</b></RollingFigure>);
    expect(screen.getByText("—").tagName).toBe("B");
  });
});
