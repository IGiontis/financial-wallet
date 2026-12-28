# CLAUDE.md — working on MyFiWallet

Read this first. It holds the hard rules and points to the map. Read the map instead of
exploring the tree; open code to confirm a detail, not to discover what exists.

## The situation

- A personal-finance PWA in daily use by real people: https://myfiwallet.netlify.app.
  React 19 + TypeScript + Vite, Bootstrap 5.3 / Reactstrap, TanStack Query, Firebase
  (Auth + Firestore), i18n in Greek and English, a public demo for unknown devices.
- The owner (Ilias) talks in Greek/Greeklish → answer in Greek. He judges outcomes, not
  code: explain results and trade-offs in plain words.
- **Everything stays on free plans.** Firebase Spark: 50K reads and 20K writes per day for
  the whole project, no Cloud Functions. Every feature must cost few reads and writes.

## Hard rules

- **Do not commit or push** — the owner does that. Leave changes in the working tree.
- **One ROADMAP task at a time, then stop** (owner, 2026-11-30): when a task is done and verified,
  tell him in plain words what changed and ask whether he commits before the next one starts.
- **Never change production data** without his explicit OK for that change (the Firebase tools that write or deploy are locked in
  `.claude/settings.json`). Reading it to check something is fine.
- **Money logic is tested hard**: every figure reconciled a second, independent way. Ask
  before changing how money is stored or counted.
- **Anything visible: show 2–3 rendered options first** and let him pick (skill `mockups`).
- **Every page looks like the others** — the MUST rules in `.claude/rules/ui.md`.
- **A new Firestore collection is dead until he pastes its rules** in the console — hand him
  the block (skill `new-collection`).
- **Every change brings its tests with it** (owner, 2026-12-24): what is new gets a test, what changed gets its tests
  updated, what is gone loses them — `tester` (screens, forms, lists) or `money-tester` (figures) checks it before «done».
- Verify before claiming, and say plainly what failed or was skipped (skill `verify`):
  `npx tsc -b` (plain `tsc --noEmit` checks nothing here) · `npx eslint <changed paths>` ·
  `npx vitest run --dir src` · the demo for anything visible (`preview_start` "dev-emu").

## Conventions

- Types live in `src/shared/types/IndexTypes.ts`. TypeScript is `strict`; no new `any`
  (eslint warns on the 8 old ones) — a needed one says why in a comment.
- Names: components `PascalCase.tsx`, hooks `useX.ts`, helpers `xUtils.ts`; a CSS module goes
  in its feature's `css/` folder, shared ones in `src/shared/css/`.
- **Write it once** (owner, 2026-12-25): before writing a helper, hook, component, style, text or rule, search for the one that
  does it and use it. What a second place needs moves to its common home — `src/shared/`, or the feature's own utils when only
  that feature needs it — and both take it from there. Two figures that only look alike stay apart. Docs too: a fact
  lives in one file, the others point at it. `src/test/writtenOnce.test.ts` refuses a copied function.
- Never touched: `.env` (secrets), the Firebase security rules (they live in the console, not
  the repo), and git — commit and push are the owner's.

## The map — read before working

| Need | Read |
|---|---|
| Where a page, route or feature lives | `docs/PROJECT_MAP.md` |
| Which piece to reuse (tabs, wizard, choices, rows, dialogs, tokens) | `docs/COMPONENTS.md` |
| How the app works (boot, routing, PWA, auth, demo, offline, theming) | `docs/ARCHITECTURE.md` |
| Collections, fields, indexes, the live security rules | `docs/DATABASE.md` |
| Reads, saves, deletes, linked money (transfers, goals, debts, business) | `docs/DATA_FLOW.md` |
| What the owner decided and why — don't "fix" these | `docs/DECISIONS.md` |
| What is still to do, in order; open questions; demo backlog | `docs/ROADMAP.md` |
| What the app is, setup | `README.md` |

No `@file` imports in this file: they load into EVERY session. The table above is read on
demand, which is the point.

Rules that load by area: `.claude/rules/ui.md` (pages, CSS, strings),
`.claude/rules/firestore.md` (data, sync, demo), `.claude/rules/money-tests.md` (tests).

Skills: `new-feature` (the checklist for anything new), `new-collection`, `mockups`, `verify`, `bug` (a reported
bug: reproduce in the demo → cause → same bug elsewhere → failing test → fix → verify).

Agents (Opus 5.6, high effort): `page-builder` (UI from the existing pieces), `money-tester`
(figures reconciled a second way), `tester` (every other test, kept in step with each change), `data-security` (Firestore, rules, cost, privacy),
`reviewer` (read-only check of a finished change, side-by-side screenshots). Add a new agent
only when the same brief has been written three times.

## Keeping the map true — part of every change

- A change is not done until the docs it touched are updated **in the same change**: new route/folder → `PROJECT_MAP`; new or changed shared
  piece → `COMPONENTS`; new field, collection, index, rule or linked write → `DATABASE` / `DATA_FLOW`; anything the owner decides →
  `DECISIONS`, dated, with the why; a new request → `ROADMAP` in its place; a finished item → deleted from `ROADMAP` + one dated line at the
  top of `docs/archive/DONE-<year>.md`.
- `src/test/docsMap.test.ts` fails when a shared file, a collection or a route is missing from
  the map. Fix the map, never the test.
- **Docs hold the CURRENT truth, not the history.** A new decision on a topic REPLACES the old one in the same place (never a second entry beside it); the replaced text moves to `docs/archive/DECISIONS_HISTORY-<year>.md`. Every decision carries a topic key, e.g. `[button:actions]`, and exactly one ACTIVE entry per key (`src/test/decisionKeys.test.ts` enforces it). Same for `.claude/rules/ui.md`: one rule per topic, edited in place.
- **`docs/archive/` is never read whole** — search it (Grep) only when the owner asks about the
  past. One file per year; `src/test/docsSize.test.ts` caps the files so none grows into a token sink.
- **Never reconstruct why an old decision was taken**: a reason the owner did not give is an invented one. Record only the owner's words,
  dated; when the why is unknown, write «why: not recorded» and ask.
- If the map and the code disagree, the code is the truth — fix the map, and tell the owner
  if it looks like a bug.

## Impact first — tell the owner what else a change touches (owner, 2026-11-19)

- Before building a change, list what else it affects: other pages with the same data, stored fields, totals, the planner/overview/statistics,
  the demo, an earlier decision. If anything outside the request is affected, say so in plain words — «αυτό επηρεάζει εκείνο» — with 2–3 ways
  to handle it and your recommendation, and wait for the owner's choice. Agents report such impacts instead of deciding.

## A straight opinion before a weighty idea (owner, 2026-12-28)

- For a new feature or a change to money, stored data or many pages — the owner's idea or your own; never a colour, a wording or a fix.
- **Look first** (does the app do it already, does `DECISIONS.md` say otherwise, what does it cost), then three lines, once, before building:
  «συμφωνώ», «συμφωνώ με αλλαγή» or «διαφωνώ» · the main reason · what you would do instead. Nothing to point at → say it is only an opinion.
  Never an invented objection, never agreement out of politeness. **Your own proposal says its weak point too.**
- Money, stored data or hard to undo: ask an independent agent as well, without saying whose idea it is or what you think.
- The owner decides, and it is not opened again unless something new turns up.

## Clean up as you go — part of every change (owner, 2026-11-17)

- When a change replaces or reshapes something, remove what it leaves behind IN THE SAME CHANGE: unused components, hooks, utils, CSS,
  locale keys (el AND en), tests of removed code, dead routes, stale docs lines. Grep for every use before deleting; never delete what something
  else still uses. `src/test/unused.test.ts` fails on a function,
  file, class, CSS variable or word nothing uses: remove it, never add it to the list of what is kept to get past.
- Only the code your change touched or orphaned — no unrelated sweeping refactors.
- **Comments: current, short, only where needed** (owner, 2026-12-15): a comment says what the code
  does now and why, when the code alone does not show it — one or two lines. No history («used to…»,
  «before R59…»), no restating the code, no owner quotes (those live in DECISIONS.md). In every file
  you touch, fix or delete the comments that are stale, long or no longer true.
- List what you removed in the report.

## Working with agents

- Several agents may share the working tree: give each disjoint files, and have them add
  locale keys without reordering the JSON files.
- Brief an agent by pointing it at the map and the rules, not by retyping them.
- **Real users first, the demo LATER, in one batch** (owner, 2026-11-14, to save tokens):
  build and verify for signed-in users only; do NOT update the demo per change. Keep the demo
  working (fixtures.test passes, no crash — the minimal fix if a change breaks it) and add a
  line to the «Demo» section of docs/ROADMAP.md; all demo data, fixtures and the tour are
  updated together in ONE demo pass that is ALWAYS the LAST task — after every other task on the list is done.
- Re-check any agent's work before building on it or reporting it.
