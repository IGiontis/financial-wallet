import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// ONE place for date logic and date display: `shared/utils/dates.ts`. A full date
// is «6 Σεπ 2026» / "6 Sep 2026" everywhere; a screen names the look it wants
// (`formatDay`, `formatMonthYear`, `dateFormat("dayShort", lang)` …) and counts
// days with the shared `startOfDay` / `sameDay` / `daysBetween`.
//
// Outside dates.ts (tests and the demo aside) none of these may appear.

const SRC = join(__dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const HELPERS = "sameDay|isSameDay|startOfDay|endOfDay|daysBetween";

const RULES: { what: string; pattern: RegExp }[] = [
  { what: "toLocaleDateString / toLocaleTimeString — use a formatter from dates.ts", pattern: /\.toLocale(Date|Time)String\(/ },
  { what: "a date's toLocaleString — use a formatter from dates.ts", pattern: /(\bnew Date\([^)]*\)|[dD]ate|\bnow|At)\.toLocaleString\(/ },
  { what: "Intl.DateTimeFormat — use a formatter (or dateFormat(look, lang), of type DateFormat) from dates.ts", pattern: /\bIntl\.DateTimeFormat\b/ },
  { what: "a date pattern — a date field takes PICKER_DAY / PICKER_MONTH from dates.ts", pattern: /["'`][^"'`]*\b[ML]{3,4}\b[^"'`]*["'`]/ },
  { what: "a day and month put together by hand — use a formatter from dates.ts", pattern: /getDate\(\)[^;]*\$\{[^}]*getMonth\(\)/ },
  { what: "month names of a file's own — they are in dates.ts", pattern: /["'](Ιαν|Ιανουάριος|Ιανουαρίου|Jan|January)["']/ },
  { what: "setHours(0, 0, 0, 0) — use startOfDay() from dates.ts", pattern: /\.setHours\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/ },
  {
    what: "a local day helper — import it from dates.ts",
    pattern: new RegExp(`\\bfunction\\s+(${HELPERS})\\b|\\b(const|let)\\s+(${HELPERS})\\s*(:[^=]+)?=\\s*(\\(|async\\b|function\\b|\\w+\\s*=>)`),
  },
  { what: "an inline local midnight — use startOfDay() from dates.ts", pattern: /new Date\(\s*([\w.]+)\.getFullYear\(\)\s*,\s*\1\.getMonth\(\)\s*,\s*\1\.getDate\(\)\s*\)/ },
  { what: "date-fns format() with a display pattern — use a formatter from dates.ts (toISODay/monthKey for keys)", pattern: /\bformat\([^;]*?,\s*"[^"]*(yy|MM|dd|EEE|LLL)[^"]*"/ },
];

const skip = (name: string) => name === "shared/utils/dates.ts" || name.startsWith("demo/");

describe("dates are counted and shown one way (dates.ts)", () => {
  it("no app file formats a date or counts a day by itself", () => {
    const found: string[] = [];
    for (const path of files(SRC)) {
      const name = relative(SRC, path).replace(/\\/g, "/");
      if (skip(name)) continue;
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, index) => {
          for (const rule of RULES) if (rule.pattern.test(line)) found.push(`${name}:${index + 1} ${rule.what}`);
        });
    }
    expect(found).toEqual([]);
  });

  it("no text of the app has a full date typed in another form", () => {
    const texts = ["i18n/locales/el.json", "i18n/locales/en.json", "features/legal/legalContent.ts"];
    for (const name of texts) {
      const text = readFileSync(join(SRC, name), "utf8");
      const typed = text.match(/\b\d{1,2}[/.]\d{1,2}[/.]\d{4}\b|\b\d{1,2}[,.]? \p{Lu}\p{Ll}+[,.]? \d{4}\b/gu) ?? [];
      expect(typed.filter((date) => !/^[1-9]\d? \p{Lu}\p{Ll}{2,3} \d{4}$/u.test(date)), name).toEqual([]);
    }
  });

  it("the rules catch what they are meant to, and leave the rest alone", () => {
    const hit = (line: string) => RULES.some((rule) => rule.pattern.test(line));
    // Caught: every shape the local copies took.
    expect(hit(`return d.toLocaleDateString(lang, { month: "short" });`)).toBe(true);
    expect(hit(`const t = created.toLocaleTimeString("el");`)).toBe(true);
    expect(hit(`const fmt = useMemo(() => new Intl.DateTimeFormat(lang, { day: "numeric" }), [lang]);`)).toBe(true);
    expect(hit(`dateFmt: Intl.DateTimeFormat;`)).toBe(true);
    expect(hit(`<td>{new Date(tx.date).toLocaleString()}</td>`)).toBe(true);
    expect(hit(`dateFormat={month ? "MMM yyyy" : "dd MMM yyyy"}`)).toBe(true);
    expect(hit("const day = `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;")).toBe(true);
    expect(hit(`const MONTHS = ["Ιαν", "Φεβ", "Μαρ"];`)).toBe(true);
    expect(hit(`  r.setHours(0, 0, 0, 0);`)).toBe(true);
    expect(hit(`new Date().setHours(0,0,0,0)`)).toBe(true);
    expect(hit(`function startOfDay(d: Date): Date {`)).toBe(true);
    expect(hit(`const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());`)).toBe(true);
    expect(hit(`const sameDay = (a: unknown, b: unknown) => {`)).toBe(true);
    expect(hit(`export function isSameDay(a: Date | null, b: Date | null): boolean {`)).toBe(true);
    expect(hit(`const daysBetween = (a: Date, b: Date) => Math.round(1);`)).toBe(true);
    expect(hit(`const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());`)).toBe(true);
    expect(hit(`if (d < new Date(row.date.getFullYear(), row.date.getMonth(), row.date.getDate())) {`)).toBe(true);
    expect(hit(`<span>{format(firestoreToDate(p.paidDate), "dd MMM yyyy", { locale })}</span>`)).toBe(true);
    expect(hit(`const key = format(d, "yyyy-MM");`)).toBe(true);
    // Left alone: using the shared pieces, a whole-moment key, other dates.
    expect(hit(`const fmt = dateFormat("dayShort", lang);`)).toBe(false);
    expect(hit(`dateFmt: DateFormat;`)).toBe(false);
    expect(hit(`dateFormat={month ? PICKER_MONTH : PICKER_DAY}`)).toBe(false);
    expect(hit("const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;")).toBe(false);
    expect(hit(`value.toLocaleString()`)).toBe(false);
    expect(hit(`const startOfToday = startOfDay(now);`)).toBe(false);
    expect(hit(`const writtenThatDay = sameDay(created, day);`)).toBe(false);
    expect(hit(`return new Date(year, month, Math.min(day, lastDay));`)).toBe(false);
    expect(hit(`const end = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999);`)).toBe(false);
    expect(hit(`r.setHours(12, 0, 0, 0);`)).toBe(false);
    expect(hit(`formatCurrency(amount)`)).toBe(false);
    expect(hit(`new Intl.NumberFormat(locale, { style: "currency" })`)).toBe(false);
  });
});
