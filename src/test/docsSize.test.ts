import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Every session pays for what it reads. CLAUDE.md loads into EVERY session, the
// ROADMAP is read whenever work is planned, and the archive only when the owner asks
// about the past — so each gets a ceiling. A file that hits it is not given a higher
// ceiling: the ROADMAP drops finished lines (they go to the archive), and the archive
// starts a new file (DONE-2027.md, or DONE-2026b.md inside a busy year).

const ROOT = join(__dirname, "..", "..");
const lines = (path: string) => readFileSync(join(ROOT, path), "utf8").split("\n").length;

describe("docs stay small enough to read", () => {
  it("CLAUDE.md, loaded into every session, stays short", () => {
    expect(lines("CLAUDE.md")).toBeLessThanOrEqual(130);
  });

  it("the ROADMAP holds only what is still to do", () => {
    expect(lines("docs/ROADMAP.md")).toBeLessThanOrEqual(250);
  });

  it("every ROADMAP task has its own number and a sign saying what it waits for", () => {
    const text = readFileSync(join(ROOT, "docs", "ROADMAP.md"), "utf8");
    const tasks = [...text.matchAll(/^- \*\*R(\d+)\*\* (\S+)/gmu)];
    expect(tasks.length).toBeGreaterThan(10);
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
