import { firestoreToDate } from "../../shared/utils/dates";
import { nameKey } from "../../shared/utils/nameMatch";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";

// ─── «Κατάσταση δουλειάς» (owner's «Α», 2026-12-11) ──────────────────────────
//
// The business's side of the statement: the closings of a period — of one
// business, or of all of them — laid out as the personal statement is:
//
//   Τζίρος   turnover = Σ the closings' incomes
//   Έξοδα    expenses = Σ the closings' expenses (lines and one-off «άλλο έξοδο»)
//   Κέρδος   profit   = turnover − expenses   (negative: a loss)
//
// then the incomes by income line, the expenses by expense line (one-offs
// grouped by their name within their business, as «Πού πήγαν τα έξοδα» does),
// and the months. Every line is summed in whole cents and the totals are the
// sums of the lines, so a total is by construction the sum of the rows above
// it. The period runs from `from` to `to`, both inclusive.

type Closing = Pick<BusinessEntry, "businessId" | "date" | "incomes" | "expenses">;

export interface BusinessStatementLine {
  key: string;
  /** The line's name: an income or expense line of the business, or a one-off's own name. */
  label: string;
  /** Which business it is — set only when the statement covers more than one. */
  business?: string;
  amount: number;
  /** How many closings paid on it. */
  count: number;
  /** Its part of its side's total, 0..1. */
  share: number;
}

export interface BusinessStatementMonth {
  key: string;
  start: Date;
  turnover: number;
  expenses: number;
  profit: number;
  days: number;
}

export interface BusinessStatement {
  turnover: number;
  expenses: number;
  profit: number;
  /** How many closings — the days that were closed. */
  days: number;
  incomeLines: BusinessStatementLine[];
  expenseLines: BusinessStatementLine[];
  months: BusinessStatementMonth[];
}

export interface BusinessStatementNames {
  /** A line the business no longer has at all (its closings still name it). */
  unknownLine: string;
  /** A one-off expense written with no name. */
  unnamed: string;
  /** A business no longer there. */
  unknownBusiness: string;
}

const cents = (amount: unknown) => (typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount * 100) : 0);
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/**
 * The period's statement of the closings of `businessId`, or of every business
 * when it is absent («Όλες»). `businesses` names the lines and the businesses.
 */
export function buildBusinessStatement(entries: readonly Closing[], businesses: readonly Business[], from: Date, to: Date, businessId: string | undefined, names: BusinessStatementNames): BusinessStatement {
  const scoped = entries.filter((e) => {
    if (businessId && e.businessId !== businessId) return false;
    const at = firestoreToDate(e.date).getTime();
    return at >= from.getTime() && at <= to.getTime();
  });
  const many = !businessId && businesses.length > 1;
  const byId = new Map(businesses.map((b) => [b.id, b]));
  const lineName = (business: Business | undefined, lineId: string, kind: "incomeLines" | "expenseLines") => business?.[kind].find((l) => l.id === lineId)?.name ?? names.unknownLine;

  type Acc = { key: string; label: string; business?: string; cents: number; count: number };
  const incomes = new Map<string, Acc>();
  const expenses = new Map<string, Acc>();
  const months = new Map<string, { start: Date; turnover: number; expenses: number; days: number }>();
  const add = (rows: Map<string, Acc>, key: string, label: string, business: Business | undefined, amount: number) => {
    const row = rows.get(key) ?? { key, label, ...(many ? { business: business?.name ?? names.unknownBusiness } : {}), cents: 0, count: 0 };
    row.cents += amount;
    row.count += 1;
    rows.set(key, row);
  };

  for (const entry of scoped) {
    const business = byId.get(entry.businessId);
    const at = firestoreToDate(entry.date);
    const month = months.get(monthKey(at)) ?? { start: new Date(at.getFullYear(), at.getMonth(), 1), turnover: 0, expenses: 0, days: 0 };
    month.days += 1;
    // A line named twice in one closing is one closing on it: summed, counted once.
    const seen = new Set<string>();
    for (const line of Array.isArray(entry.incomes) ? entry.incomes : []) {
      const c = cents(line.amount);
      month.turnover += c;
      const key = `in:${entry.businessId}:${line.lineId}`;
      const row = incomes.get(key);
      if (row && seen.has(key)) row.cents += c;
      else add(incomes, key, lineName(business, line.lineId, "incomeLines"), business, c);
      seen.add(key);
    }
    for (const line of Array.isArray(entry.expenses) ? entry.expenses : []) {
      const c = cents(line.amount);
      month.expenses += c;
      const key = line.lineId ? `line:${entry.businessId}:${line.lineId}` : `once:${entry.businessId}:${nameKey(line.name ?? "")}`;
      const label = line.lineId ? lineName(business, line.lineId, "expenseLines") : line.name?.trim() || names.unnamed;
      const row = expenses.get(key);
      if (row && seen.has(key)) row.cents += c;
      else add(expenses, key, label, business, c);
      seen.add(key);
    }
    months.set(monthKey(at), month);
  }

  const lines = (rows: Map<string, Acc>): { lines: BusinessStatementLine[]; total: number } => {
    const total = [...rows.values()].reduce((sum, r) => sum + r.cents, 0);
    return {
      total,
      lines: [...rows.values()]
        .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label))
        .map(({ cents: c, ...row }) => ({ ...row, amount: c / 100, share: total > 0 ? c / total : 0 })),
    };
  };
  const inSide = lines(incomes);
  const outSide = lines(expenses);

  return {
    turnover: inSide.total / 100,
    expenses: outSide.total / 100,
    profit: (inSide.total - outSide.total) / 100,
    days: scoped.length,
    incomeLines: inSide.lines,
    expenseLines: outSide.lines,
    months: [...months.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, m]) => ({ key, start: m.start, turnover: m.turnover / 100, expenses: m.expenses / 100, profit: (m.turnover - m.expenses) / 100, days: m.days })),
  };
}

/** Years with closings, newest first — and this year, so a new business has one to pick. */
export function yearsWithClosings(entries: readonly Pick<BusinessEntry, "date">[], now: Date = new Date()): number[] {
  const years = new Set<number>([now.getFullYear()]);
  for (const e of entries) years.add(firestoreToDate(e.date).getFullYear());
  return [...years].sort((a, b) => b - a);
}
