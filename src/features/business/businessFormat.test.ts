import { describe, it, expect } from "vitest";
import { activeLines, businessOf, expenseName, lineName, profitTone, signed } from "./businessFormat";
import type { Business } from "../../shared/types/IndexTypes";

// How «Business» writes a figure and names a line.

const euro = (n: number) => `€${n.toFixed(2)}`;
const cafe: Business = {
  id: "cafe",
  name: "Café",
  incomeLines: [{ id: "till", name: "Till" }, { id: "old", name: "Catering", removed: true }],
  expenseLines: [{ id: "rent", name: "Rent" }],
};
const stall: Business = { id: "stall", name: "Stall", incomeLines: [{ id: "cash", name: "Cash box" }], expenseLines: [] };

describe("a figure with its sign", () => {
  it.each([
    [448.1, "+€448.10"],
    [-150.2, "−€150.20"],
    [0, "€0.00"],
    // What binary fractions leave behind: 0.3 − 0.1 − 0.2 is −0.00000000000000003, which is nothing.
    [0.3 - 0.1 - 0.2, "€0.00"],
    [0.01, "+€0.01"],
    [-0.01, "−€0.01"],
  ])("%d reads %s", (amount, words) => {
    expect(signed(amount, euro)).toBe(words);
  });

  it("a cost given as a positive amount can be told to read as money out, zero still with no sign", () => {
    expect(signed(30.5, euro, "−")).toBe("−€30.50");
    expect(signed(30.5, euro, "+")).toBe("+€30.50");
    expect(signed(0, euro, "−")).toBe("€0.00");
  });

  it("the colour goes with the sign", () => {
    const styles = { positive: "green", negative: "red" };
    expect([448.1, -150.2, 0, 0.3 - 0.1 - 0.2, 0.01, -0.01].map((n) => profitTone(n, styles))).toEqual(["green", "red", "", "", "green", "red"]);
  });
});

describe("what a line is called", () => {
  it("its name in its own business, a line taken off it included", () => {
    expect(lineName(cafe, "till", "gone")).toBe("Till");
    expect(lineName(cafe, "rent", "gone")).toBe("Rent");
    expect(lineName(cafe, "old", "gone")).toBe("Catering");
  });

  it("the fallback for another business's line, no line, or a business deleted", () => {
    expect(lineName(cafe, "cash", "gone")).toBe("gone");
    expect(lineName(cafe, undefined, "gone")).toBe("gone");
    expect(lineName(undefined, "till", "gone")).toBe("gone");
  });

  it("a one-off cost has the name it was written with; a line's cost has the line's, never its own", () => {
    expect(expenseName(cafe, { name: "  Fridge repair " }, "gone")).toBe("Fridge repair");
    expect(expenseName(cafe, { name: "   " }, "gone")).toBe("gone");
    expect(expenseName(cafe, { lineId: "rent", name: "Old rent" }, "gone")).toBe("Rent");
    expect(expenseName(cafe, { lineId: "nowhere", name: "Old rent" }, "gone")).toBe("gone");
  });
});

it("a new closing is offered only the lines still on the business", () => {
  expect(activeLines(cafe.incomeLines).map((l) => l.name)).toEqual(["Till"]);
  // Taken off, not deleted: the business still holds it.
  expect(cafe.incomeLines).toHaveLength(2);
});

it("a business is found by its id, and none is none", () => {
  expect(businessOf([cafe, stall], "stall")).toBe(stall);
  expect(businessOf([cafe, stall], "bar")).toBeUndefined();
  expect(businessOf([cafe, stall], undefined)).toBeUndefined();
});
