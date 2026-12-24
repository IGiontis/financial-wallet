import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Motion comes from one place (R21.3): every @keyframes is in motion.css, under one app-wide name. A stylesheet names
// it as it is; a CSS module writes `global(name)`, because a bare name there becomes a local one that exists nowhere,
// and the animation silently stops playing.

const ROOT = join(__dirname, "..", "..", "..");
const MOTION = "src/shared/motion/motion.css";

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, ext);
    return ext.test(name) ? [relative(ROOT, path).replace(/\\/g, "/")] : [];
  });
}

const read = (file: string) => readFileSync(join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const framesIn = (css: string) => [...css.matchAll(/@(?:-\w+-)?keyframes\s+([^\s{]+)/g)].map((m) => m[1]);

/** What an `animation` value may hold besides its name. */
const KEYWORDS = new Set(
  "normal reverse alternate alternate-reverse forwards backwards both infinite paused running ease ease-in ease-out ease-in-out linear step-start step-end".split(" "),
);
const NO_ANIMATION = /^(none|inherit|initial|unset|revert|revert-layer)$/;

/** Splits on `separator`, outside brackets only. */
function split(value: string, separator: RegExp): string[] {
  const out = [""];
  let depth = 0;
  for (const ch of value.trim()) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth === 0 && separator.test(ch)) out.push("");
    else out[out.length - 1] += ch;
  }
  return out.filter(Boolean);
}

/** The name in each comma-separated animation of a value, as written; "?" where none can be read. */
function namesIn(value: string): string[] {
  return split(value, /,/).flatMap((one) => {
    const words = split(one, /\s/).filter((w) => /^(global\(.*\)|-?[a-z_][\w-]*)$/i.test(w) && !KEYWORDS.has(w));
    if (words.length === 1 && NO_ANIMATION.test(words[0])) return [];
    return words.length ? words : ["?"];
  });
}

const sheets = files(join(ROOT, "src"), /\.css$/).map((file) => ({ file, css: read(file) }));
const defined = framesIn(read(MOTION));
const played = sheets.flatMap(({ file, css }) =>
  [...css.matchAll(/(?<![-\w])animation(?:-name)?\s*:\s*([^;}]+)/g)].flatMap((m) => namesIn(m[1]).map((name) => ({ file, name }))),
);

describe("motion comes from one place", () => {
  it("defines every @keyframes in motion.css, each name once", () => {
    expect(sheets.filter(({ file, css }) => file !== MOTION && framesIn(css).length > 0).map(({ file }) => file)).toEqual([]);
    expect(defined.length).toBeGreaterThan(0);
    expect(defined.filter((name, i) => defined.indexOf(name) !== i)).toEqual([]);
  });

  it("is loaded once, by index.css, outside any layer", () => {
    const imports = sheets.flatMap(({ file, css }) => [...css.matchAll(/@import\s[^;]*motion\.css[^;]*;/g)].map((m) => `${file} :: ${m[0]}`));
    expect(imports).toEqual(['src/index.css :: @import "./shared/motion/motion.css";']);
  });

  it("plays only keyframes motion.css defines — as global(name) in a CSS module, bare elsewhere", () => {
    expect(played.length).toBeGreaterThan(20);
    const wrong = played.filter(({ file, name }) => {
      const global = /^global\(([\w-]+)\)$/.exec(name);
      return Boolean(global) !== file.endsWith(".module.css") || !defined.includes(global ? global[1] : name);
    });
    expect(wrong.map(({ file, name }) => `${file} :: ${name}`)).toEqual([]);
  });

  it("holds no keyframes that nothing plays", () => {
    const names = new Set(played.map(({ name }) => name.replace(/^global\((.*)\)$/, "$1")));
    expect(defined.filter((name) => !names.has(name))).toEqual([]);
  });

  it("no component names an animation by hand", () => {
    const wrong = files(join(ROOT, "src"), /\.tsx?$/)
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) => /\banimation(?:Name)?\s*(?::|=)\s*["'`]|["']animation(?:-name)?["']/.test(read(file)));
    expect(wrong).toEqual([]);
  });

  it("can read a name out of an animation value", () => {
    expect(namesIn("global(fade-in) var(--motion-base, 0.2s) cubic-bezier(0.2, 0, 0, 1) both")).toEqual(["global(fade-in)"]);
    expect(namesIn("row-flash, cell-edge-start")).toEqual(["row-flash", "cell-edge-start"]);
    expect(namesIn("0.2s ease-out fade-in infinite")).toEqual(["fade-in"]);
    expect(namesIn("none")).toEqual([]);
    expect(namesIn("var(--which) 1s")).toEqual(["?"]);
  });
});
