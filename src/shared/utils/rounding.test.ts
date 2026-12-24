import { describe, expect, it } from "vitest";
import { floorCents, wholePercent } from "./rounding";

describe("wholePercent", () => {
  it("every whole share of 100 is itself: 29, 57 and 58 were one short", () => {
    for (let n = 0; n <= 100; n++) expect(wholePercent((n / 100) * 100)).toBe(n);
  });

  it("is cut, not rounded: almost there is not there", () => {
    expect(wholePercent(99.99)).toBe(99);
    // One cent short of 100,000.
    expect(wholePercent((99999.99 / 100000) * 100)).toBe(99);
  });
});

describe("floorCents", () => {
  it("every amount to the cent is itself, against counting in whole cents", () => {
    for (let cents = 0; cents <= 10_000; cents++) expect(floorCents(cents / 100)).toBe(Number((cents / 100).toFixed(2)));
  });

  it("a share cut to the cent never adds up to more than there is, nor a cent short of it for each part", () => {
    for (const [cents, parts] of [[10_000, 3], [29, 1], [5, 7], [123_456, 31]]) {
      const share = floorCents(cents / 100 / parts);
      const whole = Math.round(share * 100) * parts;
      expect(whole).toBeLessThanOrEqual(cents);
      expect(cents - whole).toBeLessThan(parts);
    }
  });
});
