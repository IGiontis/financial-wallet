import { oneOffDate, type BudgetLine, type OneOff } from "./plannerUtils";
import type { OccurrenceOverride, ResolvedOccurrence } from "./plannerActuals";
import { parseISODay, toISODay } from "../../shared/utils/dates";
import { withoutUndefined } from "../../lib/listCache";
import { LINES_KEY } from "./limits";
import type { EntryDraft } from "./components/EntryEditor";

// The planner's own figures on the user document. Every screen that reads them goes through here, so a line the Planner
// drops as malformed does not still count on the Overview. No value is trusted on its type: an older version's can
// still be there, and one bad date takes the page down.

export const PLANNER_KEYS = {
  horizon: "planner-horizon",
  opening: "planner-opening",
  openingSource: "planner-opening-source",
  lines: LINES_KEY,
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
 * One more thing said about one time: a moved day keeps a changed amount, and the other way round. The day and amount
 * of one that came are what arrived, not what is expected, so they are not carried over.
 */
export function sayAlso(said: OccurrenceOverride | undefined, patch: OccurrenceOverride): OccurrenceOverride {
  if (!said || said.state === "received") return patch;
  return withoutUndefined({ state: said.state === "waiting" ? said.state : undefined, date: said.date, amount: said.amount, ...patch });
}

/**
 * The overrides with one set or cleared, dropping those about occurrences long gone so the map stays small. Keys end in
 * the expected day (`…:YYYY-MM-DD`); one moved to a later day matters until that has gone too.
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
 * The two answers to "has it come already?" as stored overrides, so it is not asked again: "it came" is today for the
 * expected amount, "not yet" counts it on its day.
 */
export function answerUnconfirmed(occurrence: Pick<ResolvedOccurrence, "amount" | "plannedAmount">, arrived: boolean, today: Date = new Date()): OccurrenceOverride {
  return arrived ? { state: "received", date: toISODay(today), amount: Math.abs(occurrence.plannedAmount || occurrence.amount) } : { state: "waiting" };
}

/** A new line's or one-off's id: short, unique enough on one person's document. */
export const newLineId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A monthly line as stored: the one way a line is written, from the Planner or from Budgets. Undefined rather than ""
 * for an unset end, so a line with no season stores nothing. `fallbackName` stands in for a missing name. A new line keeps
 * the day it is written; one of `lines` corrected keeps its own.
 */
export function lineFromDraft(draft: EntryDraft, fallbackName: string, lines: BudgetLine[], today: Date): BudgetLine {
  const since = draft.id ? lines.find((line) => line.id === draft.id)?.since : toISODay(today);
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
    ...(since ? { since } : {}),
  };
}
