import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

// An address goes to analytics, to the browser's history and to whoever a link is sent to: it carries which page, tab, months
// and opaque ids, never a name, an email or an amount. So every parameter the app writes and every value it puts into a path is
// on one of the two lists below.

const PARAMS = ["tab", "business", "from", "to", "quick", "tour"];

const IN_PATHS = [
  "tab",
  "page",
  "TOUR_PARAM",
  "personKey(person)",
  "encodeURIComponent(id)",
  "encodeURIComponent(debtId)",
  // Parameters already in the address, or the statement's months.
  "search",
  "periodSearch",
  'query ? `?${query}` : ""',
];

const files = (readdirSync("src", { recursive: true }) as string[])
  .map((f) => `src/${f.replaceAll("\\", "/")}`)
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|^src\/(test|demo|features\/kit)\//.test(f));

/** The `${…}` parts of a template, nested ones whole. */
function parts(template: string): string[] {
  const found: string[] = [];
  for (let i = template.indexOf("${"); i >= 0; i = template.indexOf("${", i)) {
    let depth = 1;
    let end = i + 2;
    for (; depth > 0 && end < template.length; end++) depth += template[end] === "{" ? 1 : template[end] === "}" ? -1 : 0;
    found.push(template.slice(i + 2, end - 1));
    i = end;
  }
  return found;
}

/** What a file puts into an address that is on neither list. */
export function unlisted(text: string): string[] {
  const found: string[] = [];
  const param = (name: string) => PARAMS.includes(name) || found.push(`?${name}=`);
  // Written into the text of an address: `?tab=open`, `&tab=${…}`.
  for (const [, name] of text.matchAll(/[?&](\w+)=(?=[\w$"'`&])/g)) param(name);
  if (/URLSearchParams|useSearchParams|createSearchParams/.test(text)) {
    for (const [, name] of text.matchAll(/\.(?:set|append)\(\s*["'`](\w+)["'`]/g)) param(name);
    for (const [, keys] of text.matchAll(/SearchParams\(\{([^}]*)\}/g)) for (const key of keys.split(",")) if (key.trim()) param(key.split(":")[0].trim());
  }
  // A path of the app begins with «/» and a page's name, or with the parameters of the first page.
  for (const { index } of text.matchAll(/`\/(?=[a-z?])/g)) {
    let end = index + 1;
    for (let depth = 0; end < text.length && !(text[end] === "`" && depth === 0); end++) depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    for (const part of parts(text.slice(index + 1, end))) if (!IN_PATHS.includes(part.trim())) found.push(`\${${part}}`);
  }
  return found;
}

describe("addresses carry no names, emails or amounts", () => {
  it("every parameter and every value in a path is a listed one", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(files.flatMap((f) => unlisted(readFileSync(f, "utf8")).map((what) => `${f} ${what}`))).toEqual([]);
  });

  it("nothing on the lists is left over", () => {
    const all = files.map((f) => readFileSync(f, "utf8")).join("\n");
    // `from` and `to` are the keys `periodParams` gives.
    expect(PARAMS.filter((name) => !["from", "to"].includes(name) && !new RegExp(`[?&]${name}=|["']${name}["']`).test(all))).toEqual([]);
    expect(IN_PATHS.filter((part) => !all.includes(`\${${part}}`))).toEqual([]);
  });

  it("catches what it is meant to", () => {
    expect(unlisted("navigate(`/debts?person=${name}`)")).toEqual(["?person=", "${name}"]);
    expect(unlisted("<Link to={`/debts/person/${debt.person}`} />")).toEqual(["${debt.person}"]);
    expect(unlisted('<Link to="/transactions?amount=20" />')).toEqual(["?amount="]);
    expect(unlisted('const p = new URLSearchParams(prev); p.set("payee", value);')).toEqual(["?payee="]);
    expect(unlisted("new URLSearchParams({ tab, email })")).toEqual(["?email="]);
    expect(unlisted("<Link to={`/debts/person/${personKey(person)}?tab=open`} />")).toEqual([]);
  });
});

describe("the site's answers (netlify.toml)", () => {
  // Read by Netlify only: a line lost here shows nowhere else.
  const answers = readFileSync("netlify.toml", "utf8").split("[[headers]]")[1] ?? "";
  it.each([
    ['for = "/*"'],
    ['X-Frame-Options = "DENY"'],
    [`Content-Security-Policy = "frame-ancestors 'none'"`],
    ['X-Content-Type-Options = "nosniff"'],
    ['Referrer-Policy = "strict-origin-when-cross-origin"'],
  ])("%s", (line) => {
    expect(answers).toContain(line);
  });
});
