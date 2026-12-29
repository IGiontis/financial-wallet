import { afterEach, describe, expect, it, vi } from "vitest";
import { dayToDate, storedDay, toISODay } from "./dates";

// A day is stored as midnight where it was written. Each case writes on a device in one zone and reads on one in another:
// `TZ` moves the whole process, so the expected day comes from the writer's own calendar and not from the rule under test.

afterEach(() => void vi.unstubAllEnvs());

const ABROAD = ["Europe/Rome", "Europe/London", "Atlantic/Azores", "America/New_York", "America/Los_Angeles", "Asia/Istanbul", "Asia/Dubai", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland"];
const DAY_MS = 86_400_000;
const at = <T,>(zone: string, run: () => T): T => {
  vi.stubEnv("TZ", zone);
  return run();
};
/** Every day of 2020–2029 with the instant a device in `zone` stores for it. */
const days = (zone: string) =>
  at(zone, () => {
    const all: Row[] = [];
    for (let day = 1; ; day++) {
      const date = new Date(2020, 0, day);
      if (date.getFullYear() === 2030) return all;
      all.push({ iso: toISODay(date), ms: date.getTime() });
    }
  });
const utcDays = Array.from({ length: 3653 }, (_, i) => Date.UTC(2020, 0, 1) + i * DAY_MS).map((ms) => ({ iso: new Date(ms).toISOString().slice(0, 10), ms }));
type Row = { iso: string; ms: number };
/** The first few that are not so: enough to see what broke. */
const first = (rows: Row[], isWrong: (row: Row) => boolean) => rows.filter(isWrong).slice(0, 5);
const wrong = (rows: Row[]) => first(rows, ({ iso, ms }) => toISODay(storedDay(new Date(ms))) !== iso);

describe("a day read far from where it was written", () => {
  const greek = days("Europe/Athens");

  it.each(ABROAD)("written in Greece, read in %s: the same day, at its own midnight", (zone) => {
    expect(greek).toHaveLength(3653);
    at(zone, () => {
      expect(wrong(greek)).toEqual([]);
      expect(first(greek, ({ iso, ms }) => storedDay(new Date(ms)).getTime() !== new Date(`${iso}T00:00:00`).getTime())).toEqual([]);
    });
  });

  it("without the rule every one of them is the day before in Rome, London and New York", () => {
    for (const zone of ["Europe/Rome", "Europe/London", "America/New_York"]) at(zone, () => expect(first(greek, ({ iso, ms }) => toISODay(new Date(ms)) === iso)).toEqual([]));
  });

  it.each(["Europe/Athens", ...ABROAD])("an older record at UTC midnight, read in %s: its own day", (zone) => at(zone, () => expect(wrong(utcDays)).toEqual([])));

  it.each(ABROAD)("written and read in %s: untouched", (zone) => {
    const own = days(zone);
    at(zone, () => expect(first(own, ({ ms }) => storedDay(new Date(ms)).getTime() !== ms)).toEqual([]));
  });

  // A form sends the day again as the device's own midnight. East of Greece that is the evening before there: not promised.
  it.each(ABROAD.slice(0, 5))("a record saved again in %s, day untouched, is still that day back in Greece", (zone) => {
    const again = at(zone, () => greek.map(({ iso, ms }) => ({ iso, ms: dayToDate(toISODay(storedDay(new Date(ms)))).getTime() })));
    at("Europe/Athens", () => expect(wrong(again)).toEqual([]));
  });

  it("read twice is read once", () => {
    for (const zone of ABROAD) at(zone, () => expect(first([...greek, ...utcDays], ({ ms }) => storedDay(storedDay(new Date(ms))).getTime() !== storedDay(new Date(ms)).getTime())).toEqual([]));
  });
});

describe("on a device in Greece", () => {
  it("nothing changes: every hour of ten years comes back to the millisecond", () =>
    at("Europe/Athens", () => {
      let moved = 0;
      for (let ms = Date.UTC(2020, 0, 1); ms < Date.UTC(2030, 0, 1); ms += 3_600_000) if (storedDay(new Date(ms)).getTime() !== ms) moved++;
      expect(moved).toBe(0);
    }));
});

describe("what is not a midnight", () => {
  it("keeps its instant: an hour of the day, a second past midnight", () =>
    at("America/New_York", () => {
      for (const iso of ["2026-08-01T15:20:00Z", "2026-07-31T21:00:01Z", "2026-08-01T00:00:00.001Z", "2026-07-31T22:00:00Z", "2026-01-31T21:00:00Z"]) expect(storedDay(new Date(iso)).toISOString()).toBe(new Date(iso).toISOString());
    }));

  it("reads a Timestamp as it reads a Date", () => at("Europe/London", () => expect(toISODay(storedDay({ toDate: () => new Date("2026-07-31T21:00:00Z") }))).toBe("2026-08-01")));
});
