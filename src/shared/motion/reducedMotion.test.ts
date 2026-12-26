import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersReducedMotion } from "./reducedMotion";

const asking = (reduce: boolean) => (query: string) => ({ matches: reduce && query === "(prefers-reduced-motion: reduce)" });
afterEach(() => vi.unstubAllGlobals());

describe("prefersReducedMotion", () => {
  it("reads the device's wish", () => {
    vi.stubGlobal("window", { matchMedia: asking(true) });
    expect(prefersReducedMotion()).toBe(true);
    vi.stubGlobal("window", { matchMedia: asking(false) });
    expect(prefersReducedMotion()).toBe(false);
  });

  it("counts a browser that cannot be asked as no wish at all", () => {
    vi.stubGlobal("window", {});
    expect(prefersReducedMotion()).toBe(false);
    vi.stubGlobal("window", undefined);
    expect(prefersReducedMotion()).toBe(false);
  });
});
