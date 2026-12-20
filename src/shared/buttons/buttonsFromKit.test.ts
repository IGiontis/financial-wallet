import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Every button comes from src/shared/buttons (R21.2): a page names what a button does (`<ActionButton intent=…>`),
// never its colour. The raw Reactstrap buttons are moved over in rounds; this count may only go down — lower
// CEILING to the new count after each round, and never raise it.

const ROOT = join(__dirname, "..", "..", "..");
const CEILING = 282;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

/** Files allowed to draw a Reactstrap button themselves: the kit's own pieces. */
const KIT = ["src/shared/buttons/", "src/shared/components/DeleteButton.tsx", "src/shared/components/AddButton.tsx"];

describe("buttons come from the kit", () => {
  it(`no more than ${CEILING} raw coloured buttons are left outside it`, () => {
    let count = 0;
    for (const path of files(join(ROOT, "src"))) {
      const file = relative(ROOT, path).replace(/\\/g, "/");
      if (KIT.some((k) => file.startsWith(k))) continue;
      count += [...readFileSync(path, "utf8").matchAll(/<Button\b[^>]*?\bcolor=/gs)].length;
    }
    expect(count).toBeLessThanOrEqual(CEILING);
  });
});
