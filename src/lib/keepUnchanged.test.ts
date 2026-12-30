import { describe, expect, it } from "vitest";
import { keepUnchanged } from "./keepUnchanged";

// Read again, a list comes back as new objects. What is equal to what was held must be the held one, or every figure made from it is
// worked out again; what is not must be the new one, or the screen shows an old amount.

type Row = { id: string; amount: number; date: Date; tags?: { name: string }[] };
const row = (id: string, amount: number, day = 1): Row => ({ id, amount, date: new Date(2027, 0, day), tags: [{ name: id }] });
const again = <T,>(value: T): T => structuredClone(value);
const kept = <T,>(before: T, now: T) => keepUnchanged(before, now) as T;

describe("keepUnchanged", () => {
  it("nothing changed: the very same list, rows and dates", () => {
    const held = [row("a", 10), row("b", 20)];
    expect(kept(held, again(held))).toBe(held);
    const account = { workspace: { accounts: [{ id: "x", name: "Alpha" }], opened: new Date(2027, 0, 1), seen: ["p", "q"] }, note: undefined, none: null };
    expect(kept(account, again(account))).toBe(account);
  });

  it("two dates of the same moment are the same one, two moments are not", () => {
    const noon = new Date(2027, 0, 1, 12);
    expect(kept(noon, again(noon))).toBe(noon);
    const later = new Date(noon.getTime() + 1);
    expect(kept(noon, later)).toBe(later);
    const none = new Date(NaN);
    expect(kept(none, new Date(NaN))).toBe(none);
    expect(kept<unknown>(noon, noon.getTime())).toBe(noon.getTime());
  });

  it("a row changed: it alone is new, and only what changed in it", () => {
    const held = [row("a", 10), row("b", 20), row("c", 30)];
    const now = again(held);
    now[1].amount = 25;
    const result = kept(held, now);
    expect(result).toEqual(now);
    expect(result).not.toBe(held);
    expect([result[0], result[2]]).toEqual([held[0], held[2]]);
    expect(result[0]).toBe(held[0]);
    expect(result[2]).toBe(held[2]);
    expect(result[1]).not.toBe(held[1]);
    expect(result[1].date).toBe(held[1].date);
    expect(result[1].tags).toBe(held[1].tags);
  });

  it("a row added on top, removed or moved leaves the others as they were, in a new list", () => {
    const held = [row("a", 10), row("b", 20), row("c", 30)];
    const [a, b, c] = held;
    const added = kept(held, [row("new", 5), ...again(held)]);
    expect(added.map((r) => r.id)).toEqual(["new", "a", "b", "c"]);
    expect(added.slice(1).every((r, i) => r === held[i])).toBe(true);
    const removed = kept(held, again([a, c]));
    expect(removed).toHaveLength(2);
    expect(removed[0]).toBe(a);
    expect(removed[1]).toBe(c);
    const moved = kept(held, again([c, a, b]));
    expect(moved).not.toBe(held);
    expect([moved[0] === c, moved[1] === a, moved[2] === b]).toEqual([true, true, true]);
    // The last one gone: as many equal rows as there are, but a shorter list.
    expect(kept(held, again([a, b]))).toEqual([a, b]);
  });

  it("the same row under another id is another row", () => {
    const held = [row("a", 10)];
    const now = [{ ...again(held[0]), id: "b" }];
    expect(kept(held, now)[0]).toBe(now[0]);
  });

  it("a list without ids goes by place", () => {
    const held = [{ name: "a" }, { name: "b" }];
    const result = kept(held, [{ name: "a" }, { name: "c" }]);
    expect(result[0]).toBe(held[0]);
    expect(result[1]).toEqual({ name: "c" });
  });

  it("a field that came or went counts, even an empty one", () => {
    const held: Record<string, unknown> = { id: "a", amount: 1, note: undefined };
    expect(Object.keys(kept(held, { id: "a", amount: 1 }))).toEqual(["id", "amount"]);
    expect(Object.keys(kept<Record<string, unknown>>({ id: "a", amount: 1 }, held))).toEqual(["id", "amount", "note"]);
    expect("other" in kept<Record<string, unknown>>({ id: "a", note: undefined }, { id: "a", other: undefined })).toBe(true);
    expect(kept<unknown>([], {})).toEqual({});
    expect(kept<unknown>(null, { id: "a" })).toEqual({ id: "a" });
    expect(kept<unknown>({ id: "a" }, null)).toBeNull();
  });

  it("anything else that is an object is taken as new", () => {
    class Stamp {
      ms = 1;
    }
    const now = { at: new Stamp(), names: new Map([["a", 1]]) };
    const result = kept({ at: new Stamp(), names: new Map([["a", 1]]) }, now);
    expect(result.at).toBe(now.at);
    expect(result.names).toBe(now.names);
  });

  it("300 random runs: always equal to what was read, neither side changed, and every untouched row the held one", () => {
    let seed = 7;
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    for (let run = 0; run < 300; run++) {
      const held = Array.from({ length: random(8) }, (_, i) => row(`r${i}`, random(100), 1 + random(28)));
      const now = again(held);
      const touched = new Set<string>();
      for (let step = random(4); step > 0; step--) {
        const at = random(now.length + 1);
        const what = random(5);
        if (what === 0 || !now[at]) now.splice(at, 0, row(`n${run}-${step}`, random(100)));
        else if (what === 1) now.splice(at, 1);
        else if (what === 2) now.push(...now.splice(at, 1));
        else {
          touched.add(now[at].id);
          if (what === 3) now[at].amount += 1;
          else if (now[at].tags) delete now[at].tags;
          else now[at].date = new Date(2028, 0, 1);
        }
      }
      const [heldCopy, nowCopy] = [again(held), again(now)];
      const result = kept(held, now);
      expect(result).toStrictEqual(nowCopy);
      expect(held).toStrictEqual(heldCopy);
      expect(now).toStrictEqual(nowCopy);
      for (const one of result) if (!touched.has(one.id)) expect(held.find((r) => r.id === one.id) ?? one).toBe(one);
      expect(result === held).toBe(JSON.stringify(nowCopy) === JSON.stringify(heldCopy));
    }
  });
});
