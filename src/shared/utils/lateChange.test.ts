import { describe, expect, it } from "vitest";
import { laidOn, same } from "./lateChange";

type Row = { id: string; n?: number };
const a = { id: "a", n: 1 };
const b = { id: "b", n: 2 };

describe("a late change laid on the account's copy", () => {
  it.each<[string, unknown, unknown, unknown, unknown]>([
    // what, the account now, this device before, this device after, together
    ["one added on each", [a, b], [a], [a, { id: "c" }], [a, b, { id: "c" }]],
    ["one deleted here, one added there", [a, b, { id: "c" }], [a, b], [b], [b, { id: "c" }]],
    ["one corrected here, deleted there: stays deleted", [b], [a, b], [{ id: "a", n: 9 }, b], [b]],
    ["the same one corrected on both: this device's, the later", [{ id: "a", n: 5 }], [a], [{ id: "a", n: 7 }], [{ id: "a", n: 7 }]],
    ["corrected there, untouched here: the account's", [{ id: "a", n: 5 }], [a], [a], [{ id: "a", n: 5 }]],
    ["already there, as when it is laid twice", [a, b], [a], [a, b], [a, b]],
    ["nothing before", [a], undefined, [b], [a, b]],
    ["a list of words", ["x", "y"], ["x"], ["z"], ["y", "z"]],
    ["a map", { x: 1, y: 2 }, { x: 1 }, { x: 3, z: 4 }, { x: 3, y: 2, z: 4 }],
    ["a map's word taken back here, another added there", { x: 1, y: 2 }, { x: 1 }, {}, { y: 2 }],
    ["a map's word changed here, taken back there: stays out", {}, { x: 1 }, { x: 2 }, {}],
    ["a list whose entries have no id: whole", [{ n: 1 }], [{ n: 1 }], [{ n: 2 }], [{ n: 2 }]],
    ["no list on the account", "nonsense", [a], [a, b], [a, b]],
    ["one figure", 5, 1, 2, 2],
  ])("%s", (_what, stored, base, value, both) => {
    expect(laidOn(stored, base, value)).toEqual(both);
  });

  it("every mix of what two devices do to three entries: as doing both by hand", () => {
    // Each device does one thing to each entry: nothing, a correction, a deletion; and may add its own.
    const base: Row[] = ["a", "b", "c"].map((id) => ({ id, n: 0 }));
    const acts = [0, 1, 2];
    const made = (code: number[], mark: number, own: string) => [...base.flatMap((row, i) => (code[i] === 2 ? [] : [code[i] === 1 ? { ...row, n: mark } : row])), { id: own }];
    for (const x of acts) for (const y of acts) for (const z of acts) for (const p of acts) for (const q of acts) for (const r of acts) {
      const [here, there] = [[x, y, z], [p, q, r]];
      const both = laidOn(made(there, 5, "there"), base, made(here, 7, "here")) as Row[];
      const expected = base.filter((_, i) => here[i] !== 2 && there[i] !== 2).map((row) => {
        const i = base.indexOf(row);
        return { ...row, n: here[i] === 1 ? 7 : there[i] === 1 ? 5 : 0 };
      });
      expect(both).toEqual([...expected, { id: "there" }, { id: "here" }]);
    }
  });

  it("an entry joins the way its list says", () => {
    expect(laidOn([a], [a], [a, b], (list, entry) => [entry, ...list])).toEqual([b, a]);
  });
});

it("the same whatever the order of the fields, and nothing apart from nothing", () => {
  expect(same({ id: "a", n: 1 }, { n: 1, id: "a" })).toBe(true);
  expect(same([a, b], [b, a])).toBe(false);
  expect(same(undefined, undefined)).toBe(true);
});
