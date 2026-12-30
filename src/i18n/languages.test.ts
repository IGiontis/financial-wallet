import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { firstScreenInPage, namesInEveryLanguage } from "../../vite.start.ts";
import el from "./locales/el.json";
import en from "./locales/en.json";
import names from "virtual:names";

// A device downloads only the language it reads: what is known before that, what happens when the other one is asked for.

/** The app's i18n as a page load has it: no language's file yet. `fail`: the languages whose file does not come. */
async function freshI18n(fail: string[] = []) {
  vi.resetModules();
  const down = new Set(fail);
  let release: () => void = () => {};
  const held = new Promise<void>((done) => (release = done));
  const file = (code: string, words: object) => async () => {
    if (code === "el" && down.has("slow")) await held;
    if (down.has(code)) throw new Error("no connection");
    return { default: words };
  };
  vi.doMock("./locales/en.json", file("en", en));
  vi.doMock("./locales/el.json", file("el", el));
  const app = await import("./index");
  return { ...app, i18n: app.default, down, release };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.doUnmock("./locales/en.json");
  vi.doUnmock("./locales/el.json");
  vi.resetModules();
});

describe("before a language's file has come", () => {
  it("only the names needed in every language are known, the same as in the files", async () => {
    const { i18n } = await freshI18n();
    for (const [code, words] of [["en", en], ["el", el]] as const) {
      expect(names[code]).toEqual({ categories: words.categories, business: { profit: words.business.profit, loss: words.business.loss } });
      expect(i18n.getFixedT(code)("categories.rent")).toBe(words.categories.rent);
      expect(i18n.getFixedT(code)("business.profit")).toBe(words.business.profit);
    }
    expect(i18n.getFixedT("en")("nav.settings")).toBe("nav.settings");
  });

  it("one language brings its own words and not the other's", async () => {
    const { i18n, loadLanguage } = await freshI18n();
    await loadLanguage("el");
    expect(i18n.getFixedT("el")("nav.settings")).toBe(el.nav.settings);
    expect(i18n.getFixedT("el")("business.profit")).toBe(el.business.profit);
    expect(i18n.exists("nav.settings", { lng: "en", fallbackLng: "en" })).toBe(false);
  });
});

describe("changing language", () => {
  it("waits for the words, then turns the app and keeps the choice", async () => {
    const { i18n, loadLanguage, switchLanguage } = await freshI18n();
    await loadLanguage("en");
    expect(await switchLanguage("el-GR")).toBe(true);
    expect(i18n.resolvedLanguage).toBe("el");
    expect(i18n.t("nav.settings")).toBe(el.nav.settings);
    expect(localStorage.getItem("app-language")).toBe("el");
  });

  it("stays in the language it has when the words do not come, and can be asked again", async () => {
    const { i18n, loadLanguage, switchLanguage, down } = await freshI18n(["el"]);
    await loadLanguage("en");
    await i18n.changeLanguage("en");
    expect(await switchLanguage("el")).toBe(false);
    expect(i18n.t("nav.settings")).toBe(en.nav.settings);
    down.clear();
    expect(await switchLanguage("el")).toBe(true);
    expect(i18n.t("nav.settings")).toBe(el.nav.settings);
  });

  it("two asked for in a row: the last one is the one it ends in", async () => {
    const { i18n, loadLanguage, switchLanguage, release } = await freshI18n(["slow"]);
    await loadLanguage("en");
    const first = switchLanguage("el");
    await switchLanguage("en");
    release();
    await first;
    expect(i18n.resolvedLanguage).toBe("en");
  });

  it("a code it does not know is English", async () => {
    const { languageCode } = await freshI18n();
    expect(["el-GR", "el", "en-US", "fr", undefined].map(languageCode)).toEqual(["el", "el", "en", "en", "en"]);
  });
});

describe("the build", () => {
  const write = (html: string, bundle?: object) => {
    const hook = firstScreenInPage().transformIndexHtml as { handler: (html: string, ctx: object) => string };
    return hook.handler(html, { bundle });
  };
  const FILES = '<script type="application/json" id="language-files">';
  const PLACES = `<!-- tokens -->${FILES}{}</script>`;
  const chunk = (fileName: string, id: string) => ({ type: "chunk", fileName, moduleIds: [id] });
  const both = { a: chunk("assets/x-1.js", "C:\\app\\src\\i18n\\locales\\en.json"), b: chunk("assets/y-2.js", "/app/src/i18n/locales/el.json"), c: { type: "asset", fileName: "z.css" } };

  it("writes each language's file into the page", () => {
    expect(write(`${PLACES}</body>`, both)).toContain(`${FILES}{"en":"/assets/x-1.js","el":"/assets/y-2.js"}</script>`);
  });

  it("puts the stylesheets under the first screen, in their order, and leaves the icon where it is", () => {
    const [a, b] = ["a", "b"].map((name) => `<link rel="stylesheet" crossorigin href="/assets/${name}.css">`);
    const page = write(`<head><link rel="icon" href="/i.svg">${a}${b}${PLACES}</head><body><div class="start"></div></body>`, both);
    const at = [`<link rel="icon"`, "</head>", `class="start"`, a, b, "</body>"].map((part) => page.indexOf(part));
    expect(at).toEqual([...at].sort((x, y) => x - y));
    expect(at[0]).toBeGreaterThan(-1);
    expect(page.match(/stylesheet/g)).toHaveLength(2);
  });

  it("writes in the colours and measures, in development too, whole and without their comments", () => {
    const page = write(PLACES);
    for (const file of ["tokens", "shape"]) {
      const css = readFileSync(`src/styles/${file}.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const [declared] of css.matchAll(/--[\w-]+(?=:)/g)) expect(page).toContain(`${declared}:`);
      expect(page.match(/\{/g)!.length).toBeGreaterThan(css.match(/\{/g)!.length);
    }
    expect(page).not.toContain("<!-- tokens -->");
    expect(page).toContain(`${FILES}{}</script>`);
  });

  it("stops when a language has no file, or the page no place for what is written", () => {
    expect(() => write(PLACES, { a: both.a })).toThrow("el.json");
    expect(() => write("<html>", both)).toThrow("index.html");
  });

  it("answers for the names' module and for nothing else", () => {
    const { resolveId, load } = namesInEveryLanguage() as unknown as Record<"resolveId" | "load", (id: string) => string | undefined>;
    expect(load(resolveId("virtual:names")!)).toContain("Ενοίκιο");
    expect([resolveId("./names"), load("./names")]).toEqual([undefined, undefined]);
  });
});
