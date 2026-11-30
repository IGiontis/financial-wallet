import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { matchesQuery, searchQuery } from "./search";

// The app's one search rule (owner, 2026-11-30: «όλα τα search μας να είναι
// ίδια» — some boxes ignored accents, none took Greeklish).

describe("matchesQuery", () => {
  it("finds everything when nothing is typed", () => {
    expect(matchesQuery("Καφές", "")).toBe(true);
    expect(matchesQuery("Καφές", "   ")).toBe(true);
    expect(searchQuery(" ").blank).toBe(true);
  });

  it("ignores case, accents, final ς and extra spaces", () => {
    expect(matchesQuery("Καφές Λόφος", "καφε")).toBe(true);
    expect(matchesQuery("Καφές Λόφος", "ΚΑΦΕΣ  λοφ")).toBe(true);
    expect(matchesQuery("Ζωή", "ζωη")).toBe(true);
    expect(matchesQuery("Καφές", "τσάι")).toBe(false);
  });

  it("finds a Greek name typed in Greeklish, and a Latin one typed in Greek", () => {
    expect(matchesQuery("Σκλαβενίτης", "sklav")).toBe(true);
    expect(matchesQuery("Γυμναστήριο", "gimnast")).toBe(true);
    expect(matchesQuery("Γυμναστήριο", "GYMNASTIRIO")).toBe(true);
    expect(matchesQuery("Ενοίκιο", "enoikio")).toBe(true);
    expect(matchesQuery("Δουλειά", "doulia")).toBe(true);
    expect(matchesQuery("Shell", "σελ")).toBe(true);
    expect(matchesQuery("Σκλαβενίτης", "lidl")).toBe(false);
  });

  it("needs two letters before it listens by sound — one letter or a figure finds by letter only", () => {
    // In the sound key θ is «8»: «8» must not find every name with a θ in it.
    expect(matchesQuery("Θέατρο", "8")).toBe(false);
    expect(searchQuery("8").sound).toBe("");
    expect(searchQuery("a").sound).toBe("");
    expect(matchesQuery("Αλφα", "a")).toBe(false);
    expect(matchesQuery("Αλφα", "α")).toBe(true);
  });

  it("looks in every name a record answers to, skipping the empty ones", () => {
    expect(matchesQuery(["Δώρο", undefined, "Gifts"], "gift")).toBe(true);
    expect(matchesQuery(["Δώρο", null, ""], "doro")).toBe(true);
    expect(matchesQuery([undefined, ""], "x")).toBe(false);
  });

  it("listens by sound only ACROSS alphabets — within one, the letters decide", () => {
    // «shell» and «Shelter» both sound "sel…", but nobody typing Shell means Shelter.
    expect(matchesQuery("Shelter Insurance", "shell")).toBe(false);
    expect(matchesQuery("Cafe Nero", "kafe")).toBe(false);
    // A name in both alphabets is heard by either.
    expect(matchesQuery("AB Βασιλόπουλος", "vasilop")).toBe(true);
  });

  it("gives the same answer with a query folded once for a whole list", () => {
    const q = searchQuery("kafe");
    expect(["Καφές", "Κουρείο", "Kafeneio"].filter((n) => matchesQuery(n, q))).toEqual(["Καφές", "Kafeneio"]);
  });
});

// Every search box goes through the rule: no list filtered with a bare
// `toLowerCase().includes(...)` of a typed query.
const SRC = join(__dirname, "..", "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

describe("search boxes across the app", () => {
  it("filter through matchesQuery, never a bare lower-case includes of the query", () => {
    const bare = /\.to(Locale)?LowerCase\(\)\.includes\((needle|query|q|search|term)\b/;
    const offenders = files(SRC)
      .filter((path) => bare.test(readFileSync(path, "utf8")))
      .map((path) => relative(SRC, path));
    expect(offenders).toEqual([]);
  });
});
