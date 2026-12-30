import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import untested from "./untested.json";

// Everything new comes with a test. `untested.json` holds the older parts that have none and only gets shorter: a part that
// gains a test, or is gone, comes off it.

const SRC = join(__dirname, "..");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => /\.tsx?$/.test(f));
const isTest = (f: string) => /\.test\.tsx?$/.test(f);
const read = (f: string) => readFileSync(join(SRC, f), "utf8");

const resolved = (from: string, to: string) => posix.normalize(posix.join(posix.dirname(from), to));

/** A door only passes names on (`billsUtils`, `firebase/firestore`): a test that takes one from it tests the file the name lives in. */
const PASSED_ON = /export (?:type )?\{([^}]*)\} from "([^"]+)";/g;
const doors = new Map(
  files
    .filter((f) => !isTest(f) && read(f).replace(PASSED_ON, "").replace(/\/\/.*/g, "").trim() === "")
    .map((f) => [
      f.replace(/\.tsx?$/, ""),
      [...read(f).matchAll(PASSED_ON)].map(([, names, from]) => ({ file: resolved(f, from), names: names.split(",").map((name) => name.replace(/\btype\b/, "").trim()) })),
    ]),
);

/** What the tests load themselves; a part seen only inside another one's test does not count. */
const loaded = new Set(
  files.filter(isTest).flatMap((t) => {
    const text = read(t);
    const direct = [...text.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)].map((m) => resolved(t, m[1]));
    const through = direct.flatMap((f) => doors.get(f) ?? []).filter(({ names }) => names.some((name) => new RegExp(`\\b${name}\\(`).test(text))).map(({ file }) => file);
    return [...direct, ...through];
  }),
);

/** Logic of any real size, and components big enough to hold some: smaller ones are seen by the pages' tests. */
const worthTesting = (f: string) => !isTest(f) && !/\.d\.ts$|^test\/|^i18n\/|(^|\/)index\.ts$|types/i.test(f) && read(f).split("\n").length > (f.endsWith(".tsx") ? 120 : 25);
const without = files.filter((f) => worthTesting(f) && !loaded.has(f.replace(/\.tsx?$/, ""))).sort();

describe("every part has a test", () => {
  it("a new part comes with one", () => {
    expect(without.filter((f) => !untested.includes(f)), "write a test that imports it").toEqual([]);
  });

  it("the list of parts without one only gets shorter", () => {
    expect(untested.filter((f) => !without.includes(f)), "it has a test now, or is gone: take it off untested.json").toEqual([]);
  });
});
