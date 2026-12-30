import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..", "..");
const read = (...at: string[]) => readFileSync(join(ROOT, ...at), "utf8").replace(/\r\n/g, "\n");

describe("what is published", () => {
  const workflow = read(".github", "workflows", "checks.yml");
  /** Each job by name, with its text. */
  const jobs = new Map(
    workflow
      .slice(workflow.indexOf("\njobs:\n") + 7)
      .split(/\n(?= {2}[\w-]+:\n)/)
      .map((text) => [/^\s*([\w-]+):/.exec(text)![1], text] as const),
  );
  const live = jobs.get("live") ?? "";

  it("waits for every check: a new one is added to the list", () => {
    const needs = /needs: \[([^\]]*)\]/.exec(live)![1].split(",").map((name) => name.trim());
    expect(needs.sort()).toEqual([...jobs.keys()].filter((name) => name !== "live").sort());
    expect(needs.length).toBeGreaterThan(2);
  });

  it("only what was pushed to master, and only forward", () => {
    expect(live).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/master'");
    expect(live).toContain("git push origin HEAD:refs/heads/live");
    expect(live).not.toMatch(/--force|\+HEAD|-f /);
  });

  it("no other job may write to the repo", () => {
    expect(workflow).toMatch(/\npermissions:\n {2}contents: read\n/);
    expect([...jobs].filter(([, text]) => text.includes("contents: write")).map(([name]) => name)).toEqual(["live"]);
  });
});

describe("the database's indexes", () => {
  it("one for every list read by what changed, and no other", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
    const synced = files(join(ROOT, "src", "firebase"))
      .filter((path) => /\.ts$/.test(path) && !/\.test\.ts$/.test(path))
      .flatMap((path) => [...readFileSync(path, "utf8").matchAll(/syncedList<\w+>\("(\w+)"/g)].map(([, name]) => name));
    const { indexes } = JSON.parse(read("firestore.indexes.json")) as { indexes: { collectionGroup: string; fields: { fieldPath: string; order: string }[] }[] };
    expect(indexes.map((index) => index.collectionGroup).sort()).toEqual([...new Set(synced)].sort());
    for (const { fields } of indexes) expect(fields).toEqual([{ fieldPath: "userId", order: "ASCENDING" }, { fieldPath: "updatedAt", order: "ASCENDING" }]);
  });
});
