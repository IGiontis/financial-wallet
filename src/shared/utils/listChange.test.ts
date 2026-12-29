import { describe, expect, it } from "vitest";
import { entriesChange, idsChange } from "./listChange";

describe("a change of ids, on a list another device has changed", () => {
  it.each([
    ["one added", ["a"], ["a", "b"], ["a", "phone"], ["a", "phone", "b"]],
    ["one taken out", ["a", "b"], ["a"], ["a", "b", "phone"], ["a", "phone"]],
    ["all taken out: only the ones that were here", ["a", "b"], [], ["a", "b", "phone"], ["phone"]],
    ["added there too: once", [], ["b"], ["b"], ["b"]],
    ["taken out there, untouched here: stays out", ["a", "b"], ["a", "b", "c"], ["b"], ["b", "c"]],
    ["nothing stored, or no list", [], ["b"], "nonsense", ["b"]],
  ])("%s", (_what, from, to, stored, expected) => {
    const change = idsChange(from, to);
    expect(change(stored)).toEqual(expected);
    // Made twice, it is made once.
    expect(change(change(stored))).toEqual(expected);
    expect(change(from)).toEqual(to);
  });
});

describe("a change of a map's entries, on one another device has changed", () => {
  it("sets the ones changed, takes out the ones gone, leaves the rest as stored", () => {
    const change = entriesChange<string>({ a: "1d", b: "3d", c: "5d" }, { a: "1d", b: "1m" });
    const stored = { a: "6m", b: "3d", c: "5d", phone: "2d" };
    expect(change(stored)).toEqual({ a: "6m", b: "1m", phone: "2d" });
    expect(change(change(stored))).toEqual(change(stored));
    expect(change({ a: "1d", b: "3d", c: "5d" })).toEqual({ a: "1d", b: "1m" });
  });
});
