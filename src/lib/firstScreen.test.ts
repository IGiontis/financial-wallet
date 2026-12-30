import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "../i18n";
import { startsInDemo } from "../demo/demoMode";
import { toNavStyle } from "../context/themeContextValue";
import { MOTION_KEY } from "../shared/hooks/useMotionEffects";
import { PAGE_GROUPS, pageGroupFor } from "../shared/utils/pageIcons";
import { hadSession, isKnownDevice, KNOWN_DEVICE_KEY, SIGNED_OUT_KEY } from "./sessionHint";

// index.html draws the first screen before any code of the app has come, so its script decides by itself what the app
// decides later. Read from there and run as the browser would, each answer beside the app's own.

const page = readFileSync("index.html", "utf8");
const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
/** What stands in the page until a build writes the languages' files there. */
const noFiles = /id="language-files">(.*?)<\/script>/.exec(page)![1];

interface Open {
  path?: string;
  dark?: boolean;
  languages?: string[];
  files?: Record<string, string>;
  noStorage?: boolean;
}

const open = ({ path = "/", dark = false, languages = ["en-US"], files, noStorage = false }: Open = {}) => {
  const texts: Record<string, string> = { "language-files": files ? JSON.stringify(files) : noFiles };
  const marks: Record<string, string> = {};
  const links: { rel?: string; href?: string; crossOrigin?: string }[] = [];
  const root = { lang: "", setAttribute: (name: string, value: string) => void (marks[name] = value) };
  const scope = {
    document: { documentElement: root, getElementById: (id: string) => ({ textContent: texts[id] }), createElement: () => ({}), head: { append: (link: object) => links.push(link) } },
    localStorage: noStorage ? { getItem: () => { throw new Error("refused"); } } : localStorage,
    navigator: { languages, language: languages[0] },
    matchMedia: () => ({ matches: dark }),
    location: { pathname: path },
  };
  new Function(...Object.keys(scope), script)(...Object.values(scope));
  const canonical = links.filter((link) => link.rel === "canonical").map((link) => link.href);
  return { marks, links: links.filter((link) => link.rel !== "canonical"), canonical, lang: root.lang };
};

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

/** What the app draws first at an address, by the app's own rules (router, SessionGate, demoMode). */
const appDraws = (path: string) => {
  if (/^\/(terms|privacy)(\/|$)/i.test(path)) return "text";
  if (/^\/(login|register)(\/|$)/i.test(path)) return "form";
  if (startsInDemo(path, isKnownDevice())) return "app";
  return hadSession() ? "welcome" : "form";
};

describe("the first screen", () => {
  const keys = ["auth:signed-in", KNOWN_DEVICE_KEY, "categories-seeded-version", SIGNED_OUT_KEY];
  const paths = ["/", "/login", "/Login", "/register", "/terms", "/privacy", "/goals", "/debts/person/x", "/loginx"];

  it("is the one the app draws, for every address and whatever the device remembers", () => {
    for (let mask = 0; mask < 2 ** keys.length; mask++) {
      localStorage.clear();
      keys.forEach((key, i) => mask & (1 << i) && localStorage.setItem(key, "1"));
      for (const path of paths) expect([mask, path, open({ path }).marks["data-start"]]).toEqual([mask, path, appDraws(path)]);
    }
  });

  it("is the demo's frame when the device's storage is blocked", () => {
    expect(open({ noStorage: true }).marks).toMatchObject({ "data-start": "app", "data-bs-theme": "light", "data-nav-style": "blue" });
  });

  it("has a part in the page for each answer, and one that says the app did not open", () => {
    for (const name of ["app", "form", "welcome", "text", "failed"]) expect(page).toContain(`class="start start-${name}"`);
  });

  it("wears the colour of the page's menu group, as the frame will", () => {
    for (const path of [...Object.keys(PAGE_GROUPS), "/debts/loan/x", "/bills/all", "/settings", "/statement", "/transactions/ledger"])
      expect([path, open({ path }).marks["data-shell-group"]]).toEqual([path, pageGroupFor(path)]);
  });

  it("is in this device's theme and colourway, the system's when none was picked", () => {
    for (const dark of [true, false]) {
      expect(open({ dark }).marks["data-bs-theme"]).toBe(dark ? "dark" : "light");
      for (const [stored, shown] of [["dark", "dark"], ["light", "light"], ["system", dark ? "dark" : "light"]]) {
        localStorage.setItem("theme-preference", JSON.stringify(stored));
        expect(open({ dark }).marks["data-bs-theme"]).toBe(shown);
      }
      localStorage.clear();
    }
    for (const stored of ["gold", "blue", "sepia"]) {
      localStorage.setItem("nav-style", JSON.stringify(stored));
      expect(open().marks["data-nav-style"]).toBe(toNavStyle(stored));
    }
    localStorage.setItem("nav-style", "not json");
    expect(open().marks["data-nav-style"]).toBe("blue");
  });

  it("stands still where the moving effects were turned off", () => {
    expect(open().marks["data-motion"]).toBeUndefined();
    localStorage.setItem(MOTION_KEY, "off");
    expect(open().marks["data-motion"]).toBe("off");
  });

  it("keeps the menu narrow where it was left narrow", () => {
    expect(open().marks["data-start-menu"]).toBeUndefined();
    localStorage.setItem("sidebar-collapsed", "true");
    expect(open().marks["data-start-menu"]).toBe("collapsed");
  });
});

describe("the address search engines are told", () => {
  it("is each page's own, the same with or without a slash at its end", () => {
    for (const [path, own] of [["/", "/"], ["/login", "/login"], ["/login/", "/login"], ["/debts/person/x", "/debts/person/x"]])
      expect(open({ path }).canonical).toEqual([`https://myfiwallet.netlify.app${own}`]);
  });

  it("is told once: none is written in the page for every address", () => {
    expect(page).not.toMatch(/<link[^>]*rel="canonical"/);
  });
});

describe("the reader's language", () => {
  const files = { en: "/assets/en-1.js", el: "/assets/el-1.js" };

  it("is the one i18next picks, and only its file is asked for", () => {
    const best = (codes: string[]) => i18n.services.languageUtils.getBestMatchFromCodes(codes);
    for (const stored of [null, "el", "en", "el-GR", "fr"])
      for (const languages of [["el-GR", "en"], ["en-US", "el"], ["fr-FR"], ["fr", "el"], ["EL"]]) {
        localStorage.clear();
        if (stored) localStorage.setItem("app-language", stored);
        const picked = best([...(stored ? [stored] : []), ...languages]).split("-")[0] as "en" | "el";
        const { lang, links } = open({ languages, files });
        expect([stored, languages, lang]).toEqual([stored, languages, picked]);
        expect(links).toEqual([{ rel: "modulepreload", crossOrigin: "", href: files[picked] }]);
      }
  });

  it("asks for nothing in development, where no file is built", () => {
    expect(open().links).toEqual([]);
  });
});
