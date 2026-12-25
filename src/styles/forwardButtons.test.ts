import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// R45 — «Next / Save are always there and pressable» (owner, 2026-11-30; the
// forms rule in .claude/rules/ui.md). Pressed with something missing they
// refuse AND say what: the field turns red with a line under it. A forward
// button may be grey only for a reason the reader can see — it is saving, the
// form is offline-locked, nothing changed («Δεν άλλαξε τίποτα»), the card
// would go below zero (its note says so), a list is still loading — or on a
// step that is a single pick, where what is missing is plain to see.
//
// This reads every primary / submit button in the app and checks what its
// `disabled` is made of. A new form that greys its button because a field is
// empty fails here: make the button refuse and the field say why instead. A
// genuine new exception goes in PICKS with its reason.

const SRC = join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

/** What may grey a forward button: each a reason the reader can see. */
const REASONS = [
  // a save on its way
  /^(saving|isSaving|savingCovered|working|running|busy|isBusy|applying|checking|pending|googleLoading)$/,
  /\.isSubmitting$/,
  // offline / locked (the button's title says why)
  /(^|\.)locked$/,
  // «No change, no Save» (`UnchangedHint` beside it)
  /^(unchanged|changed|nothingChanged|dirty|sameDay|sameAmount)$/,
  /Unchanged$/,
  /\.dirty$/,
  // rule 22: the card would go below zero, and `SpendNote` says so
  /^spend\.blocked$/,
  // loading, with a skeleton or a waiting line on screen
  /^(isLoading|moneyLoading|covered\.ready)$/,
  /^pdf\.phase$/,
  // an error already shown under its field
  /Error$/,
  // the password-reset cooldown, counted down on the button
  /^wait$/,
  // a goal that is full, said in the step above the button
  /^full$/,
  // the step / mode / view the expression names, and the button's own `disabled` prop
  /^(step|mode|view|disabled)$/,
];

/**
 * Buttons whose grey is a pick, a cap, or a step that can only be reached
 * with everything answered — each with why. `file` and a piece of the
 * expression name it.
 */
const PICKS: { file: string; expr: string; why: string }[] = [
  { file: "features/transactions/components/AddTransactionModal.tsx", expr: "formik.values.categoryId", why: "the category step is a single pick" },
  { file: "features/transactions/components/EditTransactionModal.tsx", expr: "formik.values.categoryId", why: "the category step is a single pick" },
  { file: "features/accounts/GapRecordSheet.tsx", expr: "records.length", why: "pick at least one record from the list" },
  { file: "features/bills/SettleOverdueModal.tsx", expr: "chosen.length", why: "pick the bills to settle" },
  { file: "features/analytics/components/CategoryTrendCard.tsx", expr: "chosen.length", why: "pick the categories to show" },
  { file: "features/names/CategoryMergeModal.tsx", expr: "choices.length", why: "nothing to merge into — the step says so" },
  { file: "features/names/CategoryMergeModal.tsx", expr: "plan", why: "review: reached only once a category to keep is picked" },
  { file: "features/names/PayeeNameModal.tsx", expr: "blocked", why: "review: reached only once the name step passed" },
  { file: "features/business/BusinessWizard.tsx", expr: "LINES_MAX", why: "the cap on lines, said in the step" },
  { file: "features/business/ClosingWizard.tsx", expr: "CLOSING_LINES_MAX", why: "the cap on one-off lines" },
  { file: "features/transactions/components/TransactionsViewModal.tsx", expr: "noEdit", why: "a locked record: Edit, with its reason as the title" },
  { file: "features/transactions/components/TransferSheet.tsx", expr: "editBlocked", why: "a locked transfer: Edit, with its reason as the title" },
  { file: "features/accounts/AccountsPage.tsx", expr: "touched && !ready", why: "grey only after a press that already marked what is missing" },
];

/** `disabled={…}` of every primary or submit `<Button>`, and every forward `<ActionButton>` (R21.2), braces balanced. */
function forwardButtons(text: string): { line: number; expr: string }[] {
  const out: { line: number; expr: string }[] = [];
  for (const found of text.matchAll(/<(?:Action)?Button\b/g)) {
    const i = found.index!;
    let depth = 0;
    let end = i;
    for (; end < text.length; end++) {
      const c = text[end];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const tag = text.slice(i, end);
    if (!/color="primary"|type="submit"|intent="(?:save|next|confirm|add|accent)"/.test(tag)) continue;
    const at = tag.indexOf("disabled={");
    if (at === -1) continue;
    let d = 0;
    let j = at + "disabled=".length;
    const start = j;
    for (; j < tag.length; j++) {
      if (tag[j] === "{") d++;
      else if (tag[j] === "}" && --d === 0) break;
    }
    out.push({ line: text.slice(0, i).split("\n").length, expr: tag.slice(start + 1, j).replace(/\s+/g, " ").trim() });
  }
  return out;
}

/** The names an expression reads, minus what a press has already marked (`touched && …`, `tried && …`). */
function namesIn(expr: string): string[] {
  const bare = expr
    .replace(/\((touched|tried)\s*&&[^)]*\)/g, "")
    .replace(/"[^"]*"/g, "")
    .replace(/\b\d+\b/g, "");
  return bare.match(/[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*/g) ?? [];
}

const sources = files(SRC).map((path) => ({ path: relative(SRC, path).replace(/\\/g, "/"), text: readFileSync(path, "utf8") }));

describe("R45 — no Next / Save greyed for a missing answer", () => {
  it("every forward button greys only for a reason on screen, or is a named pick", () => {
    const offenders: string[] = [];
    for (const { path, text } of sources) {
      for (const { line, expr } of forwardButtons(text)) {
        const pick = PICKS.find((p) => p.file === path && expr.includes(p.expr));
        if (pick) continue;
        const unexplained = namesIn(expr).filter((name) => !REASONS.some((re) => re.test(name)));
        if (unexplained.length > 0) offenders.push(`${path}:${line} disabled={${expr}} — ${unexplained.join(", ")}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("every named pick still exists — a stale entry would hide a new one", () => {
    const stale = PICKS.filter((p) => {
      const source = sources.find((s) => s.path === p.file);
      return !source || !forwardButtons(source.text).some((b) => b.expr.includes(p.expr));
    });
    expect(stale).toEqual([]);
  });

  it("the check sees a button greyed for an empty field", () => {
    const sample = `<Button color="primary" onClick={save} disabled={!valid || saving}>Save</Button>`;
    const [button] = forwardButtons(sample);
    expect(namesIn(button.expr).filter((n) => !REASONS.some((re) => re.test(n)))).toEqual(["valid"]);
  });
});
