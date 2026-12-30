import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Every corner is the corner of a KIND of thing: CSS and inline styles name the kind (`var(--radius-card)`), never a size, so
// one edit in shape.css moves every corner of that kind. Something inside something rounded takes the outer's corner less
// the room between: `calc(var(--radius-card) - 6px)`.

const ROOT = join(__dirname, "..", "..");

/** The kinds shape.css defines. */
const KINDS = ["card", "inset", "tile", "button", "button-sm", "field", "field-sm", "modal", "hero", "menu", "popover", "tooltip", "icon", "icon-sm", "cell", "mark", "tab", "pill", "chip", "progress", "round", "choice", "choice-item"];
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

  it("a small control or icon takes the small corner: the big one would make it a circle", () => {
    const wrong: string[] = [];
    const px = (block: string, side: string) => {
      const m = block.match(new RegExp(`(?:^|[\\s;])${side}:\\s*([\\d.]+)(px|rem)\\s*;`));
      return m ? Number(m[1]) * (m[2] === "rem" ? 16 : 1) : Infinity;
    };
    for (const path of files(join(ROOT, "src"), /\.css$/)) {
      const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const [, selector, block] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        const height = px(block, "height");
        const big = (height < 34 && /radius: var\(--radius-(?:button|field)\)/.test(block)) || (height <= 30 && /radius: var\(--radius-icon\)/.test(block));
        if (big) wrong.push(`${relative(ROOT, path).replace(/\\/g, "/")} :: ${selector.trim()}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("Bootstrap's own small and large sizes take the app's corners, and no button brings another", () => {
    const shape = readFileSync(join(ROOT, "src/styles/shape.css"), "utf8");
    expect(shape).toMatch(/--radius-bs-sm: var\(--radius-button-sm\)/);
    expect(shape).toMatch(/--radius-bs-lg: var\(--radius-button\)/);
    expect(readFileSync(join(ROOT, "src/shared/buttons/ActionButton.module.css"), "utf8")).not.toMatch(/radius/);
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
