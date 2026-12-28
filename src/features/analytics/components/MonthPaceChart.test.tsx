import { cloneElement, type ComponentProps, type ReactElement } from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import type { PacePoint } from "../analyticsUtils";
import MonthPaceChart from "./MonthPaceChart";

// This month's line, the colour under it and the dot on today. The tests' browser measures nothing: the chart is given a size.

vi.mock("recharts", async (original) => {
  const actual = await original<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width: number; height: number }> }) => cloneElement(children, { width: 600, height: 280 }),
    Area: (props: ComponentProps<typeof actual.Area>) => <actual.Area {...props} isAnimationActive={false} />,
    Line: (props: ComponentProps<typeof actual.Line>) => <actual.Line {...props} isAnimationActive={false} />,
  };
});

/** A month of four days; this one has come as far as `upTo`. */
const days = (upTo: number): PacePoint[] => [100, 200, 300, 400].map((amount, i) => ({ day: i + 1, current: i < upTo ? amount : null, previous: amount / 2 })) as PacePoint[];
const draw = (upTo: number) => render(<MonthPaceChart data={days(upTo)} formatCurrency={(n) => `€${n.toFixed(2)}`} />).container;
const dots = (container: HTMLElement) => [...container.querySelectorAll<SVGCircleElement>(".recharts-area-dots circle")];

describe("the month's pace", () => {
  it("one dot, on the last day that has come", () => {
    const container = draw(2);
    const [dot, ...more] = dots(container);
    expect(more).toEqual([]);
    // Where the line itself ends.
    const end = container.querySelector(".recharts-area-curve")!.getAttribute("d")!.match(/[\d.]+/g)!.slice(-2).map(Number);
    expect([Number(dot.getAttribute("cx")), Number(dot.getAttribute("cy"))]).toEqual([expect.closeTo(end[0], 1), expect.closeTo(end[1], 1)]);
    // A month that is over has it on its last day, further along.
    const [last] = dots(draw(4));
    expect(Number(dot.getAttribute("cx"))).toBeLessThan(Number(last.getAttribute("cx")));
  });

  it("no dot before the first day's figure", () => {
    expect(dots(draw(0))).toEqual([]);
  });

  it("the colour is under this month's line alone, and is the one the chart defines", () => {
    const container = draw(3);
    const fills = [...container.querySelectorAll(".recharts-area-area")].map((p) => p.getAttribute("fill"));
    expect(fills).toEqual([`url(#${container.querySelector("linearGradient")!.id})`]);
    expect(container.querySelectorAll(".recharts-line")).toHaveLength(1);
  });
});
