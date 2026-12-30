import { describe, expect, it } from "vitest";
import { shownUnitPrice, typedUnitPrice, unitPriceInBase } from "./fuelPrice";

const inPounds = (n: number) => n * 0.85;
const same = (n: number) => n;

describe("the price of a litre, in any currency", () => {
  it("typed in the base currency it is itself, stored and shown", () => {
    const fuel = { pricePerUnit: 1.799, quantity: 37.23, totalCost: 66.98 };
    expect(unitPriceInBase(fuel)).toBe(1.799);
    expect(shownUnitPrice(fuel, same)).toBe(1.799);
    expect(typedUnitPrice(1.799, 37.23, 66.98, true)).toBe(1.799);
  });

  it("is converted on screen: 1.80 € a litre is £1.53", () => {
    expect(shownUnitPrice({ pricePerUnit: 1.8, quantity: 40, totalCost: 72 }, inPounds)).toBe(1.53);
  });

  it("an old one typed in pounds is told by its total, which is in euro", () => {
    // £1.53 × 40 = £61.20 = 72 €.
    const old = { pricePerUnit: 1.53, quantity: 40, totalCost: 72 };
    expect(unitPriceInBase(old)).toBe(1.8);
    expect(shownUnitPrice(old, inPounds)).toBe(1.53);
    expect(shownUnitPrice(old, same)).toBe(1.8);
  });

  it("one typed in pounds is stored in euro, and makes the same total", () => {
    const stored = typedUnitPrice(1.53, 40, 72, false);
    expect(stored).toBe(1.8);
    expect(unitPriceInBase({ pricePerUnit: stored, quantity: 40, totalCost: 72 })).toBe(1.8);
  });

  it("with no quantity or total there is nothing to tell it by", () => {
    expect(unitPriceInBase({ pricePerUnit: 1.8, quantity: 0, totalCost: 0 })).toBe(1.8);
    expect(typedUnitPrice(1.8, 0, 0, false)).toBe(1.8);
  });
});
