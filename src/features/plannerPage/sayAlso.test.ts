import { describe, expect, it } from "vitest";
import type { OccurrenceOverride } from "./plannerActuals";
import { sayAlso } from "./plannerInputs";

describe("one more thing said about the same time", () => {
  it.each<[string, OccurrenceOverride | undefined, OccurrenceOverride, OccurrenceOverride]>([
    ["nothing said before", undefined, { amount: 50 }, { amount: 50 }],
    ["a day, then an amount", { date: "2026-10-05" }, { amount: 1600 }, { date: "2026-10-05", amount: 1600 }],
    ["an amount, then a day", { amount: 1600 }, { date: "2026-10-05" }, { amount: 1600, date: "2026-10-05" }],
    ["another day: the last one counts", { date: "2026-10-05", amount: 1600 }, { date: "2026-10-09" }, { date: "2026-10-09", amount: 1600 }],
    ["told «not yet», it stays so", { state: "waiting" }, { date: "2026-10-05" }, { state: "waiting", date: "2026-10-05" }],
    ["told «not coming», a new day means it is", { state: "skipped" }, { date: "2026-10-05" }, { date: "2026-10-05" }],
    ["what arrived is not what is expected", { state: "received", date: "2026-09-28", amount: 1450 }, { amount: 1600 }, { amount: 1600 }],
  ])("%s", (_name, said, patch, stored) => expect(sayAlso(said, patch)).toStrictEqual(stored));
});
