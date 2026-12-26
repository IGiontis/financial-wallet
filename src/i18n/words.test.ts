import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import el from "./locales/el.json";
import en from "./locales/en.json";

// A word the code asks for and no language has is drawn as its bare key. Only keys written whole are seen here, a form's
// «validation.minChars|3» too; one put together (`bills.pay.step_${s}`) is its screen's own test.

const ROOT = join(__dirname, "..");

const keysOf = (words: object, prefix = ""): string[] => Object.entries(words).flatMap(([key, value]) => (value && typeof value === "object" && !Array.isArray(value) ? [prefix + key, ...keysOf(value, `${prefix}${key}.`)] : [prefix + key]));

describe("the app's words", () => {
  const words = { el: new Set(keysOf(el)), en: new Set(keysOf(en)) };

  it("are the same in both languages", () => {
    expect([...words.el].filter((key) => !words.en.has(key)), "only in Greek").toEqual([]);
    expect([...words.en].filter((key) => !words.el.has(key)), "only in English").toEqual([]);
  });

  it("are all there: every key the code asks for exists", { timeout: 30000 }, () => {
    const missing: string[] = [];
    let asked = 0;
    for (const name of readdirSync(ROOT, { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(name) || /\.test\./.test(name)) continue;
      const code = readFileSync(join(ROOT, name), "utf8");
      for (const [, , key] of code.matchAll(/(["'`])([a-z]\w*(?:\.\w+)+)(?:\|[^"'`\n]*)?\1/g)) {
        if (!(key.split(".")[0] in el) || /\.tsx?$/.test(key)) continue;
        asked++;
        if (!words.el.has(key) && !words.el.has(`${key}_other`)) missing.push(`${relative(ROOT, join(ROOT, name))}: ${key}`);
      }
    }
    expect(asked).toBeGreaterThan(1000);
    expect(missing).toEqual([]);
  });
});
