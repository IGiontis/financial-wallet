import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

// Bootstrap shows `FormFeedback` only as a later sibling of the wrong input itself. After a component that wraps its input the
// words are in the page and never seen: the field turns red and says nothing.

/** Their input (or, for the last three, the cell beside it) stands in the same parent as what follows. */
const BESIDE_ITS_INPUT = new Set(["Input", "MoneyInput", "DecimalInput", "SelectField", "InputGroupText", "Label", "span"]);

const files = readdirSync("src", { recursive: true })
  .map((f) => `src/${String(f).replaceAll("\\", "/")}`)
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."));

/** The element that stands right before each `FormFeedback` that waits to be shown (`d-block` shows by itself), by indentation. */
function beforeFeedback(text: string) {
  const lines = text.split(/\r?\n/);
  return lines.flatMap((line, i) => {
    if (!/<FormFeedback/.test(line) || /d-block/.test(line)) return [];
    const indent = line.search(/\S/);
    for (let j = i - 1; j >= 0; j--) {
      const open = /^(\s*)<([A-Za-z]+)/.exec(lines[j]);
      if (open && open[1].length <= indent) return [{ line: i + 1, tag: open[2] }];
    }
    return [];
  });
}

/** The lines where what is drawn after a refused press is not the common red line, or has a look of its own. */
function ownLines(text: string) {
  return [...text.matchAll(/\{(?:tried\b|touched\b|askedToAccept\b)[^<>{}]*&&\s*\(?\s*<(\w+)([^>]*)/g)]
    .filter(([, tag, props]) => tag !== "FormFeedback" && !props.includes("invalid-feedback"))
    .concat([...text.matchAll(/className=\{styles\.\w*(?:[eE]rror|[pP]roblem)\w*\}/g)])
    .map((m) => text.slice(0, m.index).split("\n").length);
}

describe("a field that turns red says why", () => {
  it("never puts FormFeedback after a component that wraps its input", () => {
    const found = files.flatMap((file) => beforeFeedback(readFileSync(file, "utf8")).map((f) => ({ ...f, file })));
    expect(found.length).toBeGreaterThan(50);
    expect(found.filter((f) => !BESIDE_ITS_INPUT.has(f.tag)).map((f) => `${f.file}:${f.line} after <${f.tag}>`)).toEqual([]);
  });

  it("sees one that is hidden", () => {
    expect(beforeFeedback("  <DateField\n    invalid\n  />\n  <FormFeedback>why</FormFeedback>")).toEqual([{ line: 4, tag: "DateField" }]);
    expect(beforeFeedback('  <DateField\n    invalid\n  />\n  {bad && <FormFeedback className="d-block">why</FormFeedback>}')).toEqual([]);
  });

  // `wrongField.ts` shakes what carries the common mark: a line of a form's own look would turn red and stand still.
  it("says it with the common line, the one that shakes", () => {
    const own = files.flatMap((file) => ownLines(readFileSync(file, "utf8")).map((line) => `${file}:${line}`));
    expect(own).toEqual([]);
    expect(ownLines('{tried && !name && <p className="text-danger">why</p>}')).toEqual([1]);
    expect(ownLines('{tried && !name && (\n  <div className="invalid-feedback d-block">why</div>\n)}')).toEqual([]);
  });
});
