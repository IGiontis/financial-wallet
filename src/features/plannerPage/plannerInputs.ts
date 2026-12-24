import { oneOffDate, type BudgetLine, type OneOff } from "./plannerUtils";
import type { OccurrenceOverride, ResolvedOccurrence } from "./plannerActuals";
import { parseISODay, toISODay } from "../../shared/utils/dates";
import { withoutUndefined } from "../../lib/listCache";
import type { EntryDraft } from "./components/EntryEditor";

// ─── What the planner keeps, and how it is read back ─────────────────────────
//
// The planner's own figures live on the user document (see
// `useWorkspaceSetting`), and two screens now read them: the Planner, and the
// Overview, which answers "will I make it to pay day?" from the same plan. Both
// go through here, so the two cannot end up reading different keys or trusting
// different things — a line the Planner drops as malformed must not still count
// on the Overview.
//
// None of this is trusted on its type alone. A value written by an older
// version of the page can still be sitting there: one stale horizon name, or a
// one-off with a bad date, was once enough to take the whole page down.

export const PLANNER_KEYS = {
  horizon: "planner-horizon",
  opening: "planner-opening",
  openingSource: "planner-opening-source",
  lines: "planner-lines",
  oneOffs: "planner-oneoffs",
  skip: "planner-skip",
  occurrences: "planner-occurrences",
} as const;

export function cleanLines(stored: unknown): BudgetLine[] {
  return Array.isArray(stored) ? stored.filter((l): l is BudgetLine => !!l && typeof l.id === "string" && Number.isFinite(l.amount)) : [];
}

/** A bad date here reached `addMonths` as NaN once and took the whole page down with it. */
export function cleanOneOffs(stored: unknown): OneOff[] {
  return Array.isArray(stored)
    ? stored.filter((o): o is OneOff => !!o && typeof o.id === "string" && typeof o.date === "string" && Number.isFinite(o.amount) && o.amount > 0 && !!oneOffDate(o.date))
    : [];
}

export function cleanSkipped(stored: unknown): string[] {
  return Array.isArray(stored) ? stored.filter((s): s is string => typeof s === "string") : [];
}

export function cleanOverrides(stored: unknown): Record<string, OccurrenceOverride> {
  return stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, OccurrenceOverride>) : {};
}

/**
 * What was said about one time, with one more thing said: a moved day keeps a
 * changed amount and the other way round. The day and amount of one that came
 * are what arrived, not what is expected, so they are not carried over.
 */
export function sayAlso(said: OccurrenceOverride | undefined, patch: OccurrenceOverride): OccurrenceOverride {
  if (!said || said.state === "received") return patch;
  return withoutUndefined({ state: said.state === "waiting" ? said.state : undefined, date: said.date, amount: said.amount, ...patch });
}

/**
 * The overrides with one set or cleared — and words about occurrences long gone
 * dropped on the way, so the map never grows past the handful that can still
 * matter. Keys end in the occurrence's expected day (`…:YYYY-MM-DD`); one moved
 * to a later day still matters until that has gone too.
 */
export function withOverride(previous: unknown, key: string, value: OccurrenceOverride | undefined, now: Date): Record<string, OccurrenceOverride> {
  const next: Record<string, OccurrenceOverride> = {};
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 120);
  for (const [k, v] of Object.entries(cleanOverrides(previous))) {
    const day = new Date(`${k.slice(-10)}T00:00:00`);
    const moved = parseISODay(v?.date ?? "");
    if (Number.isNaN(day.getTime()) || day >= cutoff || (moved && moved >= cutoff)) next[k] = v;
  }
  if (value) next[key] = value;
  else delete next[key];
  return next;
}

/**
 * The two answers to "it was not found — has it come already?", as the
 * overrides they are stored as.
 *
 * "It came" is recorded exactly as the occurrence sheet records it: today, for
 * the amount expected. "Not yet" is the sheet's "keep waiting", which tells the
 * plan to stop second-guessing and count it on its day again. Both are
 * overrides, so the question is not asked a second time — and the Planner and
 * the Overview, which both ask it, cannot record the answer differently.
 */
export function answerUnconfirmed(occurrence: Pick<ResolvedOccurrence, "amount" | "plannedAmount">, arrived: boolean, today: Date = new Date()): OccurrenceOverride {
  return arrived ? { state: "received", date: toISODay(today), amount: Math.abs(occurrence.plannedAmount || occurrence.amount) } : { state: "waiting" };
}

/** A new line's or one-off's id: short, unique enough on one person's document. */
export const newLineId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A monthly line as stored, from its editor's draft — the ONE way a line is
 * written, whether from the Planner or from «Προϋπολογισμοί» (R30), so the two
 * cannot store the same limit differently.
 *
 * Undefined rather than "" for an unset end, so a line with no season stores
 * nothing at all and reads back as "runs the whole time". A repeat needs a
 * month to repeat from, and an end with nothing repeating is a figure that
 * applies to nothing. No name: `fallbackName`, shown in the editor's review.
 */
export function lineFromDraft(draft: EntryDraft, fallbackName: string): BudgetLine {
  return {
    id: draft.id ?? newLineId(),
    label: draft.label || fallbackName,
    amount: parseFloat(draft.amount),
    kind: "expense",
    ...(draft.from ? { from: draft.from } : {}),
    ...(draft.to ? { to: draft.to } : {}),
    ...(draft.from && draft.yearly ? { yearly: true } : {}),
    ...(draft.from && draft.yearly && draft.until ? { until: draft.until } : {}),
    ...(draft.from && draft.yearly && draft.months?.length ? { months: draft.months } : {}),
    ...(draft.categoryIds?.length ? { categoryIds: draft.categoryIds } : {}),
  };
}
