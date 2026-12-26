import { useMemo } from "react";
import { useTransactions } from "../transactions/hooks/useTransactions";
import { useInvestmentGoals } from "../budget/useInvestments";
import { useBills } from "../bills/useBills";
import { useDebts } from "../debts/useDebts";
import { plannableDebts, receivableDebts } from "../debts/debtsUtils";
import { useWorkspaceSetting } from "../../shared/hooks/useWorkspaceSetting";
import { buildPlan, type BudgetLine, type OneOff } from "../plannerPage/plannerUtils";
import type { OccurrenceOverride } from "../plannerPage/plannerActuals";
import { cleanLines, cleanOneOffs, cleanOverrides, cleanSkipped, PLANNER_KEYS } from "../plannerPage/plannerInputs";
import { useIncomeList } from "../incomes/useIncomes";
import { PAYDAY_HORIZON, paydayOutlook } from "./overviewTabs";

/**
 * The Planner's answer to "will I make it to pay day?", from exactly what the Planner builds from, but always starting from
 * the money there is now. `lastReadingAt` is when the banks were last read: pay that arrived early and was never written
 * down is already in the balance, so the plan must not count it again (`mayBeInReading`). Only reads.
 */
export function usePaydayOutlook(now: Date, balance: number, lastReadingAt?: Date) {
  const { data: transactions = [] } = useTransactions();
  const { data: bills = [] } = useBills();
  const { data: goals = [] } = useInvestmentGoals();
  const { data: allDebts = [] } = useDebts();
  const { incomes } = useIncomeList();

  const [storedLines] = useWorkspaceSetting<BudgetLine[]>(PLANNER_KEYS.lines, []);
  const [storedOneOffs] = useWorkspaceSetting<OneOff[]>(PLANNER_KEYS.oneOffs, []);
  const [storedSkipped] = useWorkspaceSetting<string[]>(PLANNER_KEYS.skip, []);
  const [storedOverrides] = useWorkspaceSetting<Record<string, OccurrenceOverride>>(PLANNER_KEYS.occurrences, {});

  const lines = useMemo(() => cleanLines(storedLines), [storedLines]);
  const oneOffs = useMemo(() => cleanOneOffs(storedOneOffs), [storedOneOffs]);
  const skipIds = useMemo(() => new Set(cleanSkipped(storedSkipped)), [storedSkipped]);
  const overrides = useMemo(() => cleanOverrides(storedOverrides), [storedOverrides]);
  const debts = useMemo(() => plannableDebts(allDebts), [allDebts]);
  // Money lent and due back before pay day is money that arrives before it — the Planner counts it, so does this.
  const owedToMe = useMemo(() => receivableDebts(allDebts), [allDebts]);
  const actuals = useMemo(() => ({ transactions, debts, overrides, lastReadingAt }), [transactions, debts, overrides, lastReadingAt]);

  const plan = useMemo(
    () => buildPlan({ bills, goals, lines, oneOffs, debts, owedToMe, incomes, openingBalance: balance, skipIds, horizon: PAYDAY_HORIZON, now, actuals }),
    [bills, goals, lines, oneOffs, debts, owedToMe, incomes, balance, skipIds, now, actuals],
  );
  const outlook = useMemo(() => paydayOutlook(plan, now), [plan, now]);

  // What the Planner found overdue, for the list of things that want you. Not the incomes: those are listed and answered from
  // «Έσοδα» itself (`useIncomes().attention`).
  const late = useMemo(() => plan.occurrences.filter((o) => o.status === "late" && o.source !== "income"), [plan.occurrences]);
  // A one-off with no record that the last reading may already hold: left out
  // of the walk above until the user says whether it has come.
  const unconfirmed = useMemo(() => plan.occurrences.filter((o) => o.status === "unconfirmed" && o.source !== "income"), [plan.occurrences]);

  return { outlook, late, unconfirmed };
}
