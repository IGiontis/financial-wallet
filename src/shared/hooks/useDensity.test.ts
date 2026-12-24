import { beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { DENSITIES, useDensity } from "./useDensity";

beforeEach(() => localStorage.clear());

describe("useDensity", () => {
  it("opens on «normal», or on the one the page asks for", () => {
    expect(renderHook(() => useDensity("bills")).result.current[0]).toBe("normal");
    expect(renderHook(() => useDensity("bills", "simple")).result.current[0]).toBe("simple");
  });

  it("remembers each page's choice apart", () => {
    const bills = renderHook(() => useDensity("bills"));
    for (const density of DENSITIES) {
      act(() => bills.result.current[1](density));
      expect(renderHook(() => useDensity("bills")).result.current[0]).toBe(density);
    }
    expect(renderHook(() => useDensity("debts")).result.current[0]).toBe("normal");
  });

  it.each(['"huge"', "3", "null", '["simple"]', "broken"])("%s stored is no density: the page opens as if nothing were", (raw) => {
    localStorage.setItem("density:bills", raw);
    expect(renderHook(() => useDensity("bills", "detailed")).result.current[0]).toBe("detailed");
  });
});
