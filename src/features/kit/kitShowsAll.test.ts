import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { LEFT_OUT } from "./leftOut";

// The kit page and the shared folders are one list: a new shared piece is drawn here, or named in `leftOut.ts` with why.

const SRC = join(__dirname, "..", "..");
const KIT = "features/kit/";
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|\.d\.ts$|^(test|demo)\//.test(f));
const text = Object.fromEntries(files.map((f) => [f, readFileSync(join(SRC, f), "utf8")]));

/** What a file takes from the app's own files: each value (types aside), and where it lives. */
const taken = (f: string) =>
  [...text[f].matchAll(/import (?:\w+, )?(?:\{([^}]*)\}|\w+) from "(\.[^"]+)"/g)].map(([, names, from]) => ({
    from: posix.join(posix.dirname(f), from),
    names: (names ?? "").split(",").map((name) => name.split(" as ")[0].trim()).filter((name) => name && !name.startsWith("type ")),
  }));
const kit = files.filter((f) => f.startsWith(KIT));
const app = files.filter((f) => !f.startsWith(KIT));
const drawn = kit.flatMap(taken).filter(({ from }) => !from.startsWith(KIT));
const isDrawn = (f: string) => drawn.some(({ from }) => from === f.replace(/\.tsx$/, "") || (from === "shared/buttons" && /^shared\/buttons\/|\/(DeleteButton|AddButton)\.tsx$/.test(f)));
const pieces = files.filter((f) => /^shared\/(components|buttons|motion)\/[^/]+\.tsx$/.test(f));

describe("the kit page shows every shared piece", () => {
  it("draws it, or says why not", () => {
    expect(pieces.length).toBeGreaterThan(40);
    expect(pieces.filter((f) => !isDrawn(f) && !LEFT_OUT[f]), "draw it in src/features/kit, or name it in leftOut.ts").toEqual([]);
  });

  it("leaves out nothing it draws, and nothing that is gone", () => {
    expect(Object.keys(LEFT_OUT).filter((f) => isDrawn(f) || !text[f])).toEqual([]);
  });

  // `unused.test.ts` counts this page as a user: a piece only the kit still draws would stay for ever.
  it("draws nothing the app itself no longer uses", () => {
    const homes = new Set(drawn.map(({ from }) => from));
    const others = (home: string) => app.filter((f) => f.replace(/(\/index)?\.tsx?$/, "") !== home).map((f) => text[f]);
    const alone = [...homes].flatMap((home) => {
      const names = drawn.filter(({ from }) => from === home).flatMap((one) => one.names);
      const rest = others(home).join("\n");
      return [...new Set(names)].filter((name) => !new RegExp(`\\b${name}\\b`).test(rest)).map((name) => `${name} from ${home}`);
    });
    expect(alone).toEqual([]);
  });

  it("shows only colours and sizes that exist", () => {
    const styles = ["styles/tokens.css", "styles/shape.css"].map((f) => readFileSync(join(SRC, f), "utf8")).join("\n");
    const named = [...new Set([...text["features/kit/BasicsTab.tsx"].matchAll(/["(](--[\w-]+)[")]/g)].map(([, name]) => name))];
    expect(named.length).toBeGreaterThan(40);
    expect(named.filter((name) => !styles.includes(`${name}:`))).toEqual([]);
  });
});
