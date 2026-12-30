import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

// A `catch` does something about what went wrong: tells the reader, tries again, puts back what was there, or tells us
// (`reportAppError`). Where the right thing is to do nothing, a comment inside it (or on the line above a `.catch`) says why.

const SRC = join(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "test" ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

const hasComment = (text: string) => /\/\/|\/\*/.test(text);
const isNothing = (node: ts.Node): boolean =>
  (ts.isBlock(node) && node.statements.length === 0) || (ts.isIdentifier(node) && node.text === "undefined") || node.kind === ts.SyntaxKind.NullKeyword || (ts.isVoidExpression(node) && ts.isNumericLiteral(node.expression));
/** `console.error(…)` alone: nobody reads a phone's console. */
const isConsoleOnly = (block: ts.Block) =>
  block.statements.length > 0 && block.statements.every((s) => ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && s.expression.expression.getText().startsWith("console."));

function idle(source: string, name: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const say = (node: ts.Node, what: string) => found.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${what}`);
  const visit = (node: ts.Node) => {
    if (ts.isCatchClause(node)) {
      if (node.block.statements.length === 0 && !hasComment(node.block.getText())) say(node, "an empty catch");
      if (isConsoleOnly(node.block)) say(node, "a catch that only writes to the console");
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "catch") {
      const [handler] = node.arguments;
      if (handler && ts.isArrowFunction(handler)) {
        const line = file.getLineAndCharacterOfPosition(node.expression.name.getStart()).line;
        const lines = source.split("\n");
        const said = hasComment(handler.getText()) || hasComment(lines[line]) || (line > 0 && /^\s*(\/\/|\*|\/\*)/.test(lines[line - 1]));
        if (isNothing(handler.body) && !said) say(handler, "a .catch that does nothing");
        if (ts.isBlock(handler.body) && isConsoleOnly(handler.body)) say(handler, "a .catch that only writes to the console");
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("what a catch does", () => {
  it("finds the idle ones and leaves the rest", () => {
    expect(idle("try { a() } catch {}", "x.ts")).toHaveLength(1);
    expect(idle("try { a() } catch (e) { console.error(e) }", "x.ts")).toHaveLength(1);
    expect(idle("a().catch(() => undefined)", "x.ts")).toHaveLength(1);
    expect(idle("a().catch(() => {})", "x.ts")).toHaveLength(1);
    expect(idle("try { a() } catch { /* the next start tries again */ }", "x.ts")).toEqual([]);
    expect(idle("// The next start tries again.\na().catch(() => {})", "x.ts")).toEqual([]);
    expect(idle("try { a() } catch (e) { tell(e) }", "x.ts")).toEqual([]);
    expect(idle("a().catch(tell)", "x.ts")).toEqual([]);
  });

  it("no catch in the app is idle without saying why", () => {
    const all = files(SRC).flatMap((path) => {
      const source = readFileSync(path, "utf8");
      return source.includes("catch") ? idle(source, relative(SRC, path).replace(/\\/g, "/")) : [];
    });
    expect(all).toEqual([]);
  });
});
