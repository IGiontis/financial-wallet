import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// By day the shell takes the dark mode's roles whole on itself (`.app-shell`, the light colourway blocks), its colour
// included, so a group rule on <html> alone is undone there: each group must set its colour on `.app-shell` as well.
const TOKENS = readFileSync(join(__dirname, "tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("the shell's group colours", () => {
  const rules = [...TOKENS.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => ({ selectors: sel.split(",").map((x) => x.trim()), body }));
  for (const group of ["standing", "daily", "plan", "holdings"]) {
    for (const [mode, time] of [["light", "day"], ["dark", "night"]] as const) {
      it(`«${group}», ${mode}: its ${time} colour on <html> and on the shell itself`, () => {
        const attr = `[data-bs-theme="${mode}"][data-shell-group="${group}"]`;
        const rule = rules.find((r) => r.selectors.some((x) => x.includes(attr)));
        expect(rule, `no rule for ${group} / ${mode}`).toBeDefined();
        expect(rule!.selectors.some((x) => x.endsWith(attr))).toBe(true);
        expect(rule!.selectors.some((x) => x.includes(attr) && x.endsWith(".app-shell"))).toBe(true);
        expect(rule!.body).toContain(`--shell-mid: var(--shell-${group}-${time})`);
      });
    }
  }

  for (const group of ["plan", "holdings"]) {
    it(`«${group}»: the hero card takes its colour too, day and night`, () => {
      const rule = rules.find((r) => r.selectors.includes(`:root[data-nav-style][data-bs-theme][data-shell-group="${group}"]`));
      expect(rule?.body).toContain(`--hero-dark: var(--hero-${group}-dark)`);
      expect(rule?.body).toContain(`--hero-light: var(--hero-${group}-light)`);
    });
  }
});
