// Where in the code an error of a reader's happened. Analytics says it as «BillsPage-DWuUkq2S.js:1:20431 < index-DpTpBJUY.js:1:88»:
//   npm run errors:where -- "BillsPage-DWuUkq2S.js:1:20431 < index-DpTpBJUY.js:1:88" [commit]
// The app is built again as Netlify built it, from the commit's own files, with a map kept on this computer. The code comes out the
// same, some of the names do not: the file is found by its name without the hash and compared with the one on the site.
// An error of an older version needs the commit that was live then.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";

const [place = "", commit = "HEAD"] = process.argv.slice(2);
const spots = [...place.matchAll(/([\w.-]+\.js):(\d+):(\d+)/g)].map(([, file, line, column]) => ({ file, line: Number(line), column: Number(column) }));
if (spots.length === 0 || !/^[\w./~^-]+$/.test(commit) || commit.startsWith("-")) {
  console.error('Usage: npm run errors:where -- "File-hash.js:1:123" [commit]');
  process.exit(1);
}

const SITE = "https://myfiwallet.netlify.app/assets/";
const HASH = /-[\w-]{8}(?=\.(js|css)\b)/g;
const bare = (text) => text.replace(HASH, "");
const live = (file) => fetch(SITE + file).then((answer) => (answer.ok ? answer.text() : undefined), () => undefined);

const project = resolve(import.meta.dirname, "..");
const copy = mkdtempSync(join(tmpdir(), "myfiwallet-error-"));
const modules = join(copy, "node_modules");
try {
  // `git archive` writes the files as Netlify gets them, whatever line endings this computer uses.
  const tar = execFileSync("git", ["-C", project, "-c", "core.autocrlf=false", "archive", commit], { maxBuffer: 1 << 28 });
  execFileSync("tar", ["-xf", "-"], { cwd: copy, input: tar });
  symlinkSync(join(project, "node_modules"), modules, "junction");
  const back = process.cwd();
  process.chdir(copy);
  await build({ root: copy, envDir: project, logLevel: "error", build: { sourcemap: "hidden" } });
  process.chdir(back);

  const assets = join(copy, "dist", "assets");
  const read = (name) => readFileSync(join(assets, name), "utf8");
  for (const { file, line, column } of spots) {
    const named = readdirSync(assets).filter((name) => name.endsWith(".js") && bare(name) === bare(file));
    const onSite = named.includes(file) ? undefined : await live(file);
    const same = named.includes(file) ? file : named.find((name) => onSite && bare(read(name)) === bare(onSite));
    const chunk = same ?? (onSite === undefined && named.length === 1 ? named[0] : undefined);
    if (!chunk) {
      console.log(`${file}: other code in this commit. Give the one that was live then.`);
      continue;
    }
    const at = new SourceMap(JSON.parse(read(`${chunk}.map`))).findEntry(line - 1, column - 1);
    const source = at.originalSource ? `${at.originalSource.replace(/^(\.\.\/)+/, "")}:${at.originalLine + 1}${at.name ? ` (${at.name})` : ""}` : "no source";
    console.log(`${file}:${line}:${column} → ${source}${same ? "" : " (not sure: the file is no longer on the site to compare)"}`);
  }
} finally {
  // The link goes first, so that what is deleted is the copy alone.
  if (existsSync(modules)) unlinkSync(modules);
  rmSync(copy, { recursive: true, force: true });
}
