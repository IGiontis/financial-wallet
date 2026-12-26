import { describe, expect, it } from "vitest";

import { PAGE_ENTER_MS, pageEnterFrames } from "./pageEnter";

describe("a page arriving", () => {
  it("lights up from half seen and a hair above, quickly", () => {
    const [from, to] = pageEnterFrames(false);
    expect(from).toEqual({ opacity: 0.5, top: "-0.25rem" });
    expect(to).toEqual({ opacity: 1, top: "0" });
    expect(PAGE_ENTER_MS).toBeLessThanOrEqual(120);
  });

  // A device that asks for less motion must still see a page arrive.
  it("still fades under reduced motion, without moving", () => {
    const frames = pageEnterFrames(true);
    expect(frames.map((f) => f.opacity)).toEqual([0.5, 1]);
    for (const frame of frames) {
      expect(frame).not.toHaveProperty("top");
      expect(frame).not.toHaveProperty("transform");
    }
  });
});
