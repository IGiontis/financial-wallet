import { describe, it, expect } from "vitest";
import { format } from "date-fns";
import { firestoreToDate, firestoreToDateOrUndefined, parseISODay, parseISOMonth, toISODay, toISOMonth } from "./dates";
import { FutureDateError, happenedDayError, happenedLimit, isFutureDay, NOT_IN_FUTURE, refuseFutureDates } from "./dates";
import {
  DATE_LOOKS, dateFormat, daysBetween, endOfDay, formatDay, formatDayMonthWeekday, formatDayNear, formatDayShort, formatDayShortTime, formatMonthName, formatMonthOf,
  formatMonthYear, formatMonthYearCompact, formatMonthYearShort, formatRelativeDays, formatTime, formatWeekdayDay, formatWeekdayDayYear, isToday, monthKey, newestFirst,
  PICKER_DAY, PICKER_MONTH, pickerLocale, sameDay, startOfDay, today as todayOf, tomorrow, type DateLook,
} from "./dates";


describe("parseISODay", () => {
  it("reads the day as local, not UTC", () => {
    // `new Date("2026-09-14")` is UTC midnight, which is 13 Sep anywhere west
    // of Greenwich. This must be the 14th wherever the tests run.
    const date = parseISODay("2026-09-14")!;
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(8);
    expect(date.getDate()).toBe(14);
  });

  it("rejects anything that isn't a plain day string", () => {
    expect(parseISODay("")).toBeNull();
    expect(parseISODay("14/09/2026")).toBeNull();
    expect(parseISODay("2026-09-14T10:00:00Z")).toBeNull();
  });
});

describe("toISODay", () => {
  it("formats from local fields rather than UTC", () => {
    // Late evening local time still belongs to that day, even where the UTC
    // clock has already rolled over.
    expect(toISODay(new Date(2026, 8, 14, 23, 30))).toBe("2026-09-14");
  });

  it("pads single-digit months and days", () => {
    expect(toISODay(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("accepts a Firestore Timestamp", () => {
    const stamp = { toDate: () => new Date(2026, 8, 14) };
    expect(toISODay(stamp)).toBe("2026-09-14");
  });

  it("round-trips with parseISODay", () => {
    expect(toISODay(parseISODay("2026-02-28")!)).toBe("2026-02-28");
  });
});

// Every figure in the app is bucketed by one of these. A date read an hour out is a transaction in the wrong month, and
// nothing on screen says so.

describe("firestoreToDate", () => {
  it("passes a Date straight through, same instant", () => {
    const date = new Date(2026, 8, 14, 13, 45, 30);
    expect(firestoreToDate(date)).toBe(date);
  });

  it("calls toDate() on a real Firestore Timestamp", () => {
    const stamp = { toDate: () => new Date(2026, 8, 14) };
    expect(firestoreToDate(stamp)).toEqual(new Date(2026, 8, 14));
  });

  it("reads a serialized timestamp's seconds", () => {
    // What comes back out of the offline cache or a JSON round-trip.
    const instant = new Date(2026, 8, 14, 10, 30);
    const serialized = { seconds: Math.floor(instant.getTime() / 1000), nanoseconds: 0 };

    expect(firestoreToDate(serialized).getTime()).toBe(Math.floor(instant.getTime() / 1000) * 1000);
  });

  it("accepts a string or a number of milliseconds", () => {
    expect(firestoreToDate(new Date(2026, 8, 14).getTime())).toEqual(new Date(2026, 8, 14));
    expect(firestoreToDate("2026-09-14T00:00:00").getFullYear()).toBe(2026);
  });

  it("falls back to now for nothing at all", () => {
    // Deliberate: a row with no date still has to render somewhere.
    const before = Date.now();
    const fallback = firestoreToDate(undefined).getTime();

    expect(fallback).toBeGreaterThanOrEqual(before);
    expect(firestoreToDate(null).getTime()).toBeGreaterThanOrEqual(before);
  });

  it("keeps a missing date missing when asked to", () => {
    expect(firestoreToDateOrUndefined(undefined)).toBeUndefined();
    expect(firestoreToDateOrUndefined(null)).toBeUndefined();
    expect(firestoreToDateOrUndefined(0)).toBeUndefined();
    expect(firestoreToDateOrUndefined(new Date(2026, 8, 14))).toEqual(new Date(2026, 8, 14));
  });
});

describe("month strings", () => {
  it("reads a month as the first day of it, local", () => {
    const parsed = parseISOMonth("2026-12");

    expect(parsed).toEqual(new Date(2026, 11, 1));
    expect(parsed?.getDate()).toBe(1);
    expect(parsed?.getHours()).toBe(0);
  });

  it("rejects a month that does not exist", () => {
    expect(parseISOMonth("2026-13")).toBeNull();
    expect(parseISOMonth("2026-00")).toBeNull();
    expect(parseISOMonth("2026-9")).toBeNull();
    expect(parseISOMonth("2026")).toBeNull();
    expect(parseISOMonth("")).toBeNull();
  });

  it("formats from local fields, so a month never slips to the previous one", () => {
    // The 1st at midnight is exactly where `toISOString()` would go back a day
    // west of Greenwich, and a season would start a month early.
    expect(toISOMonth(new Date(2026, 0, 1))).toBe("2026-01");
    expect(toISOMonth(new Date(2026, 11, 31, 23, 59))).toBe("2026-12");
    expect(toISOMonth({ toDate: () => new Date(2027, 3, 30) })).toBe("2027-04");
  });

  it("round-trips every month of a year", () => {
    for (let month = 0; month < 12; month++) {
      const key = toISOMonth(new Date(2026, month, 15));
      expect(parseISOMonth(key)).toEqual(new Date(2026, month, 1));
    }
  });
});

describe("isFutureDay", () => {
  const today = new Date(2026, 10, 16, 23, 59);
  it("is false for today and earlier, true from tomorrow", () => {
    expect(isFutureDay("2026-11-16", today)).toBe(false);
    expect(isFutureDay("2025-12-31", today)).toBe(false);
    expect(isFutureDay("2026-11-17", today)).toBe(true);
  });
  it("crosses month and year ends by the calendar, not by string luck", () => {
    expect(isFutureDay("2027-01-01", new Date(2026, 11, 31, 22))).toBe(true);
    expect(isFutureDay("2026-12-31", new Date(2026, 11, 31, 0, 1))).toBe(false);
    expect(isFutureDay("2026-12-01", new Date(2026, 10, 30))).toBe(true);
  });
  it("says nothing about an empty or broken value (the required check does)", () => {
    expect(isFutureDay("", today)).toBe(false);
    expect(isFutureDay("17/11/2026", today)).toBe(false);
  });
});

describe("happenedDayError", () => {
  const today = new Date(2026, 10, 16, 9);
  it("refuses a future day with the shared message, accepts today", () => {
    expect(happenedDayError("2026-11-17", today)).toBe(NOT_IN_FUTURE);
    expect(happenedDayError("2026-11-16", today)).toBeUndefined();
  });
  it("lets an edit keep the future day it already had, but not move to another", () => {
    expect(happenedDayError("2026-11-30", today, "2026-11-30")).toBeUndefined();
    expect(happenedDayError("2026-11-29", today, "2026-11-30")).toBe(NOT_IN_FUTURE);
    expect(happenedDayError("2026-11-10", today, "2026-11-30")).toBeUndefined();
  });
});

describe("refuseFutureDates (the money writers' guard)", () => {
  const now = new Date(2026, 10, 16, 15, 30);
  it("lets through today and, as slack for time zones, tomorrow", () => {
    expect(happenedLimit(now)).toEqual(new Date(2026, 10, 18));
    expect(() => refuseFutureDates([new Date(2026, 10, 16, 23, 59), new Date("2026-11-16"), new Date(2026, 10, 17, 23, 59)], { now })).not.toThrow();
  });
  it("refuses the day after tomorrow and later", () => {
    expect(() => refuseFutureDates([new Date(2026, 10, 18)], { now })).toThrow(FutureDateError);
    expect(() => refuseFutureDates([new Date(2026, 10, 1), new Date(2027, 0, 1)], { now })).toThrow(FutureDateError);
  });
  it("skips what an update leaves out, and reads Firestore timestamps", () => {
    expect(() => refuseFutureDates([undefined, null], { now })).not.toThrow();
    expect(() => refuseFutureDates([{ seconds: new Date(2026, 11, 1).getTime() / 1000, nanoseconds: 0 }], { now })).toThrow(FutureDateError);
  });
  it("lets a whole-record correction keep its stored day", () => {
    expect(() => refuseFutureDates([new Date(2026, 11, 1, 0, 0)], { now, stored: new Date(2026, 11, 1, 14) })).not.toThrow();
    expect(() => refuseFutureDates([new Date(2026, 11, 2)], { now, stored: new Date(2026, 11, 1) })).toThrow(FutureDateError);
  });
});


describe("calendar days", () => {
  it("startOfDay / endOfDay bracket the local day and leave the argument alone", () => {
    const at = new Date(2026, 10, 16, 14, 5, 7);
    expect(startOfDay(at)).toEqual(new Date(2026, 10, 16));
    expect(endOfDay(at)).toEqual(new Date(2026, 10, 16, 23, 59, 59, 999));
    expect(at.getHours()).toBe(14);
  });
  it("today / tomorrow come from the given now, across a month and a year end", () => {
    expect(todayOf(new Date(2026, 11, 31, 23, 59))).toEqual(new Date(2026, 11, 31));
    expect(tomorrow(new Date(2026, 11, 31, 23, 59))).toEqual(new Date(2027, 0, 1));
    expect(tomorrow(new Date(2026, 1, 28, 8))).toEqual(new Date(2026, 2, 1));
  });
  it("sameDay / isToday compare calendar days, and a missing date is never the same", () => {
    expect(sameDay(new Date(2026, 10, 16, 0, 0), new Date(2026, 10, 16, 23, 59))).toBe(true);
    expect(sameDay(new Date(2026, 10, 16, 23, 59), new Date(2026, 10, 17, 0, 0))).toBe(false);
    expect(sameDay(null, new Date())).toBe(false);
    expect(isToday(new Date(2026, 10, 16, 1), new Date(2026, 10, 16, 22))).toBe(true);
    expect(isToday(undefined, new Date())).toBe(false);
  });
  it("daysBetween counts calendar days, not 24-hour blocks, and is signed", () => {
    expect(daysBetween(new Date(2026, 10, 16, 23, 50), new Date(2026, 10, 17, 0, 10))).toBe(1);
    expect(daysBetween(new Date(2026, 10, 17), new Date(2026, 10, 14))).toBe(-3);
    // Across the March clock change (a 23-hour day) and a leap February —
    // counted a second way: 29 (rest of Feb 2028 from the 1st) + 31 (March) = 60.
    expect(daysBetween(new Date(2028, 1, 1), new Date(2028, 3, 1))).toBe(29 + 31);
    expect(daysBetween(new Date(2026, 2, 28), new Date(2026, 2, 30))).toBe(2);
    expect(daysBetween(new Date(2026, 9, 24), new Date(2026, 9, 26))).toBe(2);
  });
  it("monthKey is the local yyyy-MM", () => {
    expect(monthKey(new Date(2026, 0, 31, 23, 30))).toBe("2026-01");
  });
  it("isFutureDay also takes a Date", () => {
    expect(isFutureDay(new Date(2026, 10, 17, 0, 1), new Date(2026, 10, 16, 23))).toBe(true);
    expect(isFutureDay(new Date(2026, 10, 16, 23, 59), new Date(2026, 10, 16, 0))).toBe(false);
  });
});

describe("the shared date looks", () => {
  const d = new Date(2026, 10, 16, 14, 5);
  const everyMonth = Array.from({ length: 12 }, (_, month) => new Date(2026, month, 6, 9, 5));

  it("a full date is «6 Σεπ 2026» / 6 Sep 2026, in every month", () => {
    expect(everyMonth.map((at) => formatDay(at, "el"))).toEqual([
      "6 Ιαν 2026", "6 Φεβ 2026", "6 Μαρ 2026", "6 Απρ 2026", "6 Μαΐ 2026", "6 Ιουν 2026",
      "6 Ιουλ 2026", "6 Αυγ 2026", "6 Σεπ 2026", "6 Οκτ 2026", "6 Νοε 2026", "6 Δεκ 2026",
    ]);
    expect(everyMonth.map((at) => formatDay(at, "en"))).toEqual([
      "6 Jan 2026", "6 Feb 2026", "6 Mar 2026", "6 Apr 2026", "6 May 2026", "6 Jun 2026",
      "6 Jul 2026", "6 Aug 2026", "6 Sep 2026", "6 Oct 2026", "6 Nov 2026", "6 Dec 2026",
    ]);
  });
  it("every look with a day and a short month says them the same way", () => {
    for (const lang of ["el", "en"]) {
      for (const at of everyMonth) {
        const short = formatDayShort(at, lang);
        const month = short.replace("6 ", "");
        expect(formatDay(at, lang)).toBe(`${short} 2026`);
        expect(formatWeekdayDay(at, lang).endsWith(` ${short}`)).toBe(true);
        expect(formatWeekdayDayYear(at, lang)).toBe(`${formatWeekdayDay(at, lang)} 2026`);
        expect(formatDayShortTime(at, lang)).toBe(`${short}, 09:05`);
        expect(formatMonthYearShort(at, lang)).toBe(`${month} 2026`);
        expect(formatMonthYearCompact(at, lang)).toBe(`${month} 26`);
        expect(dateFormat("monthShort", lang).format(at)).toBe(month);
      }
    }
  });
  it("no look writes a dot, a slash or a day of two digits for the 6th", () => {
    for (const look of Object.keys(DATE_LOOKS) as DateLook[]) {
      for (const lang of ["el", "en"]) for (const at of everyMonth) expect(dateFormat(look, lang).format(at), look).not.toMatch(/[./]|\b06\b/);
    }
  });
  it("Greek", () => {
    expect(formatWeekdayDay(d, "el")).toBe("Δευ 16 Νοε");
    expect(formatWeekdayDayYear(d, "el")).toBe("Δευ 16 Νοε 2026");
    expect(formatDayMonthWeekday(d, "el")).toBe("Δευτέρα 16 Νοεμβρίου");
    expect(formatMonthYear(d, "el")).toBe("Νοέμβριος 2026");
    expect(formatMonthName(d, "el")).toBe("Νοέμβριος");
    expect(formatMonthOf(d, "el")).toBe("Νοεμβρίου");
    expect(dateFormat("dayNumber", "el").format(d)).toBe("16");
    expect(formatTime(d, "el")).toBe("14:05");
    expect(formatTime(new Date(2026, 0, 1), "el")).toBe("00:00");
  });
  it("English", () => {
    expect(formatWeekdayDay(d, "en")).toBe("Mon 16 Nov");
    expect(formatWeekdayDayYear(d, "en")).toBe("Mon 16 Nov 2026");
    expect(formatDayMonthWeekday(d, "en")).toBe("Monday 16 November");
    expect(formatMonthYear(d, "en")).toBe("November 2026");
    expect(formatDay(d, undefined)).toBe("16 Nov 2026");
  });
  it("the full names are the ones the platform knows, month by month and day by day", () => {
    for (const [lang, locale] of [["el", "el-GR"], ["en", "en-GB"]]) {
      const say = (options: Intl.DateTimeFormatOptions, at: Date) => new Intl.DateTimeFormat(locale, options).format(at);
      for (const at of everyMonth) {
        expect(formatMonthYear(at, lang)).toBe(say({ month: "long", year: "numeric" }, at));
        expect(`6 ${formatMonthOf(at, lang)}`).toBe(say({ day: "numeric", month: "long" }, at));
        expect(dateFormat("monthNarrow", lang).format(at)).toBe(say({ month: "narrow" }, at));
      }
      for (let day = 1; day <= 7; day++) {
        const at = new Date(2026, 10, day);
        expect(dateFormat("weekday", lang).format(at)).toBe(say({ weekday: "long" }, at));
        expect(dateFormat("weekdayShort", lang).format(at)).toBe(say({ weekday: "short" }, at));
        expect(dateFormat("weekdayNarrow", lang).format(at)).toBe(say({ weekday: "narrow" }, at));
      }
    }
  });
  it("a region in the language changes nothing, and the same formatter comes back", () => {
    expect(formatDay(d, "el-GR")).toBe(formatDay(d, "el"));
    expect(formatDay(d, "en-US")).toBe(formatDay(d, "en"));
    expect(dateFormat("day", "el-GR")).toBe(dateFormat("day", "el"));
  });
  it("a date that is none reads «—»", () => {
    expect(formatDay(new Date(Number.NaN), "el")).toBe("—");
  });
  it("the date field writes the same day and month, and its month grid the same words", () => {
    for (const lang of ["el", "en"]) {
      const locale = pickerLocale(lang);
      for (const at of everyMonth) {
        expect(format(at, PICKER_DAY, { locale })).toBe(formatDay(at, lang));
        expect(format(at, PICKER_MONTH, { locale })).toBe(formatMonthYearShort(at, lang));
        expect(format(at, "LLL", { locale })).toBe(dateFormat("monthShort", lang).format(at));
        expect(format(at, "LLLL", { locale })).toBe(formatMonthName(at, lang));
      }
    }
  });
  it("relative days", () => {
    expect([0, 1, -1, 3, -3].map((n) => formatRelativeDays(n, "en"))).toEqual(["today", "tomorrow", "yesterday", "in 3 days", "3 days ago"]);
    expect(formatRelativeDays(0, "el")).toBe("σήμερα");
    expect(formatRelativeDays(1, "el")).toBe("αύριο");
  });
});

describe("formatDayNear", () => {
  const now = new Date(2026, 0, 2, 0, 30);
  it("leaves the year out within this one, and writes it for any other, two days away or two years", () => {
    expect(formatDayNear(new Date(2026, 11, 31), "el", now)).toBe("31 Δεκ");
    expect(formatDayNear(new Date(2025, 11, 31, 23, 59), "el", now)).toBe("31 Δεκ 2025");
    expect(formatDayNear(new Date(2027, 0, 1), "en", now)).toBe("1 Jan 2027");
    expect(formatDayNear(new Date(2024, 0, 2), "en", now)).toBe("2 Jan 2024");
  });
});

describe("newestFirst", () => {
  it("puts the latest first, keeps the given order within a moment, and leaves the list it was given", () => {
    const at = (id: string, day: number) => ({ id, date: new Date(2026, 11, day) });
    const rows = [at("a", 3), at("b", 31), at("c", 3), at("d", 16)];
    expect(newestFirst(rows, (r) => r.date).map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });
});
