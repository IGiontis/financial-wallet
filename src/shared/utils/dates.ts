import { addDays } from "date-fns";
import { el, enUS, type Locale } from "date-fns/locale";

// Firestore returns Timestamps, though our types annotate these fields as `Date`: every read site must go through this
// helper before using date methods.

export function firestoreToDate(value: unknown): Date {
  if (!value) return new Date();
  if (value instanceof Date) return value;
  // Firestore Timestamp — has a toDate() method
  if (typeof (value as { toDate?: unknown }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate();
  }
  // Plain serialized Timestamp — { seconds, nanoseconds }
  if (typeof (value as { seconds?: unknown }).seconds === "number") {
    return new Date((value as { seconds: number }).seconds * 1000);
  }
  return new Date(value as string | number);
}

/** Same conversion, but a missing value stays missing instead of becoming today. */
export function firestoreToDateOrUndefined(value: unknown): Date | undefined {
  return value ? firestoreToDate(value) : undefined;
}

// ISO day strings, "2026-09-14": what every date field and form holds. Both directions go through local calendar fields:
// `toISOString()` gives the previous day for a local midnight east of Greenwich (Greece), and `new Date("2026-09-14")` is
// UTC midnight, a day early west of it.

/** Parses "yyyy-MM-dd" as a local date. Null for anything else. */
export function parseISODay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(date.getTime()) ? null : date;
}

// The app's one rule for "a day": SAVED as local midnight (`dayToDate`), READ back as the local calendar day (`toISODay`),
// never through `toISOString()` or `new Date("yyyy-MM-dd")` (`dayValues.test.ts`). A record read from the server first gets
// the day it was written with (`storedDay`). Local midnight exists and is unique on both DST Sundays in Greece. Older records at UTC midnight (02:00/03:00 in Greece) still read as the right day.

/** The Date a form stores for a picked "yyyy-MM-dd": local midnight. Anything else gives an Invalid Date, so a writer's own check catches it. */
export function dayToDate(value: string): Date {
  return parseISODay(value) ?? new Date(Number.NaN);
}

const HOUR_MS = 3_600_000;
let athensHour: Intl.DateTimeFormat | undefined;

/** Whether this instant is midnight in Greece, the zone the app's days are mostly written in. */
function isGreekMidnight(date: Date): boolean {
  if (date.getTime() % HOUR_MS !== 0 || (date.getUTCHours() !== 21 && date.getUTCHours() !== 22)) return false;
  athensHour ??= new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Athens", hour: "2-digit", hourCycle: "h23" });
  return Number(athensHour.format(date)) === 0;
}

/**
 * A stored day as the device should hold it: local midnight of the day that was meant. A day is stored as an instant, midnight
 * where it was written, so further west it falls on the day before. Midnight in Greece is that Greek day anywhere; UTC midnight
 * (older records) is that UTC day. Anything else, and everything on a device in Greece, comes back as it is.
 */
export function storedDay(value: unknown): Date {
  const date = firestoreToDate(value);
  if (date.getHours() === 0 && date.getTime() === startOfDay(date).getTime()) return date;
  // Two or three hours before UTC midnight: the Greek day is the next one there.
  if (isGreekMidnight(date)) return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  if (date.getTime() % (24 * HOUR_MS) === 0 && date.getDate() !== date.getUTCDate()) return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return date;
}

/** Formats a Date (or a Firestore Timestamp) as "yyyy-MM-dd" in local time. */
export function toISODay(value: unknown): string {
  const date = firestoreToDate(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Parses "yyyy-MM" as the first day of that month, local. Null for anything else. */
export function parseISOMonth(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const month = Number(match[2]) - 1;
  if (month < 0 || month > 11) return null;
  const date = new Date(Number(match[1]), month, 1);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Formats a Date as "yyyy-MM" in local time. */
export function toISOMonth(value: unknown): string {
  const date = firestoreToDate(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// A record of something that HAPPENED (a transaction, a deposit, a payment, a closing) is dated today or earlier, or it
// would count money that has not moved; PLANNED things may be in the future. Three layers: the calendar (`DateField
// happened`), each form's check (`happenedDayError`), and the money writers in `src/firebase` (`refuseFutureDates`).

/** The i18n key every "happened" date field shows for a day after today. */
export const NOT_IN_FUTURE = "validation.notInFuture";

/** Whether a day is after `now`'s calendar day, on this device. A string that is not an ISO day gives false. */
export function isFutureDay(day: string | Date, now: Date = new Date()): boolean {
  const iso = typeof day === "string" ? day : toISODay(day);
  if (typeof day === "string" && !parseISODay(day)) return false;
  return iso > toISODay(now);
}

/**
 * What stops a "happened" day, as an i18n key, or `undefined`. `stored` is the day the record already has: keeping it is
 * always allowed, even in the future, so an old record can still be corrected in its other fields.
 */
export function happenedDayError(iso: string, today: Date = new Date(), stored?: string): string | undefined {
  if (stored !== undefined && iso === stored) return undefined;
  return isFutureDay(iso, today) ? NOT_IN_FUTURE : undefined;
}

// ─── The data layer's guard ─────────────────────────────────────────────────

/** Thrown by a money writer handed a "happened" date after today. */
export class FutureDateError extends Error {
  readonly date: Date;
  constructor(date: Date) {
    super(`A record of something that happened cannot be dated ${date.toISOString()} — after today.`);
    this.date = date;
    this.name = "FutureDateError";
  }
}

/**
 * The first moment a "happened" record may NOT carry: the start of the day after tomorrow, local time. Tomorrow is let
 * through: older records sit at UTC midnight, and a phone that crossed a time zone may be a day ahead. The forms refuse it.
 */
export function happenedLimit(now: Date = new Date()): Date {
  return startOfDay(addDays(now, 2));
}

/**
 * Refuses, before anything is written, any of `dates` past `happenedLimit`. `undefined`/`null` are skipped: an update that
 * leaves the day alone does not name it. `stored`: the day a rewritten record already had, let through unchanged even if it
 * is in the future.
 */
export function refuseFutureDates(dates: readonly unknown[], { now = new Date(), stored }: { now?: Date; stored?: unknown } = {}): void {
  const limit = happenedLimit(now).getTime();
  const kept = stored == null ? undefined : toISODay(stored);
  for (const value of dates) {
    if (value == null) continue;
    const date = firestoreToDate(value);
    if (Number.isNaN(date.getTime())) continue;
    if (kept !== undefined && toISODay(date) === kept) continue;
    if (date.getTime() >= limit) throw new FutureDateError(date);
  }
}

// Every "which day is it" question goes through these. Pure: each takes the moment it measures from (`now`) instead of
// reading the clock, so a figure built on `useToday()` stays on that one reading. Money code counts with them: local
// calendar fields, whole days rounded across a DST change.

const DAY_MS = 86_400_000;

/** Local midnight of `date`'s calendar day (a new Date; the argument is untouched). */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The last millisecond of `date`'s calendar day, local. */
export function endOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

/** Local midnight of today — of `now`'s day. */
export function today(now: Date = new Date()): Date {
  return startOfDay(now);
}

/** Local midnight of the day after `now`'s. */
export function tomorrow(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

/** Whether two moments fall on the same local calendar day. A missing one never does. */
export function sameDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
  if (!a || !b) return false;
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Whether `date` falls on `now`'s calendar day. */
export function isToday(date: Date | null | undefined, now: Date = new Date()): boolean {
  return sameDay(date, now);
}

/**
 * Whole calendar days from `from` to `to`, negative when `to` is earlier: 23:50 to 00:10 the next morning is 1. Rounded, so
 * the 23- and 25-hour days of a clock change still count as one.
 */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY_MS);
}

/** The rows by their date, the latest first; the ones given are left as they are. */
export const newestFirst = <T>(rows: readonly T[], dateOf: (row: T) => Date): T[] =>
  [...rows].sort((a, b) => firestoreToDate(dateOf(b)).getTime() - firestoreToDate(dateOf(a)).getTime());

/** A month's key, "yyyy-MM", from local fields — the same as `toISOMonth`. */
export function monthKey(value: unknown): string {
  return toISOMonth(value);
}

// The app's ONE set of date looks: nothing outside this file builds a date's text (`dateHelpers.convention.test.ts`). The
// words are written here because browsers abbreviate differently («Σεπ» / «Σεπτ», "Sep" / "Sept").
// `language` is `i18n.resolvedLanguage`; a region such as "el-GR" is fine.

interface DateWords {
  /** Three letters, but for «Ιουν» and «Ιουλ», which three would not tell apart. */
  months: readonly string[];
  /** A month on its own or with only its year: «Σεπτέμβριος». */
  monthNames: readonly string[];
  /** A month inside a date or a phrase (Greek genitive): «Σεπτεμβρίου». */
  monthsOf: readonly string[];
  /** From Sunday, as `Date.getDay()` counts. */
  weekdays: readonly string[];
  weekdaysShort: readonly string[];
}

const ENGLISH_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const WORDS: Record<"el" | "en", DateWords> = {
  el: {
    months: ["Ιαν", "Φεβ", "Μαρ", "Απρ", "Μαΐ", "Ιουν", "Ιουλ", "Αυγ", "Σεπ", "Οκτ", "Νοε", "Δεκ"],
    monthNames: ["Ιανουάριος", "Φεβρουάριος", "Μάρτιος", "Απρίλιος", "Μάιος", "Ιούνιος", "Ιούλιος", "Αύγουστος", "Σεπτέμβριος", "Οκτώβριος", "Νοέμβριος", "Δεκέμβριος"],
    monthsOf: ["Ιανουαρίου", "Φεβρουαρίου", "Μαρτίου", "Απριλίου", "Μαΐου", "Ιουνίου", "Ιουλίου", "Αυγούστου", "Σεπτεμβρίου", "Οκτωβρίου", "Νοεμβρίου", "Δεκεμβρίου"],
    weekdays: ["Κυριακή", "Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο"],
    weekdaysShort: ["Κυρ", "Δευ", "Τρί", "Τετ", "Πέμ", "Παρ", "Σάβ"],
  },
  en: {
    months: ENGLISH_MONTHS.map((name) => name.slice(0, 3)),
    monthNames: ENGLISH_MONTHS,
    monthsOf: ENGLISH_MONTHS,
    weekdays: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    weekdaysShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  },
};

const dateLanguage = (language: string | undefined): "el" | "en" => (language?.toLowerCase().startsWith("el") ? "el" : "en");

export const two = (n: number) => String(n).padStart(2, "0");
const dayAndMonth = (d: Date, w: DateWords) => `${d.getDate()} ${w.months[d.getMonth()]}`;
const fullDay = (d: Date, w: DateWords) => `${dayAndMonth(d, w)} ${d.getFullYear()}`;
const clockTime = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;

/** Every look the app writes a date in: `formatDay(date, lang)`, or `dateFormat("day", lang)` where the formatter is handed on. */
export const DATE_LOOKS = {
  /** «16 Νοε 2026» / "16 Nov 2026" — every date with its year. */
  day: fullDay,
  /** «16 Νοε» / "16 Nov" — where the year is plain from the page. */
  dayShort: dayAndMonth,
  /** «Δευ 16 Νοε» / "Mon 16 Nov" — day-by-day lists and plans. */
  weekdayDay: (d, w) => `${w.weekdaysShort[d.getDay()]} ${dayAndMonth(d, w)}`,
  /** «Δευ 16 Νοε 2026» / "Mon 16 Nov 2026". */
  weekdayDayYear: (d, w) => `${w.weekdaysShort[d.getDay()]} ${fullDay(d, w)}`,
  /** «Δευτέρα 16 Νοεμβρίου» / "Monday 16 November" — page subtitles, a day's title. */
  dayMonthWeekday: (d, w) => `${w.weekdays[d.getDay()]} ${d.getDate()} ${w.monthsOf[d.getMonth()]}`,
  /** «Νοέμβριος 2026» / "November 2026" — month titles. */
  monthYear: (d, w) => `${w.monthNames[d.getMonth()]} ${d.getFullYear()}`,
  /** «Νοε 2026» / "Nov 2026" — a month in a fact or a row. */
  monthYearShort: (d, w) => `${w.months[d.getMonth()]} ${d.getFullYear()}`,
  /** «Νοε 26» / "Nov 26" — chart axes and tight chips. */
  monthYearCompact: (d, w) => `${w.months[d.getMonth()]} ${two(d.getFullYear() % 100)}`,
  /** «Νοέμβριος» / "November" — a month named alone. */
  monthName: (d, w) => w.monthNames[d.getMonth()],
  /** «Νοε» / "Nov" — chart axes, ranges within a year. */
  monthShort: (d, w) => w.months[d.getMonth()],
  /** «Ν» / "N" — twelve months side by side on a phone. */
  monthNarrow: (d, w) => w.months[d.getMonth()][0],
  /** «Νοεμβρίου» / "November" — a month inside a phrase («από τέλος Νοεμβρίου»). */
  monthOf: (d, w) => w.monthsOf[d.getMonth()],
  /** «Δευτέρα» / "Monday". */
  weekday: (d, w) => w.weekdays[d.getDay()],
  /** «Δευ» / "Mon". */
  weekdayShort: (d, w) => w.weekdaysShort[d.getDay()],
  /** «Δ» / "M" — calendar column heads. */
  weekdayNarrow: (d, w) => w.weekdays[d.getDay()][0],
  /** «16» — calendar cells and timelines. */
  dayNumber: (d) => String(d.getDate()),
  /** «14:05», 24-hour. */
  time: clockTime,
  /** «16 Νοε, 14:05» / "16 Nov, 14:05" — when something was written. */
  dayShortTime: (d, w) => `${dayAndMonth(d, w)}, ${clockTime(d)}`,
} as const satisfies Record<string, (date: Date, words: DateWords) => string>;

export type DateLook = keyof typeof DATE_LOOKS;

/** A date look in one language, to hand on to a chart or a child. */
export interface DateFormat {
  format(date: Date): string;
}

const formatters = new Map<string, DateFormat>();

/** The formatter of one of the app's date looks, in the app's language: the same object each time. */
export function dateFormat(look: DateLook, language: string | undefined): DateFormat {
  const spoken = dateLanguage(language);
  const key = `${spoken}|${look}`;
  let made = formatters.get(key);
  if (!made) {
    const write: (date: Date, words: DateWords) => string = DATE_LOOKS[look];
    made = { format: (date) => (Number.isNaN(date.getTime()) ? "—" : write(date, WORDS[spoken])) };
    formatters.set(key, made);
  }
  return made;
}

const show = (look: DateLook) => (date: Date, language: string | undefined) => dateFormat(look, language).format(date);

/** «16 Νοε 2026» / "16 Nov 2026". Every date with its year. */
export const formatDay = show("day");
/** «16 Νοε» / "16 Nov". */
export const formatDayShort = show("dayShort");
/** «16 Νοε», and «16 Νοε 2025» when it is not this year: lists that may reach another one. */
export const formatDayNear = (date: Date, language: string | undefined, now: Date = new Date()) =>
  (date.getFullYear() === now.getFullYear() ? formatDayShort : formatDay)(date, language);
/** «Δευ 16 Νοε» / "Mon 16 Nov". */
export const formatWeekdayDay = show("weekdayDay");
/** «Δευ 16 Νοε 2026» / "Mon 16 Nov 2026". */
export const formatWeekdayDayYear = show("weekdayDayYear");
/** «Δευτέρα 16 Νοεμβρίου» / "Monday 16 November". */
export const formatDayMonthWeekday = show("dayMonthWeekday");
/** «Νοέμβριος 2026» / "November 2026". */
export const formatMonthYear = show("monthYear");
/** «Νοε 2026» / "Nov 2026". */
export const formatMonthYearShort = show("monthYearShort");
/** «Νοε 26» / "Nov 26". */
export const formatMonthYearCompact = show("monthYearCompact");
/** «Νοέμβριος» / "November". */
export const formatMonthName = show("monthName");
/** «Νοεμβρίου» / "November" — inside a phrase («από τέλος Νοεμβρίου»). */
export const formatMonthOf = show("monthOf");
/** «14:05». */
export const formatTime = show("time");
/** «16 Νοε, 14:05». */
export const formatDayShortTime = show("dayShortTime");

/** What `DateField` hands its calendar to write a picked day and a picked month: the `day` and `monthYearShort` looks. */
export const PICKER_DAY = "d MMM yyyy";
export const PICKER_MONTH = "MMM yyyy";

/** The calendar's words, with the app's own short months in its field and its grid (date-fns says «Μάρ», «Ιούν» there). */
export function pickerLocale(language: string | undefined): Locale {
  const spoken = dateLanguage(language);
  const base = spoken === "el" ? el : enUS;
  return {
    ...base,
    localize: { ...base.localize, month: (index, options) => (options?.width === "abbreviated" ? WORDS[spoken].months[index] : base.localize.month(index, options)) },
  };
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** A ticking clock with seconds: 24-hour in Greek («06:55:22»), US style in English ("5:23:55 PM"). */
export function formatClock(date: Date, language: string | undefined): string {
  const key = dateLanguage(language);
  let made = clocks.get(key);
  if (!made) {
    made = key === "el"
      ? new Intl.DateTimeFormat("el-GR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      : new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });
    clocks.set(key, made);
  }
  return made.format(date);
}

/** A day counted from today in words: «αύριο», «σε 3 ημέρες», «πριν από 3 ημέρες». `days` as `daysBetween(now, day)`. */
export function formatRelativeDays(days: number, language: string | undefined): string {
  return new Intl.RelativeTimeFormat(dateLanguage(language), { numeric: "auto" }).format(days, "day");
}

/** Today as "yyyy-MM-dd": what a day field starts on. */
export const todayISO = () => toISODay(new Date());

/** What a day field shows of a stored date: nothing when there is none. */
export const toDayField = (value: unknown): string => (value ? toISODay(value) : "");

/** `date`'s day, `n` days on (back when negative), at local midnight. */
export const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Months counted from year 0: the difference of two is how many months apart they are. */
export const monthNumber = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/** Day `day` of a month, or its last when it is shorter: the 31st of February is the 28th. */
export const clampDay = (year: number, month: number, day: number) => new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
