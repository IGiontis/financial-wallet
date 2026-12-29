import { describe, expect, it } from "vitest";
import { byMonth, monthPlace } from "./monthPlaces";

const NOW = new Date(2026, 8, 9, 14, 30); // 9 September 2026, in the afternoon
interface Row { id: string; on?: Date; done?: boolean }
const group = (rows: Row[]) => byMonth(rows, (r) => r.on, NOW, (r) => !!r.done);

describe("where a date stands", () => {
  it("counts yesterday as past, and today, from its first minute, as still in hand", () => {
    expect(monthPlace(new Date(2026, 8, 8, 23, 59), NOW)).toBe("overdue");
    expect(monthPlace(new Date(2026, 8, 9), NOW)).toBe("2026-09");
    expect(monthPlace(undefined, NOW)).toBe("none");
  });

  it("draws the line at the month, and tells one year's month from the next's", () => {
    expect(monthPlace(new Date(2026, 8, 30, 23, 59), NOW)).toBe("2026-09");
    expect(monthPlace(new Date(2026, 9, 1), NOW)).toBe("2026-10");
    expect(monthPlace(new Date(2027, 9, 1), NOW)).toBe("2027-10");
  });
});

describe("a list by month", () => {
  it("late first, the months soonest first, the undated after them, the finished last whatever their date", () => {
    const groups = group([
      { id: "done", on: new Date(2027, 2, 1), done: true },
      { id: "undated" },
      { id: "oct 2028", on: new Date(2028, 9, 5) },
      { id: "mar a", on: new Date(2027, 2, 31) },
      { id: "late", on: new Date(2026, 5, 1) },
      { id: "june", on: new Date(2027, 5, 1) },
      { id: "mar b", on: new Date(2027, 2, 1) },
    ]);
    expect(groups.map((g) => [g.id, g.rows.map((r) => r.id)])).toEqual([
      ["overdue", ["late"]],
      ["2027-03", ["mar a", "mar b"]],
      ["2027-06", ["june"]],
      ["2028-10", ["oct 2028"]],
      ["none", ["undated"]],
      ["done", ["done"]],
    ]);
    expect(groups.map((g) => g.month)).toEqual([undefined, new Date(2027, 2, 1), new Date(2027, 5, 1), new Date(2028, 9, 1), undefined, undefined]);
  });

  it("three years of days: each row once, under its own month and year", () => {
    const rows = Array.from({ length: 1100 }, (_, i): Row => ({ id: `d${i}`, on: new Date(2026, 8, 9 + ((i * 367) % 1100)) }));
    const groups = group(rows);
    expect(groups.flatMap((g) => g.rows)).toHaveLength(rows.length);
    for (const { month, rows: own } of groups) for (const r of own) expect([r.on!.getFullYear(), r.on!.getMonth()]).toEqual([month!.getFullYear(), month!.getMonth()]);
    const starts = groups.map((g) => g.month!.getTime());
    expect(starts).toEqual([...new Set(starts)].sort((a, b) => a - b));
  });

  it("nothing makes nothing", () => expect(group([])).toEqual([]));
});
