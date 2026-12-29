import type { TransactionType } from "../../shared/types/IndexTypes";
import type { CategoryUsage } from "../categories/categoryUsage";

// Every record filed under the category that goes (the kinds `categoryUsage` counts) moves to the one that stays, then the
// one that goes is deleted. A «both» is two documents, one per side: each is matched to the same side, so an expense is
// never refiled as income, and if the one that stays lacks a side, no merge is offered. A ready category this user hides
// (`hiding`) moves its records the same way, and is not deleted: its document is every user's.

export interface MergeMember {
  id: string;
  type: TransactionType;
  isDefault?: boolean;
}

/**
 * dropped id → kept id, side by side. Null when it cannot be done: the one that goes is built-in (unless only hidden), the two are one, or the
 * one that stays lacks a side the other has.
 */
export function mergeTargets(drop: readonly MergeMember[], keep: readonly MergeMember[], hiding = false): Record<string, string> | null {
  if (drop.length === 0 || keep.length === 0 || (!hiding && drop.some((d) => d.isDefault))) return null;
  if (drop.some((d) => keep.some((k) => k.id === d.id))) return null;
  const pairs: Record<string, string> = {};
  for (const member of drop) {
    const target = keep.find((k) => k.type === member.type);
    if (!target) return null;
    pairs[member.id] = target.id;
  }
  return pairs;
}

/** One listed category's identity: its documents' ids. */
export const groupKey = (group: { members: readonly { id: string }[] }) => group.members.map((m) => m.id).join("-");

export interface MergeSources<Tx extends { id: string; categoryId?: string | null } = { id: string; categoryId?: string | null }, Bill extends { id: string; categoryId?: string | null } = { id: string; categoryId?: string | null }> {
  transactions: readonly Tx[];
  bills: readonly Bill[];
  /** The incomes list as stored on the user document. */
  incomes: readonly unknown[];
  /** The Planner's lines as stored on the user document. */
  plannerLines: readonly unknown[];
  goals: readonly { id: string; categoryId?: string | null }[];
}

export interface RecordMove {
  id: string;
  /** The category it moves to. */
  to: string;
}

export interface CategoryMergePlan {
  pairs: Record<string, string>;
  /** Documents to write, each known to exist (they come from the lists held), with the category each moves to. */
  transactions: RecordMove[];
  bills: RecordMove[];
  goals: RecordMove[];
  /** How many of each kind move — what the confirmation states. */
  moves: CategoryUsage;
  /** The documents deleted once everything has moved; none when the category is only hidden. */
  deleteIds: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const listOf = (stored: unknown): unknown[] => (Array.isArray(stored) ? stored : []);

/** The stored incomes with every one of a dropped category in the kept one. The entries that stay are the same objects. */
export const incomesMoved = (stored: unknown, pairs: Record<string, string>): unknown[] =>
  listOf(stored).map((income) => (isRecord(income) && typeof income.categoryId === "string" && income.categoryId in pairs ? { ...income, categoryId: pairs[income.categoryId] } : income));

/** The same for the Planner's lines, each of which names several. */
export const linesMoved = (stored: unknown, pairs: Record<string, string>): unknown[] =>
  listOf(stored).map((line) => {
    if (!isRecord(line) || !Array.isArray(line.categoryIds) || !line.categoryIds.some((id) => id in pairs)) return line;
    // A line that already names the one kept names it once.
    return { ...line, categoryIds: [...new Set(line.categoryIds.map((id) => pairs[id] ?? id))] };
  });

const changedRows = (before: readonly unknown[], after: readonly unknown[]) => after.filter((row, i) => row !== before[i]).length;

/** Everything a merge writes, worked out from what the app already holds. */
export function planCategoryMerge<Tx extends { id: string; categoryId?: string | null }, Bill extends { id: string; categoryId?: string | null }>(
  pairs: Record<string, string>,
  sources: MergeSources<Tx, Bill>,
  hiding = false,
): CategoryMergePlan {
  const moves = (id: unknown) => typeof id === "string" && id in pairs;

  const moved = (records: readonly { id: string; categoryId?: string | null }[]): RecordMove[] => records.filter((r) => moves(r.categoryId)).map((r) => ({ id: r.id, to: pairs[r.categoryId as string] }));
  const transactions = moved(sources.transactions);
  const bills = moved(sources.bills);
  const goals = moved(sources.goals);

  return {
    pairs,
    transactions,
    bills,
    goals,
    moves: {
      transactions: transactions.length,
      bills: bills.length,
      incomes: changedRows(sources.incomes, incomesMoved(sources.incomes, pairs)),
      plannerLines: changedRows(sources.plannerLines, linesMoved(sources.plannerLines, pairs)),
      goals: goals.length,
    },
    deleteIds: hiding ? [] : Object.keys(pairs),
  };
}

/** Records moved by a plan, apart from the category documents deleted. */
export const movedCount = (plan: CategoryMergePlan): number => plan.moves.transactions + plan.moves.bills + plan.moves.incomes + plan.moves.plannerLines + plan.moves.goals;
