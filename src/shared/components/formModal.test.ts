import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { moneyToneHead } from "./formModal";

// A money dialog says which way its money goes by its header's colour (rule 15a).

const css = readFileSync(join(__dirname, "../../styles/theme.css"), "utf8");

describe("a money dialog's header", () => {
  it.each(["expense", "income", "goal", "invest"] as const)("%s: a colour of its own, from its own tokens", (tone) => {
    const name = moneyToneHead(tone)!.split(" ").at(-1);
    const rule = css.match(new RegExp(`\\.modal-header\\.${name}\\s*\\{([^}]*)\\}`))?.[1];
    expect(rule).toMatch(new RegExp(`background:[^;]*var\\(--${tone}\\)`));
  });

  it("money with no direction, a loan's own, keeps the plain header", () => {
    expect(moneyToneHead(undefined)).toBeUndefined();
  });
});
