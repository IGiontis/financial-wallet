import { describe, it, expect, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { tooltipStyle, useChartPalette, withAlpha } from "./useChartPalette";

// The app's colours as plain values, for the chart library that cannot read CSS variables.

const root = document.documentElement;
afterEach(() => {
  root.removeAttribute("style");
  root.removeAttribute("data-bs-theme");
});

describe("the chart colours", () => {
  it("are the theme's own, and change with it", async () => {
    root.style.setProperty("--color-income", " #0a0 ");
    root.style.setProperty("--color-expense", "#a00");
    const { result } = renderHook(() => useChartPalette());
    expect(result.current).toMatchObject({ income: "#0a0", expense: "#a00" });
    // The same six, in the order every chart on the page uses.
    const { primary, expense, income, invest, goal, textSecondary } = result.current;
    expect(result.current.accents).toEqual([primary, expense, income, invest, goal, textSecondary]);

    root.style.setProperty("--color-income", "#7f7");
    await act(async () => root.setAttribute("data-bs-theme", "dark"));
    expect(result.current.income).toBe("#7f7");
    expect(result.current.accents[2]).toBe("#7f7");
  });

  it("a colour the theme does not name still has one: never an empty value", () => {
    const { result } = renderHook(() => useChartPalette());
    const { accents, ...named } = result.current;
    for (const color of [...accents, ...Object.values(named)]) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("a faded colour", () => {
  it("reads both ways of writing a hex, and leaves anything else alone", () => {
    expect(withAlpha("#16a34a", 0.5)).toBe("rgba(22, 163, 74, 0.5)");
    expect(withAlpha(" #fa0 ", 0.2)).toBe("rgba(255, 170, 0, 0.2)");
    expect(withAlpha("rgb(1, 2, 3)", 0.2)).toBe("rgb(1, 2, 3)");
    expect(withAlpha("#zzzzzz", 0.2)).toBe("#zzzzzz");
  });
});

it("the tooltip wears the theme's colours", () => {
  root.style.setProperty("--color-tooltip-bg", "#111111");
  root.style.setProperty("--color-tooltip-text", "#eeeeee");
  const { result } = renderHook(() => useChartPalette());
  expect(tooltipStyle(result.current)).toMatchObject({ backgroundColor: "#111111", textStyle: { color: "#eeeeee" } });
});
