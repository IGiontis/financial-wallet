import { cloneElement, type ComponentProps, type ReactElement } from "react";
import { describe, it, expect, vi, beforeAll } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import i18n from "../../../i18n";
import type { ChartDataPoint } from "../overviewUtils";
import CashFlowChart from "./CashFlowChart";

// The bars drawn and the words over them. The tests' browser measures nothing: the chart is given a size, and its
// bars stand at once instead of growing.

vi.mock("recharts", async (original) => {
  const actual = await original<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width: number; height: number }> }) => cloneElement(children, { width: 600, height: 280 }),
    Bar: (props: ComponentProps<typeof actual.Bar>) => <actual.Bar {...props} isAnimationActive={false} />,
  };
});

const money = (n: number) => `€${n.toFixed(2)}`;
const point = (label: string, over: Partial<ChartDataPoint> = {}): ChartDataPoint => ({ label, income: 0, expenses: 0, investments: 0, goals: 0, fromGoals: 0, investmentsNet: 0, goalsNet: 0, ...over });

const renderChart = (data: ChartDataPoint[], props: Partial<Parameters<typeof CashFlowChart>[0]> = {}) => render(<CashFlowChart data={data} formatCurrency={money} {...props} />).container;
/** The bars drawn, by the colour that says what they are. */
const bars = (container: HTMLElement) => [...container.querySelectorAll(".recharts-bar path")].map((p) => p.getAttribute("fill"));
const height = (container: HTMLElement, fill: string) => {
  const d = container.querySelector(`.recharts-bar path[fill="${fill}"]`)!.getAttribute("d")!;
  // The straight side and the rounded corner on top of it.
  const [, radius] = d.match(/a([\d.]+)/)!;
  const [, side] = d.match(/ v([\d.]+) h/)!;
  return Number(radius) + Number(side);
};
const ticks = (container: HTMLElement) => [...container.querySelectorAll(".recharts-yAxis-tick-labels text")].map((t) => t.textContent);
/** What the first group of bars says under the pointer, a row at a time. */
const pointAt = async (container: HTMLElement) => {
  fireEvent.mouseMove(container.querySelector(".recharts-wrapper")!, { clientX: 300, clientY: 100 });
  const card = await waitFor(() => {
    const shown = container.querySelector(".recharts-tooltip-wrapper > div");
    if (!shown) throw new Error("nothing under the pointer");
    return shown;
  });
  return [...card.children].map((row) => row.textContent);
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the bars", () => {
  it("one for each kind that moved, nothing for a zero", () => {
    expect(bars(renderChart([point("Sep", { income: 1000, expenses: 500, goals: 100 })]))).toEqual(["var(--color-income)", "var(--color-expense)", "var(--color-goal)"]);
  });

  it("as tall as their figures: 500 is half of 1,000", () => {
    const container = renderChart([point("Sep", { income: 1000, expenses: 500 })]);
    expect(height(container, "var(--color-expense)") / height(container, "var(--color-income)")).toBeCloseTo(0.5, 5);
  });

  it("money out of goals has no bar of its own", () => {
    expect(bars(renderChart([point("Sep", { expenses: 500, fromGoals: 300 })]))).toEqual(["var(--color-expense)"]);
  });
});

describe("the scale", () => {
  it("in full on a wide screen, short on a phone", () => {
    const data = [point("Sep", { income: 2000 })];
    expect(ticks(renderChart(data))).toEqual(["€0.00", "€500.00", "€1000.00", "€1500.00", "€2000.00"]);
    expect(ticks(renderChart(data, { compact: true }))).toEqual(["0", "500", "1.0k", "1.5k", "2.0k"]);
  });

  it("tens of thousands without a decimal, millions with one", () => {
    expect(ticks(renderChart([point("Sep", { income: 40_000 })], { compact: true }))).toEqual(["0", "10k", "20k", "30k", "40k"]);
    expect(ticks(renderChart([point("Sep", { income: 2_000_000 })], { compact: true }))).toEqual(["0", "500k", "1.0M", "1.5M", "2.0M"]);
  });
});

describe("the month's fixed part", () => {
  const lines = (container: HTMLElement) => [...container.querySelectorAll(".recharts-reference-line line")].map((l) => l.getAttribute("stroke"));
  const data = [point("Sep", { income: 1000, expenses: 500 })];

  it("a line for the income and one for the bills, in view even above every bar", () => {
    const container = renderChart(data, { fixed: { income: 1700, bills: 620 } });
    expect(lines(container)).toEqual(["var(--color-income)", "var(--color-expense)"]);
    expect(parseFloat(ticks(container).at(-1)!.slice(1))).toBeGreaterThanOrEqual(1700);
  });

  it("none for what is not there, none for bars that are not months", () => {
    expect(lines(renderChart(data, { fixed: { income: 0, bills: 620 } }))).toEqual(["var(--color-expense)"]);
    expect(lines(renderChart(data))).toEqual([]);
  });
});

describe("under the pointer", () => {
  it("what came in, what went out, and what is left of it", async () => {
    // 1,800 − 700 − 200 − 100 + 50 = 850.
    expect(await pointAt(renderChart([point("Sep 2026", { income: 1800, expenses: 700, investments: 200, goals: 100, fromGoals: 50 })]))).toEqual([
      "Sep 2026",
      "Income€1800.00",
      "Expenses€700.00",
      "Invested€200.00",
      "Goals€100.00",
      "From goals€50.00",
      "Money left+€850.00",
    ]);
  });

  it("income and expenses always, the rest only when there is some; a loss has no plus", async () => {
    expect(await pointAt(renderChart([point("Aug 2026", { expenses: 320 })]))).toEqual(["Aug 2026", "Income€0.00", "Expenses€320.00", "Money left€-320.00"]);
  });
});
