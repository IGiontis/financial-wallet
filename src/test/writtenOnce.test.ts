import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// Written once (CLAUDE.md, «Conventions»): no function is a copy of another file's.

const SRC = join(__dirname, "..");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => /\.tsx?$/.test(f) && !/\.(test|d)\.tsx?$|^(test|demo)\//.test(f));

const printer = ts.createPrinter({ removeComments: true });

/** The functions at the top of a file, without their names, comments or spacing. */
function bodies(name: string, text: string): { name: string; body: string }[] {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const print = (node: ts.Node) => printer.printNode(ts.EmitHint.Unspecified, node, source).replace(/\s+/g, " ");
  return source.statements.flatMap((statement) => {
    if (ts.isFunctionDeclaration(statement) && statement.body) return [{ name: statement.name?.text ?? "", body: `(${statement.parameters.map(print).join(", ")}) ${print(statement.body)}` }];
    if (!ts.isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.flatMap((d) =>
      d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)) ? [{ name: d.name.getText(source), body: print(d.initializer) }] : [],
    );
  });
}

/** Body → where it is written, for the ones in more than one file. A few characters (`(x) => x.id`) are no copy. */
function copies(sources: [file: string, text: string][]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const [file, text] of sources) for (const { name, body } of bodies(file, text)) if (body.length >= 25) found.set(body, [...(found.get(body) ?? []), `${name} in ${file}`]);
  return new Map([...found].filter(([, where]) => new Set(where.map((w) => w.split(" in ")[1])).size > 1));
}

describe("a function is written once", () => {
  const found = copies(files.map((f) => [f, readFileSync(join(SRC, f), "utf8")]));

  it("no new copy: use the one there is, or move it to src/shared", () => {
    expect([...found].map(([, where]) => where.join(" · "))).toEqual([]);
  });

  it("sees a copy under another name, with other comments and spacing", () => {
    const one = "export const round2 = (n: number) => Math.round(n * 100) / 100;";
    const two = "/** Cents. */\nconst cents = (n: number) =>\n  // to the cent\n  Math.round(n * 100) / 100;";
    expect([...copies([["a.ts", one], ["b.ts", two]]).values()]).toEqual([["round2 in a.ts", "cents in b.ts"]]);
    expect(copies([["a.ts", one], ["b.ts", "const third = (n: number) => Math.round(n * 1000) / 1000;"]]).size).toBe(0);
  });
}, 60_000);

/** A style rule's lines, in any order, with where it is written. Two short rules that look alike are no copy. */
const LINES = 6;
function copiedRules(sources: [file: string, css: string][]): string[] {
  const found = new Map<string, string[]>();
  for (const [file, css] of sources)
    for (const [, selector, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
      const lines = body.split(";").map((line) => line.trim().replace(/\s+/g, " ")).filter(Boolean).sort();
      // Hiding a word from the eye only is always the same six lines, and a rule inside @media cannot `composes`.
      if (lines.length < LINES || (lines.includes("position: absolute") && lines.includes("width: 1px"))) continue;
      const key = lines.join("; ");
      found.set(key, [...(found.get(key) ?? []), `${selector.trim()} in ${file}`]);
    }
  return [...found.values()].filter((where) => new Set(where.map((w) => w.split(" in ")[1])).size > 1).map((where) => where.join(" · "));
}

describe("a style is written once", () => {
  it("no rule is a copy of another file's: `composes` it from src/shared/css", () => {
    const css = readdirSync(SRC, { recursive: true, encoding: "utf8" }).map((f) => f.replace(/\\/g, "/")).filter((f) => f.endsWith(".css"));
    expect(css.length).toBeGreaterThan(50);
    expect(copiedRules(css.map((f) => [f, readFileSync(join(SRC, f), "utf8")]))).toEqual([]);
  });

  it("sees a copy with its lines in another order", () => {
    const lines = ["display: flex", "gap: 1px", "margin: 0", "padding: 0", "border: 0", "color: red"];
    const rule = (name: string, of: string[]) => `.${name} { ${of.join("; ")} }`;
    expect(copiedRules([["a.css", rule("a", lines)], ["b.css", rule("b", [...lines].reverse())]])).toEqual([".a in a.css · .b in b.css"]);
    expect(copiedRules([["a.css", rule("a", lines)], ["b.css", rule("b", lines.slice(1))]])).toEqual([]);
  });
});
