import { afterEach, describe, expect, it } from "vitest";

import { PAGE_ENTER_MS, pageEnterFrames, prefersReducedMotion, REDUCED_MOTION_QUERY } from "./pageEnter";

const original = window.matchMedia;

const asking = (reduce: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: reduce && query === REDUCED_MOTION_QUERY, media: query })) as unknown as typeof window.matchMedia;
};

afterEach(() => {
  window.matchMedia = original;
});

describe("a page arriving", () => {
  // R56 (owner's «Β», 2026-12-14): a page that took 220ms to fade in from nothing read as a lag.
  // It lights up now — from half seen, a hair above, in about 120ms: there at once, still arriving.
  it("lights up from half seen and a hair above, quickly", () => {
    const [from, to] = pageEnterFrames(false);
    expect(from).toEqual({ opacity: 0.5, top: "-0.25rem" });
    expect(to).toEqual({ opacity: 1, top: "0" });
    expect(PAGE_ENTER_MS).toBeLessThanOrEqual(120);
  });

  // The owner's laptop asks for less motion and he still wants to see a page arrive.
  it("still fades under reduced motion, without moving", () => {
    const frames = pageEnterFrames(true);
    expect(frames.map((f) => f.opacity)).toEqual([0.5, 1]);
    for (const frame of frames) {
      expect(frame).not.toHaveProperty("top");
      expect(frame).not.toHaveProperty("transform");
    }
  });

  it("reads the device's wish", () => {
    asking(true);
    expect(prefersReducedMotion()).toBe(true);
    asking(false);
    expect(prefersReducedMotion()).toBe(false);
  });

  it("counts a browser that cannot be asked as no wish at all", () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia;
    expect(prefersReducedMotion()).toBe(false);
  });
});
