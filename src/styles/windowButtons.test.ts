import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import el from "../i18n/locales/el.json";

// R100 — a window's buttons do not all look alike (.claude/rules/ui.md, rule 15b): one filled button at most, delete with
// its word and only where the record is shown, and no «Κλείσιμο» under a header that has its ×.

const SRC = join(__dirname, "..");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$|^(test|demo)\//.test(f));

/** Forms that keep a delete, each with why. */
const DELETE_IN_FORM: Record<string, string> = {
  "features/plannerPage/components/EntryEditor.tsx": "one-off money and a line without categories have no other window; a limit is deleted from LineSpendSheet",
};

/** `ActionButton`s drawn filled; the rest are outlined or plain. */
const FILLED = ["save", "next", "confirm", "add", "destroy", "caution"];

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
interface Window {
  file: string;
  line: number;
  text: string;
  /** The most filled buttons its footer can show at once. */
  filled: number;
}

const attr = (tag: Tag, name: string) => tag.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);

type Consts = Map<string, ts.Expression>;
/** What each condition comes to: `step` → "review", `paid` → true. */
type Case = Map<string, string | boolean>;

const bare = (node: ts.Node): ts.Node => (ts.isParenthesizedExpression(node) ? bare(node.expression) : node);
const AND = ts.SyntaxKind.AmpersandAmpersandToken;
const OR = ts.SyntaxKind.BarBarToken;
/** `step === "review"`: the name, the word, and whether it asks for «not». */
const compared = (node: ts.Node) => {
  if (!ts.isBinaryExpression(node) || !ts.isStringLiteral(node.right)) return undefined;
  const not = node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken;
  return not || node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ? { name: node.left.getText(), word: node.right.text, not } : undefined;
};

/** Every value the conditions of a piece of JSX tell apart. */
function conditions(root: ts.Node, consts: Consts): Map<string, Set<string | boolean>> {
  const values = new Map<string, Set<string | boolean>>();
  const add = (name: string, ...some: (string | boolean)[]) => values.set(name, new Set([...(values.get(name) ?? []), ...some]));
  const ask = (given: ts.Node): void => {
    const node = bare(given);
    if (ts.isPrefixUnaryExpression(node)) return ask(node.operand);
    if (ts.isBinaryExpression(node) && [AND, OR].includes(node.operatorToken.kind)) return [node.left, node.right].forEach(ask);
    const is = compared(node);
    if (is) add(is.name, is.word, "");
    else add(node.getText(), true, false);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isConditionalExpression(node)) ask(node.condition);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === AND && ts.isJsxExpression(node.parent)) ask(node.left);
    if (ts.isIdentifier(node) && ts.isJsxExpression(node.parent) && consts.has(node.text)) visit(consts.get(node.text)!);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return values;
}

const everyCase = (values: Map<string, Set<string | boolean>>): Case[] =>
  [...values].reduce<Case[]>((cases, [name, some]) => cases.flatMap((c) => [...some].map((value) => new Map([...c, [name, value]]))), [new Map()]);

function holds(given: ts.Node, now: Case): boolean {
  const node = bare(given);
  if (ts.isPrefixUnaryExpression(node)) return !holds(node.operand, now);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === AND) return holds(node.left, now) && holds(node.right, now);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === OR) return holds(node.left, now) || holds(node.right, now);
  const is = compared(node);
  if (is) return (now.get(is.name) === is.word) !== is.not;
  // A condition nobody listed is taken as met: the footer at its fullest.
  return now.get(node.getText()) !== false;
}

/** How many filled buttons a piece of JSX shows in one case. */
function filledIn(node: ts.Node, consts: Consts, now: Case): number {
  if (ts.isConditionalExpression(node)) return filledIn(holds(node.condition, now) ? node.whenTrue : node.whenFalse, consts, now);
  if (ts.isBinaryExpression(node)) return holds(node.left, now) ? filledIn(node.right, consts, now) : 0;
  if (ts.isIdentifier(node)) return consts.has(node.text) ? filledIn(consts.get(node.text)!, consts, now) : 0;
  // `intent="save"`, or a helper's argument: `takeOut(label, "confirm")`.
  if (ts.isStringLiteral(node)) return FILLED.includes(node.text) ? 1 : 0;
  if (ts.isCallExpression(node)) return node.arguments.filter(ts.isStringLiteral).some((a) => FILLED.includes(a.text)) ? 1 : 0;
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    const tag = ts.isJsxElement(node) ? node.openingElement : node;
    const name = tag.tagName.getText();
    if (name === "ActionButton") {
      const intent = attr(tag, "intent")?.initializer;
      return intent ? filledIn(ts.isJsxExpression(intent) ? intent.expression! : intent, consts, now) : 0;
    }
    if (name === "Button") return attr(tag, "outline") || /"link"/.test(attr(tag, "color")?.initializer?.getText() ?? "") ? 0 : 1;
  }
  let sum = 0;
  ts.forEachChild(node, (child) => {
    // `back` and `remove` are of a window's own slots.
    if (!ts.isJsxAttributes(child) || (ts.isJsxOpeningElement(node) && node.tagName.getText() === "DialogFooter")) sum += filledIn(child, consts, now);
  });
  return sum;
}

const mostFilled = (footer: ts.JsxElement, consts: Consts) => Math.max(...everyCase(conditions(footer, consts)).map((now) => filledIn(footer, consts, now)));

/** Every footer of a dialog in a source. */
function windows(file: string, text: string): Window[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const consts: Consts = new Map();
  const found: Window[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && !ts.isArrowFunction(node.initializer)) consts.set(node.name.text, node.initializer);
    if (ts.isJsxElement(node) && /^(DialogFooter|ModalFooter)$/.test(node.openingElement.tagName.getText())) {
      found.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.getText(), filled: mostFilled(node, consts) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const greek = (key: string) => key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], el);
const saysClose = (text: string) => [...text.matchAll(/\bt\(\s*"([^"]+)"/g)].some(([, key]) => greek(key) === "Κλείσιμο");
const bareDelete = (text: string) => [...text.matchAll(/<DeleteButton\b[\s\S]*?\/>/g)].some(([tag]) => /\biconOnly\b/.test(tag));
const isForm = (text: string) => /\{\.\.\.FORM_MODAL\}|<DialogFooter\s[^>]*?\bback=/.test(text);

const read = (file: string) => readFileSync(join(SRC, file), "utf8");
const all = files.flatMap((f) => windows(f, read(f)));
const at = (w: Window) => `${w.file}:${w.line}`;

describe("a window's buttons (rule 15b)", () => {
  it("shows one filled button at most", () => {
    expect(all.length).toBeGreaterThan(40);
    expect(all.filter((w) => w.filled > 1).map(at), "keep filled what is pressed most; the other is `secondary`, or a row of an ActionList").toEqual([]);
  });

  it("has no «Κλείσιμο»: the × in the header closes it", () => {
    expect(all.filter((w) => saysClose(w.text)).map(at)).toEqual([]);
  });

  it("writes delete with its word", () => {
    expect(all.filter((w) => bareDelete(w.text)).map(at)).toEqual([]);
  });

  it("hands its buttons straight to `DialogFooter`, whose sizes a wrapper would undo", () => {
    expect(all.filter((w) => w.text.startsWith("<DialogFooter") && /<div\b/.test(w.text)).map(at)).toEqual([]);
  });

  it("keeps the way back on one line and every button equally tall", () => {
    const css = read("shared/css/DialogFooter.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const rule = (selector: string) => css.split("}").find((r) => r.trim().startsWith(`${selector} {`));
    expect(rule(".foot")).toContain("align-items: stretch");
    expect(rule(".foot :global(.btn)")).toContain("min-height: var(--control-h)");
    expect(rule(".left")).toContain("flex-shrink: 0");
    expect(rule(".left :global(.btn)")).toContain("white-space: nowrap");
  });

  it("keeps delete out of the edit forms: it stands in the window that shows the record", () => {
    const found = files.filter((f) => /<DeleteButton\b/.test(read(f)) && isForm(read(f)));
    expect(found.sort()).toEqual(Object.keys(DELETE_IN_FORM).sort());
  });

  it("sees each of them when it is there", () => {
    const one = (inside: string) => windows("x.tsx", `const x = <ModalFooter>${inside}</ModalFooter>;`)[0];
    expect(one(`<ActionButton intent="add">a</ActionButton><ActionButton intent="save">b</ActionButton>`).filled).toBe(2);
    expect(one(`{a ? <ActionButton intent="next">a</ActionButton> : <ActionButton intent="save">b</ActionButton>}`).filled).toBe(1);
    expect(one(`<ActionButton intent={a ? "edit" : "confirm"}>a</ActionButton><Button color="danger">b</Button><Button outline>c</Button>`).filled).toBe(2);
    // The same condition twice is one case, not two buttons at once.
    expect(one(`<ActionButton intent={a ? "edit" : "confirm"}>a</ActionButton>{a && <ActionButton intent="confirm">b</ActionButton>}`).filled).toBe(1);
    expect(one(`{step === "a" && <ActionButton intent="next">a</ActionButton>}{(step === "b" || step === "c") && <ActionButton intent="save">b</ActionButton>}`).filled).toBe(1);
    expect(saysClose(one(`<ActionButton intent="cancel">{t("common.close")}</ActionButton>`).text)).toBe(true);
    expect(bareDelete(one(`<DeleteButton onClick={() => go()} iconOnly />`).text)).toBe(true);
    expect(isForm(`<DialogFooter\n  back={a}>`)).toBe(true);
  });
});
