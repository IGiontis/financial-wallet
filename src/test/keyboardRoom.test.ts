import { expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// A phone's keyboard lies over what is fixed to the screen: whatever holds a box to type in ends above it, by `--keyboard`.

const css = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? css(join(dir, name)) : name.endsWith(".css") ? [join(dir, name)] : []));

const HOLDS_A_BOX = [
  ["src/features/layout/css/MainLayout.css", ".main-layout"],
  ["src/styles/theme.css", ".modal"],
  ["src/shared/css/SelectField.module.css", ".sheet"],
  ["src/features/transactions/components/css/PayeeInput.module.css", ".sheet"],
];

it.each(HOLDS_A_BOX)("%s: %s ends above the keyboard", (file, selector) => {
  const text = readFileSync(file, "utf8");
  const rules = text.split(`${selector} {`).slice(1);
  expect(rules.some((rule) => rule.slice(0, rule.indexOf("}")).includes("var(--keyboard)"))).toBe(true);
});

it("a window's height is taken from what shows, never from the whole screen", () => {
  const whole = css("src").flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/([^{}]*modal[^{}]*)\{([^}]*100dvh[^}]*)\}/g)].map(([, name]) => `${file}: ${name.trim()}`),
  );
  expect(whole).toEqual([]);
});
