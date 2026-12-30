import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Every session pays for what it reads, so each file gets a ceiling, in lines and in KB (a long line costs as much as many short
// ones). A file that reaches it is cleaned, not given a higher one: what says how things were goes, a fact told twice stays once,
// the ROADMAP drops finished lines to the archive, and the archive starts a new file (DONE-2027.md, or DONE-2026b.md in a busy year).

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
const lines = (path: string) => read(path).split("\n").length;

/** [lines, KB] */
const CEILINGS: Record<string, [number, number]> = {
  "CLAUDE.md": [130, 11],
  "README.md": [190, 9],
  "docs/ARCHITECTURE.md": [185, 21],
  "docs/COMPONENTS.md": [760, 86],
  "docs/DATABASE.md": [390, 30],
  "docs/DATA_FLOW.md": [670, 66],
  "docs/DECISIONS.md": [650, 90],
  "docs/PROJECT_MAP.md": [270, 35],
  "docs/ROADMAP.md": [250, 30],
  ".claude/rules/firestore.md": [50, 4],
  ".claude/rules/money-tests.md": [50, 4],
  ".claude/rules/ui.md": [290, 28],
};
/** Of each helper's and each skill's instructions. */
const BRIEF: [number, number] = [60, 5];
const DECISION_LINES = 10;

const markdownIn = (dir: string) => readdirSync(join(ROOT, dir)).filter((name) => name.endsWith(".md")).map((name) => (dir ? `${dir}/${name}` : name));
const skills = () =>
  readdirSync(join(ROOT, ".claude/skills")).map((name) => `.claude/skills/${name}/SKILL.md`).filter((path) => existsSync(join(ROOT, path)));

describe("docs stay small enough to read", () => {
  it("every md has a ceiling and keeps under it", () => {
    const named = ["", "docs", ".claude/rules"].flatMap(markdownIn);
    expect(named.filter((path) => !(path in CEILINGS)), "a new md: give it a ceiling here").toEqual([]);
    expect(Object.keys(CEILINGS).filter((path) => !named.includes(path)), "a ceiling for a file that is gone").toEqual([]);
    const over = [...named, ...markdownIn(".claude/agents"), ...skills()].flatMap((path) => {
      const [most, kb] = CEILINGS[path] ?? BRIEF;
      const size = Buffer.byteLength(read(path)) / 1024;
      return lines(path) > most || size > kb ? [`${path}: ${lines(path)} lines of ${most}, ${size.toFixed(1)} KB of ${kb}`] : [];
    });
    expect(over).toEqual([]);
  });

  it("a decision is told in ten lines at most", () => {
    const entries = read("docs/DECISIONS.md").split(/^(?=- \*\*\[|## )/mu).filter((entry) => entry.startsWith("- **["));
    expect(entries.length).toBeGreaterThan(100);
    const long = entries.map((entry) => entry.trimEnd().split("\n")).filter((entry) => entry.length > DECISION_LINES);
    expect(long.map((entry) => `${entry.length} lines: ${entry[0].slice(0, 80)}`)).toEqual([]);
  });

  it("every ROADMAP task has its own number and a sign saying what it waits for", () => {
    const text = readFileSync(join(ROOT, "docs", "ROADMAP.md"), "utf8");
    const tasks = [...text.matchAll(/^- \*\*R(\d+)\*\* (\S+)/gmu)];
    expect(tasks.length).toBeGreaterThan(0);
    const ids = tasks.map((m) => Number(m[1]));
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), "a number used twice").toEqual([]);
    for (const [line, , sign] of tasks) expect(["🟢", "🎨", "💶", "❓", "🔍", "⏸"], line).toContain(sign);
    const next = Number(/επόμενος ελεύθερος: \*\*R(\d+)\*\*/u.exec(text)?.[1]);
    expect(next, "the next free number is above every used one").toBeGreaterThan(Math.max(...ids));
  });

  it("the archive is one file per period, none too big to search", () => {
    const dir = join(ROOT, "docs", "archive");
    const names = readdirSync(dir);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(name).toMatch(/^(DONE|DECISIONS_HISTORY)-\d{4}[a-z]?\.md$/);
      expect(lines(`docs/archive/${name}`), name).toBeLessThanOrEqual(1500);
    }
  });
});
