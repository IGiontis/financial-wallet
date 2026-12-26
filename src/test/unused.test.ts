import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import el from "../i18n/locales/el.json";

// Nothing stays that nothing uses (CLAUDE.md, «Clean up as you go»): what a change leaves behind goes in the same change.
// A name put together while the app runs (`tone_${tone}`) counts as used when it fits what is put together.

const SRC = join(__dirname, "..");
type Files = Record<string, string>;

const all: Files = Object.fromEntries(
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith(".d.ts"))
    .map((f) => [f, readFileSync(join(SRC, f), "utf8")]),
);

const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const isTest = (f: string) => /\.test\.tsx?$|^test\/|Test\.ts$/.test(f);
const wordsOf = (text: string) => new Set(text.match(/[A-Za-z_$][\w$]*/g));
const namesOf = (text: string) => new Set(text.match(/[\w-]+/g));

/** The names a template can build, each value in it standing for anything: `tone_${tone}`, `--${tone}-chip${strong ? "-strong" : ""}`. */
const built = (text: string, templates: RegExp) =>
  [...text.matchAll(templates)]
    .map(([, template]) => template.split(/\$\{[^}]*\}/))
    .filter((fixed) => fixed.length > 1 && /\w/.test(fixed.join("")))
    .map((fixed) => new RegExp(`^${fixed.map((part) => part.replace(/\./g, "\\.")).join("[\\w.-]*")}$`));
const fits = (name: string, templates: RegExp[]) => templates.some((template) => template.test(name));

function unused(files: Files) {
  const code = Object.entries(files).filter(([f]) => /\.tsx?$/.test(f) && !isTest(f)).map(([f, text]) => [f, bare(text)] as const);
  const css = Object.entries(files).filter(([f]) => f.endsWith(".css")).map(([f, text]) => [f, bare(text)] as const);

  const words = code.map(([f, text]) => [f, wordsOf(text)] as const);
  const usedIn = new Map<string, number>();
  for (const [, set] of words) for (const word of set) usedIn.set(word, (usedIn.get(word) ?? 0) + 1);
  const exported = code.flatMap(([f, text]) =>
    [...text.matchAll(/^export (?:async )?(?:function|const|let|class|interface|type|enum) ([\w$]+)/gm)]
      .map(([, name]) => name)
      .filter((name) => usedIn.get(name) === 1 && text.split(new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`)).length === 2)
      .map((name) => `${name} in ${f}`),
  );

  const imported = new Set(code.flatMap(([f, text]) => [...text.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)].map(([, to]) => posix.join(posix.dirname(f), to).replace(/\.tsx?$/, ""))));
  const alone = code.map(([f]) => f).filter((f) => f !== "main.tsx" && !imported.has(f.replace(/(\/index)?\.tsx?$/, "")) && !imported.has(f.replace(/\.tsx?$/, "")));

  const composed = namesOf(css.flatMap(([, text]) => text.match(/composes:[^;]*/g) ?? []).join(" "));
  const classes = css.filter(([f]) => f.endsWith(".module.css")).flatMap(([f, text]) => {
    const users = code.filter(([, c]) => c.includes(f.slice(f.lastIndexOf("/") + 1))).map(([, c]) => c).join("\n");
    const inUse = namesOf(users);
    const templates = built(users, /\[`((?:[\w-]|\$\{[^}]*\})+)`\]/g);
    const own = text.replace(/:global\([^)]*\)/g, "").replace(/composes:[^;]*;/g, "");
    return [...new Set([...own.matchAll(/\.([a-zA-Z_][\w-]*)(?=[^{};]*\{)/g)].map(([, name]) => name))].filter((name) => !inUse.has(name) && !composed.has(name) && !fits(name, templates)).map((name) => `.${name} in ${f}`);
  });

  const everything = [...code, ...css].map(([, text]) => text).join("\n");
  const read = new Set([...everything.matchAll(/(?:var\(\s*|["'`])(--[\w-]+)/g)].map(([, name]) => name));
  const templates = built(everything, /(--(?:[\w-]|\$\{[^}]*\})+)/g);
  const variables = [...new Set(css.flatMap(([, text]) => [...text.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)].map(([, name]) => name)))].filter((name) => !/^--(bs|toastify)-/.test(name) && !read.has(name) && !fits(name, templates));

  return { exported, alone, classes, variables };
}

const keysOf = (words: object, prefix = ""): string[] => Object.entries(words).flatMap(([key, value]) => (value && typeof value === "object" && !Array.isArray(value) ? keysOf(value, `${prefix}${key}.`) : [prefix + key]));

function unusedWords(keys: string[], text: string) {
  const asked = new Set([...text.matchAll(/["'`]([\w.]+)(?:\|[^"'`\n]*)?["'`]/g)].map(([, key]) => key));
  const templates = built(text, /`((?:[\w.]|\$\{[^}]*\})*\.(?:[\w.]|\$\{[^}]*\})*)/g);
  return keys.filter((key) => {
    const name = key.replace(/_(zero|one|other)$/, "");
    return !asked.has(name) && !fits(name, templates);
  });
}

/** Kept though the app itself never reads them, and why. One the app starts to use, or that is gone, comes off the list. */
const FOR_TESTS = "only the tests call it: to set the app up, or to write the day they expect";
const KEPT: Record<string, string> = {
  "enterDemo in demo/demoMode.ts": FOR_TESTS,
  "exitDemo in demo/demoMode.ts": FOR_TESTS,
  "DAY_TONE in features/calendar/dayTone.ts": FOR_TESTS,
  "resetIncomesMigration in features/incomes/useIncomesMigration.ts": FOR_TESTS,
  "localDelete in lib/localStore.ts": FOR_TESTS,
  "resetPreviousOpen in lib/sessionHint.ts": FOR_TESTS,
  "formatDayMonthWeekday in shared/utils/dates.ts": FOR_TESTS,
  "formatWeekdayDay in shared/utils/dates.ts": FOR_TESTS,
  "tomorrow in shared/utils/dates.ts": FOR_TESTS,
  "resetPendingRecords in shared/utils/pendingRecords.ts": FOR_TESTS,
  "--base-color": "the loading skeleton's library reads it",
  "--highlight-color": "the loading skeleton's library reads it",
  "--card-veil": "contrast.test.ts reads it, beside its -rgb twin",
};

describe("nothing stays that nothing uses", { timeout: 30_000 }, () => {
  const found = unused(all);
  const left = (list: string[]) => list.filter((name) => !KEPT[name]);

  it("no function, type or value", () => expect(left(found.exported)).toEqual([]));
  it("no file", () => expect(found.alone).toEqual([]));
  it("no class of a CSS module", () => expect(found.classes).toEqual([]));
  it("no CSS variable", () => expect(left(found.variables)).toEqual([]));

  it("no word", () => {
    const code = Object.entries(all).filter(([f]) => /\.tsx?$/.test(f) && !isTest(f)).map(([, text]) => bare(text)).join("\n");
    expect(unusedWords(keysOf(el), code)).toEqual([]);
  });

  it("and what is kept on purpose is still unused", () => {
    expect(Object.keys(KEPT).filter((name) => ![...found.exported, ...found.variables].includes(name))).toEqual([]);
  });

  it("sees each kind left behind, and takes nothing that is used", () => {
    const files: Files = {
      "main.tsx": 'import { a } from "./a";\na();',
      "a.ts": 'import s from "./a.module.css";\nexport const a = () => [s.used, s[`tone_${x}`], "var(--read)", `--${x}-chip${y ? "-strong" : ""}`];\n// gone\nexport const gone = 1;\nexport type Own = 1;\nconst b: Own = 1;',
      "a.test.ts": 'import { gone } from "./a";',
      "lost.ts": "const c = 1;",
      "a.module.css": ".used { --read: 1; --red-chip-strong: 1; --red-edge: 1; --unread: 1; composes: base from \"./b.module.css\"; }\n.tone_red {}\n.old:hover {}",
      "b.module.css": ".base {}",
    };
    expect(unused(files)).toEqual({ exported: ["gone in a.ts"], alone: ["lost.ts"], classes: [".old in a.module.css"], variables: ["--red-edge", "--unread"] });
    expect(unusedWords(["a.b", "a.c_one", "a.step2", "v.min", "b.soon", "a.old"], 't("a.b"); t("a.c"); t(`a.step${n}`); t(`${b}.soon`); "v.min|3"; const path = `${where}.${k}`')).toEqual(["a.old"]);
  });
});
