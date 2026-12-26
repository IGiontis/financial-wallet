import { describe, expect, it } from "vitest";
import ts from "typescript";
import { readdirSync, readFileSync } from "node:fs";

// [window:back]: a window that closes itself to open another hands over the way back (`useWayBack`), so that «Ακύρωση»
// in the second brings the first back. What gives it away: one handler of a window that empties one state (`setView(null)`)
// and fills another (`setDeleting(record)`).

const files = (readdirSync("src", { recursive: true }) as string[]).map((f) => `src/${f.replaceAll("\\", "/")}`).filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$|^src\/(test|demo)\//.test(f));

/**
 * Handlers `onX={…}` that swap one window's state for another's and never say the way back. Not a window's «go on to…»: a
 * plain button of the page, its own «‹ Πίσω», work done (save), a list filtered to a name (`onShow`).
 */
export function swaps(text: string): string[] {
  const source = ts.createSourceFile("x.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && /^on(?!(?:Close|Change|Click|Back|Save|Show)\b)[A-Z]/.test(node.name.getText())) {
      const body = node.initializer?.getText() ?? "";
      const emptied = [...body.matchAll(/\bset(\w+)\(null\)/g)].map((m) => m[1]);
      const filled = [...body.matchAll(/\b(?:set|open)([A-Z]\w*)\((?!null\b|false\b|undefined\b|\))/g)].map((m) => m[1]);
      if (emptied.length && filled.some((name) => !emptied.includes(name)) && !/\bway\.|\bleave[A-Z]/.test(body)) found.push(`${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.name.getText()}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("[window:back] a window that opens another says how to come back", () => {
  it("in every page", () => {
    const found = files.flatMap((f) => swaps(readFileSync(f, "utf8")).map((at) => `${f}:${at}`));
    expect(found).toEqual([]);
  });

  it("sees one that forgot, and leaves alone one that did not", () => {
    expect(swaps(`<View onDelete={() => { setDeleting(viewing); setViewing(null); }} />`)).toEqual(["1 onDelete"]);
    expect(swaps(`<View onDelete={() => { setDeleting(viewing); leaveView(); }} />`)).toEqual([]);
    expect(swaps(`<View onEdit={() => { way.from(() => setViewing(line)); setViewing(null); setEditor(line); }} />`)).toEqual([]);
    expect(swaps(`<View onClose={() => setViewing(null)} />`)).toEqual([]);
  });
});
