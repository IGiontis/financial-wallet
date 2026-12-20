import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Every corner is the corner of a KIND of thing (R21.1, the kit sheet approved 2026-12-20): CSS and inline styles
// name the kind — `var(--radius-card)`, `var(--radius-field)` … — never a size, so one edit in shape.css (or the
// `--radius-scale` dial) moves every corner of that kind. Something inside something rounded takes the outer's corner
// less the room between: `calc(var(--radius-card) - 6px)`.

const ROOT = join(__dirname, "..", "..");

/** The kinds shape.css defines. */
const KINDS = ["card", "tile", "button", "field", "modal", "hero", "menu", "popover", "tooltip", "icon", "cell", "mark", "tab", "pill", "chip", "progress", "round", "choice", "choice-item"];
const KIND = `var\\(--radius-(?:${KINDS.join("|")})\\)`;
/** One corner: a kind, a kind less a gap, nothing, or the parent's own. */
const CORNER = new RegExp(`^(?:0|inherit|${KIND}|calc\\(${KIND} - (?:[^()]+|var\\(--[\\w-]+\\))\\))$`);

/** `file :: value` → why it is not a kind. */
const ALLOWED: Record<string, string> = {
  "src/features/budget/components/css/GoalCard.module.css :: 50% 50% 0 0 / 100% 100% 0 0": "the goal tank's wave: an ellipse drawn on purpose",
};

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, ext);
    return ext.test(name) ? [path] : [];
  });
}

/** The corners of one value, split on the spaces outside brackets. */
function corners(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let word = "";
  for (const ch of value.trim()) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === " " && depth === 0) {
      if (word) out.push(word);
      word = "";
    } else word += ch;
  }
  if (word) out.push(word);
  return out;
}

const ok = (value: string) => corners(value).every((c) => CORNER.test(c));

describe("corners come from their kind", () => {
  it("every border-radius in the stylesheets names a kind", () => {
    const wrong: string[] = [];
    for (const path of files(join(ROOT, "src"), /\.css$/)) {
      const file = relative(ROOT, path).replace(/\\/g, "/");
      if (file === "src/styles/shape.css") continue;
      for (const m of readFileSync(path, "utf8").matchAll(/(?<![-\w])border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius:\s*([^;]+);/g)) {
        const value = m[1].trim().replace(/\s+/g, " ");
        if (!ok(value) && !ALLOWED[`${file} :: ${value}`]) wrong.push(`${file} :: ${value}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("every inline borderRadius names a kind", () => {
    const wrong: string[] = [];
    for (const path of files(join(ROOT, "src"), /\.tsx?$/)) {
      if (/\.test\.tsx?$/.test(path)) continue;
      const file = relative(ROOT, path).replace(/\\/g, "/");
      for (const m of readFileSync(path, "utf8").matchAll(/borderRadius:\s*([^,}\n]+)/g)) {
        const raw = m[1].trim();
        const value = raw.replace(/^["'`]|["'`]$/g, "");
        if (raw !== "0" && !ok(value)) wrong.push(`${file} :: ${raw}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("the old size names are gone from every stylesheet and component", () => {
    const old = /--(?:border-)?radius-(?:xs|sm|md|lg|xl|xxl)\b/;
    const wrong = files(join(ROOT, "src"), /\.(css|tsx?)$/)
      .filter((path) => !/\.test\.tsx?$/.test(path))
      .map((path) => relative(ROOT, path).replace(/\\/g, "/"))
      .filter((file) => old.test(readFileSync(join(ROOT, file), "utf8")));
    expect(wrong).toEqual([]);
  });
});
