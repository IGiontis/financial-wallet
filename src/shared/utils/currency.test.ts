import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { cellFigure, CURRENCIES, currencyLabel, currencySymbol, DEMO_CURRENCY_RATES, isCurrency, MONEY_MARKS, smallCurrencySign } from "./currency";

describe("currencySymbol", () => {
  it("writes each currency the app offers with its own sign", () => {
    expect(currencySymbol("EUR")).toBe("€");
    expect(currencySymbol("USD")).toBe("$");
    expect(currencySymbol("GBP")).toBe("£");
    expect(currencySymbol("CHF")).toBe("CHF");
  });

  it("has one letter for a small spot, the sign itself where it is one", () => {
    expect(smallCurrencySign("CHF")).toBe("₣");
    for (const code of CURRENCIES) expect([...smallCurrencySign(code)]).toHaveLength(1);
  });

  it("knows its own codes, and nothing else", () => {
    expect(CURRENCIES.every(isCurrency)).toBe(true);
    for (const other of ["JPY", "toString", "", undefined, null]) expect(isCurrency(other)).toBe(false);
    expect(Object.values(DEMO_CURRENCY_RATES).every((rate) => rate > 0)).toBe(true);
    expect(DEMO_CURRENCY_RATES.USD).toBe(1);
  });

  it("falls back to the euro with no code, and never to a prototype's name", () => {
    expect(currencySymbol(undefined)).toBe("€");
    expect(currencySymbol("")).toBe("€");
    expect(currencySymbol("toString")).toBe("toString");
  });

  it("asks the browser for any other code", () => {
    expect(currencySymbol("JPY")).toBe("¥");
  });

  it("writes a figure short enough for a calendar's day, in each language's own marks", () => {
    const shown = (lang: string, currency = "EUR") => [0, 350, 999.4, 1000, 1720, 9949, 9951, 12345, 123456].map((n) => cellFigure(lang, currency)(n));
    expect(shown("en")).toEqual(["€0", "€350", "€999", "€1k", "€1.7k", "€9.9k", "€10k", "€12k", "€123k"]);
    expect(shown("el")).toEqual(["0€", "350€", "999€", "1k€", "1,7k€", "9,9k€", "10k€", "12k€", "123k€"]);
    // «CHF» would not fit: its one letter does.
    expect(shown("el", "CHF")[4]).toBe("1,7k₣");
    expect(cellFigure("el", "EUR")(1720, true)).toBe("1.720€");
  });

  it("labels the Settings picker", () => {
    expect(currencyLabel("USD")).toBe("USD — US Dollar ($)");
    expect(currencyLabel("GBP")).toBe("GBP — British Pound (£)");
    expect(currencyLabel("CHF")).toBe("CHF — Swiss Franc");
  });

  it("strips every sign and code an amount may carry", () => {
    expect(" 214,50 € ".replace(MONEY_MARKS, "")).toBe("214,50");
    expect("$1,842.30".replace(MONEY_MARKS, "")).toBe("1,842.30");
    expect("£25".replace(MONEY_MARKS, "")).toBe("25");
    expect("120 eur".replace(MONEY_MARKS, "")).toBe("120");
    expect("CHF 1’250.00".replace(MONEY_MARKS, "")).toBe("1’250.00");
    for (const code of CURRENCIES) expect(`${code} 5`.replace(MONEY_MARKS, "")).toBe("5");
  });
});

// No «€» typed into the app: a user may keep money in dollars or pounds. Figures go through `useCurrencyConverter().format`,
// input suffixes through `currencySymbol`. Allowed: comments, tests, the demo's invented data, and the helper itself.

const SRC = join(__dirname, "..", "..");
const ALLOWED = new Set(["shared/utils/currency.ts"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|json)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** The source without its comments: block (JSX ones too) and line comments. */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

describe("no hardcoded «€»", () => {
  const sources = files(SRC)
    .map((path) => ({ path: relative(SRC, path).replace(/\\/g, "/"), text: readFileSync(path, "utf8") }))
    .filter(({ path }) => !ALLOWED.has(path) && !path.startsWith("demo/") && !/fixtures?\b/i.test(path));

  it("scans the app and the locale files", () => {
    // The scan must keep seeing what it is meant to see.
    expect(sources.some(({ path }) => path === "i18n/locales/el.json")).toBe(true);
    expect(sources.some(({ path }) => path === "features/accounts/BankCard.tsx")).toBe(true);
  });

  it("no «€» outside comments, tests, demo data and the currency helper", () => {
    const found = sources.flatMap(({ path, text }) => {
      const body = path.endsWith(".json") ? text : withoutComments(text);
      return body
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => line.includes("€"))
        .map(({ line }) => `${path}: ${line.trim().slice(0, 100)}`);
    });
    expect(found).toEqual([]);
  });
});

describe("one table of currencies", () => {
  it("no list of codes is typed anywhere else: a new currency is one line in currency.ts", () => {
    // The euro is the account's default and the dollar the rates' pivot: each may be named alone.
    const listed = files(SRC)
      .map((path) => ({ path: relative(SRC, path).replace(/\\/g, "/"), text: withoutComments(readFileSync(path, "utf8")) }))
      .filter(({ path, text }) => !ALLOWED.has(path) && new RegExp(`["'](?:${CURRENCIES.filter((c) => c !== "EUR" && c !== "USD").join("|")})["']`).test(text))
      .map(({ path }) => path);
    expect(listed).toEqual([]);
  });

  it("every one is named where the app is described: index.html and the README", () => {
    const root = join(SRC, "..");
    for (const file of ["index.html", "README.md"]) {
      const lines = readFileSync(join(root, file), "utf8").split("\n").filter((line) => line.includes("GBP"));
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) for (const code of CURRENCIES) expect(line, file).toContain(code);
    }
  });
});
