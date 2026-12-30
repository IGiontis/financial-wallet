import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withinLimit } from "./withinLimit";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("withinLimit", () => {
  it("gives the answer, and leaves no timer behind", async () => {
    await expect(withinLimit(Promise.resolve(7), 3000)).resolves.toBe(7);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives nothing for work that fails", async () => {
    await expect(withinLimit(Promise.reject(new Error("x")), 3000)).resolves.toBeUndefined();
  });

  it("stops waiting at the limit", async () => {
    const answer = withinLimit(new Promise((resolve) => setTimeout(resolve, 3001, 7)), 3000);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(answer).resolves.toBeUndefined();
  });
});
