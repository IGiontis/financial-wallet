import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Every decision has one key and one entry in docs/DECISIONS.md, so a new decision replaces the old one instead of standing
// beside it, and a key met in the code or the docs leads somewhere.

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const KEY = /\[([a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:-[a-z0-9]+)*)\]/g;
const ENTRY = new RegExp(`^- \\*\\*${KEY.source} \\S`);
const NESTED = new RegExp(`^\\s+- \\*\\*${KEY.source}`);

const lines = read("docs/DECISIONS.md").split(/\r?\n/);
const topLevel = lines.filter((line) => line.startsWith("- "));
const keys = lines.flatMap((line) => (ENTRY.exec(line) ?? NESTED.exec(line))?.[1] ?? []);

const filesIn = (dir: string, keep: RegExp) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((path) => keep.test(path))
    .map((path) => `${dir}/${path.replace(/\\/g, "/")}`);

describe("the decisions in docs/DECISIONS.md", () => {
  it("each start with a well-formed key", () => {
    expect(topLevel.length).toBeGreaterThan(100);
    expect(topLevel.filter((line) => !ENTRY.test(line)).map((line) => line.slice(0, 80))).toEqual([]);
  });

  it("have one entry per key", () => {
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  });

  it("are there for every key the docs and the code name", () => {
    const docs = readdirSync(join(ROOT, "docs")).filter((name) => name.endsWith(".md")).map((name) => `docs/${name}`);
    const places = ["CLAUDE.md", ...docs, ...filesIn(".claude/rules", /\.md$/), ...filesIn("src", /\.(tsx?|css)$/)];
    const named = places.flatMap((path) => [...read(path).matchAll(KEY)].map((match) => ({ path, key: match[1] })));
    expect(named.length).toBeGreaterThan(keys.length);
    expect(named.filter(({ key }) => !keys.includes(key)).map(({ path, key }) => `${path}: ${key}`)).toEqual([]);
  }, 60_000);
});
