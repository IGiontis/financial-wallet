import { createHash } from "node:crypto";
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
  // A browser reads the page with plain line ends, whatever the file has.
  const page = readFileSync("index.html", "utf8").replace(/\r\n/g, "\n");
  const watched = /Content-Security-Policy-Report-Only = "([^"]*)"/.exec(answers)?.[1] ?? "";
  const allowed = Object.fromEntries(watched.split("; ").map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1)]));
  const hash = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
  it.each([
    ['for = "/*"'],
    ['X-Frame-Options = "DENY"'],
    [`Content-Security-Policy = "frame-ancestors 'none'"`],
    ['X-Content-Type-Options = "nosniff"'],
    ['Referrer-Policy = "strict-origin-when-cross-origin"'],
  ])("%s", (line) => {
    expect(answers).toContain(line);
  });

  it("the watched policy names index.html's own scripts, each by what it says now, and no script without a name", () => {
    const own = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g), ...page.matchAll(/ on\w+="([^"]*)"/g)].map(([, text]) => hash(text));
    expect(own).toHaveLength(3);
    expect(allowed["script-src"].filter((source) => source.startsWith("'sha256-"))).toEqual(own);
    expect(allowed["script-src"]).not.toContain("'unsafe-inline'");
    expect(watched).not.toContain("unsafe-eval");
  });

  it("the watched policy knows every place the app's own code asks or takes a picture from", () => {
    const code = files.map((f) => readFileSync(f, "utf8")).join("\n");
    const found = (pattern: RegExp) => [...new Set([...code.matchAll(pattern)].map(([, origin]) => origin))];
    const known = (rule: string, origin: string) => allowed[rule].some((source) => source.startsWith(origin));
    const asked = found(/fetch\([`"'](https:\/\/[^/`"']+)/g);
    const shown = found(/<img[^>]*src="(https:\/\/[^/"]+)/g);
    expect([asked.length, shown.length]).toEqual([1, 1]);
    expect(asked.filter((origin) => !known("connect-src", origin))).toEqual([]);
    expect(shown.filter((origin) => !known("img-src", origin))).toEqual([]);
  });
});
