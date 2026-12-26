// Every record that points at a category, counted by kind from what the app already holds (no read), so the delete dialog
// can say where they are. Favourites are not a kind: they are worked out from the transactions.

export interface CategoryUsage {
  transactions: number;
  bills: number;
  incomes: number;
  plannerLines: number;
  goals: number;
}

export interface CategoryUsageSources {
  transactions: ReadonlyArray<{ categoryId?: string | null }>;
  bills: ReadonlyArray<{ categoryId?: string | null }>;
  incomes: ReadonlyArray<{ categoryId?: string | null }>;
  plannerLines: ReadonlyArray<{ categoryIds?: readonly string[] | null }>;
  /** What each goal is for (`InvestmentGoal.categoryId`). */
  goals: ReadonlyArray<{ categoryId?: string | null }>;
}

/**
 * How many of each kind of record use any of `categoryIds` (both documents of a «both» pair at once). A Planner line that
 * names two of them counts once.
 */
export function categoryUsage(categoryIds: readonly string[], sources: CategoryUsageSources): CategoryUsage {
  const ids = new Set(categoryIds);
  const uses = (id: string | null | undefined) => !!id && ids.has(id);
  return {
    transactions: sources.transactions.filter((tx) => uses(tx.categoryId)).length,
    bills: sources.bills.filter((bill) => uses(bill.categoryId)).length,
    incomes: sources.incomes.filter((income) => uses(income.categoryId)).length,
    plannerLines: sources.plannerLines.filter((line) => (line.categoryIds ?? []).some(uses)).length,
    goals: sources.goals.filter((goal) => uses(goal.categoryId)).length,
  };
}

/** Everything counted together: zero means it can go. */
export const totalUsage = (usage: CategoryUsage): number => usage.transactions + usage.bills + usage.incomes + usage.plannerLines + usage.goals;
