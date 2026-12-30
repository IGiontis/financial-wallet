import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Nothing cut on a narrow phone. jsdom lays nothing out, so what is held here is that nothing cuts it.

const read = (path: string) => readFileSync(join("src", path), "utf8").replace(/\r\n/g, "\n");
const screens = (readdirSync("src", { recursive: true }) as string[]).map((path) => path.replace(/\\/g, "/")).filter((path) => path.endsWith(".tsx") && !path.includes(".test."));

/** Every block of one class in a stylesheet, media queries included. */
const rules = (css: string, name: string) => [...css.matchAll(new RegExp(`(?:^|\\n)\\s*\\.${name} \\{([^}]*)\\}`, "g"))].map((m) => m[1]).join("\n");

describe("a narrow phone", () => {
  it("reads the whole name in a list: it wraps, no «…»", () => {
    for (const [path, name] of [
      ["features/bills/css/BillsPage.module.css", "timelineName"],
      ["features/calendar/css/CalendarPage.module.css", "sheetName"],
      ["features/accounts/css/AccountsPage.module.css", "name"],
      ["features/accounts/css/BankCard.module.css", "name"],
    ]) {
      expect(rules(read(path), name), `${path} .${name}`).not.toBe("");
      expect(rules(read(path), name), `${path} .${name}`).not.toMatch(/text-overflow|nowrap/);
    }
  });

  it("puts an amount and the field beside it one under the other", () => {
    const alone = screens.filter((path) =>
      read(path)
        .split("<Row ")
        .slice(1)
        .some((row) => /<Col xs=\{6\}>(?:(?!<\/Col>)[\s\S])*<MoneyInput/.test(row.split("</Row>")[0]) && !row.slice(0, row.indexOf(">\n")).includes("fieldPair.pair")),
    );
    expect(alone).toEqual([]);
  });

  it("stacks the two buttons of «Τράπεζες», and the payees, where a word would break", () => {
    expect(rules(read("features/accounts/css/AccountsPage.module.css"), "mainActions")).toContain("flex-wrap: wrap");
    expect(read("features/names/css/Names.module.css")).toMatch(/@media \(max-width: 339\.98px\) \{\s*\.grid \{\s*grid-template-columns: minmax\(0, 1fr\);/);
  });

  it("gives the bare ⋮, and every small button or link that asks for it, a 40px target", () => {
    expect(rules(read("shared/css/PressArea.module.css"), "area::after")).toMatch(/width: max\(100%, 2\.5rem\);\s*height: max\(100%, 2\.5rem\);/);
    expect(rules(read("shared/css/RowMenu.module.css"), "dots")).toContain('composes: area from "./PressArea.module.css"');
    expect(rules(read("features/plannerPage/css/PlannerPage.module.css"), "linkButton")).toContain('composes: area from "../../../shared/css/PressArea.module.css"');
    expect(read("shared/components/RowMenu.tsx")).toContain('children ? "" : styles.dots');
  });
});
