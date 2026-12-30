import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

// What the app's start needs from the build: its first screen is in index.html, and only the reader's language is downloaded.

const LANGUAGES = ["en", "el"] as const;
const file = (code: string) => `src/i18n/locales/${code}.json`;

const NAMES = "virtual:names";

/**
 * `virtual:names`: the few words that must be known in every language at once, whichever one is on screen, taken from the
 * languages' own files. A category typed as «Ενοίκιο» is the «Rent» that exists, and the search finds «Profit» and «Κέρδος».
 */
export function namesInEveryLanguage(): Plugin {
  const pick = (code: string) => {
    const { categories, business } = JSON.parse(readFileSync(file(code), "utf8"));
    return { categories, business: { profit: business.profit, loss: business.loss } };
  };
  return {
    name: "names-in-every-language",
    resolveId: (id) => (id === NAMES ? `\0${NAMES}` : undefined),
    load: (id) => (id === `\0${NAMES}` ? `export default ${JSON.stringify(Object.fromEntries(LANGUAGES.map((code) => [code, pick(code)])))}` : undefined),
  };
}

/** Where the page's script reads each language's file from. */
const FILES = '<script type="application/json" id="language-files">';

const put = (html: string, place: string, what: string) => {
  if (!html.includes(place)) throw new Error(`index.html has no «${place}»`);
  return html.replace(place, () => what);
};

/** A stylesheet without its comments and spaces. */
const small = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/ ?([{};,]) ?/g, "$1").trim();

/**
 * index.html draws the first screen by itself. Written into it: the colours and the measures (tokens.css, shape.css) and, in a
 * build, each language's file, for its script to ask for the reader's own before any code of the app runs. A build's stylesheets go
 * under the first screen, which would otherwise wait for them; React's code still does.
 */
export function firstScreenInPage(): Plugin {
  return {
    name: "first-screen-in-page",
    transformIndexHtml: {
      order: "post",
      handler(page, { bundle }) {
        const html = put(page, "<!-- tokens -->", `<style>${["tokens", "shape"].map((name) => small(readFileSync(`src/styles/${name}.css`, "utf8"))).join("")}</style>`);
        if (!bundle) return html;
        const chunks = Object.values(bundle);
        const files = LANGUAGES.map((code) => {
          const chunk = chunks.find((one) => one.type === "chunk" && one.moduleIds.some((id) => id.replace(/\\/g, "/").endsWith(file(code))));
          if (!chunk) throw new Error(`no built file holds ${file(code)}`);
          return [code, `/${chunk.fileName}`];
        });
        const sheets = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
        const under = sheets.reduce((rest, sheet) => rest.replace(sheet, ""), html);
        return put(put(under, `${FILES}{}`, `${FILES}${JSON.stringify(Object.fromEntries(files))}`), "</body>", `${sheets.join("\n    ")}\n  </body>`);
      },
    },
  };
}
