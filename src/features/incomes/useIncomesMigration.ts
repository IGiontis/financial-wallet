import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../shared/hooks/useAuth";
import { useWorkspace, useWorkspaceSetting } from "../../shared/hooks/useWorkspaceSetting";
import { useCategories, useTransactions } from "../transactions/hooks/useTransactions";
import type { OccurrenceOverride } from "../plannerPage/plannerActuals";
import { PLANNER_KEYS } from "../plannerPage/plannerInputs";
import { detectSalary } from "./detectSalary";
import { PLANNER_SALARY_KEY, migratePlannerIncomes, migrationStep, type MigrationOptions } from "./incomeMigration";
import { INCOMES_KEY, type Income } from "./incomesUtils";
import { isDemo } from "../../demo/demoMode";

/**
 * Accounts this session has already moved. Outside React: several screens call the hook, and the guard is set before the
 * first write, so the move happens once.
 */
const moved = new Set<string>();

/** For tests, which run many accounts' worth of moves in one module. */
export function resetIncomesMigration() {
  moved.clear();
}

/** This device holds an `incomes` of its own not yet on the account — written offline, say. It goes up by itself. */
function cachedOnDevice(): boolean {
  // The demo's account is the fixtures' alone: nothing on the device speaks for it.
  if (isDemo()) return false;
  try {
    return localStorage.getItem(INCOMES_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Moves the old Planner's salary and income lines to «Έσοδα», once (`migrationStep` for when, `migratePlannerIncomes` for
 * what). The old keys are left as they were; the salary's id is fixed, so two devices write the same list. `pending` until
 * it is written: a screen shows itself as loading rather than a plan without its salary.
 */
export function useIncomesMigration(): { pending: boolean } {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";
  const { data: workspace, isSuccess: workspaceLoaded } = useWorkspace();
  const [, setIncomes] = useWorkspaceSetting<Income[] | undefined>(INCOMES_KEY, undefined);
  const [plannerSalary] = useWorkspaceSetting<unknown>(PLANNER_SALARY_KEY, undefined);
  const [plannerLines] = useWorkspaceSetting<unknown>(PLANNER_KEYS.lines, []);
  const [skip, setSkip] = useWorkspaceSetting<string[]>(PLANNER_KEYS.skip, []);
  const [occurrences, setOccurrences] = useWorkspaceSetting<Record<string, OccurrenceOverride>>(PLANNER_KEYS.occurrences, {});
  // Fetched, or failed to be: a failed read must not hold the screen on
  // "loading" for ever — the move then runs without the detected salary.
  const { data: transactions, isFetched: transactionsLoaded } = useTransactions();
  const { data: categories } = useCategories();
  // Read once, when the screen opens. A list written after that — by this
  // move, or by the user — is in the workspace below as well.
  const [onDevice] = useState(cachedOnDevice);

  const incomesExist = !!workspace && (INCOMES_KEY in workspace || onDevice);
  const step = migrationStep({ workspaceLoaded, incomesExist, plannerSalary, plannerLines, transactionsLoaded });

  useEffect(() => {
    if (step !== "run" || !userId || moved.has(userId)) return;
    moved.add(userId);

    const now = new Date();
    const options: MigrationOptions = { now, detected: detectSalary(transactions ?? [], now), salaryName: t("incomes.kind.salary"), categories };
    const result = migratePlannerIncomes(plannerSalary, plannerLines, skip, occurrences, options);

    // From whatever is stored at the moment of writing, so nothing said meanwhile is lost: a list another device has put there,
    // an empty one too, stays as it is. The other two only when the move changes them.
    setIncomes((previous) => previous ?? result.incomes);
    if (JSON.stringify(result.skip) !== JSON.stringify(skip)) setSkip((previous) => migratePlannerIncomes(plannerSalary, plannerLines, previous, {}, options).skip);
    if (JSON.stringify(result.occurrences) !== JSON.stringify(occurrences)) setOccurrences((previous) => migratePlannerIncomes(plannerSalary, plannerLines, [], previous, options).occurrences);
  }, [step, userId, transactions, categories, plannerSalary, plannerLines, skip, occurrences, setIncomes, setSkip, setOccurrences, t]);

  // Not once it has run: should the write somehow not show, the screen must
  // not wait on it for ever.
  return { pending: step !== "idle" && !moved.has(userId) };
}
