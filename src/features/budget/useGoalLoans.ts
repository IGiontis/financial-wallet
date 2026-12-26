import { useMemo } from "react";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { useAuth } from "../../shared/hooks/useAuth";
import { getDebtsByIds } from "../../firebase/firestore";
import { useDebts } from "../debts/useDebts";
import { computeDebtStatus } from "../debts/debtsUtils";
import { linkedDebtIds } from "./goalLoans";
import { coveredFundingKey } from "./useCoveredFunding";
import type { DebtWithStatus, InvestmentGoalWithStats } from "../../shared/types/IndexTypes";

/**
 * The debts a goal's delete has to ask about, complete (`goalLoans`): the list is waited for, and a debt its deposits name
 * (`contribution.debtId`) that it lacks is read by id — a read plus one query of its repayments. A "someone paid it for me"
 * save still on its way is waited for too, or its money would be written for a debt already gone.
 */
export function useGoalLoans(goal: Pick<InvestmentGoalWithStats, "id" | "covered">): { debts: DebtWithStatus[]; loading: boolean } {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";
  const list = useDebts();
  const cached = list.data;
  const settled = list.isSuccess || list.isError;
  const saving = useIsMutating({ mutationKey: coveredFundingKey }) > 0;
  const linked = useMemo(() => linkedDebtIds(goal), [goal]);
  const missing = useMemo(() => (settled ? linked.filter((id) => !(cached ?? []).some((d) => d.id === id)) : []), [settled, linked, cached]);

  const server = useQuery({
    queryKey: ["goalLoans", userId, goal.id, missing.join("|")],
    enabled: !!userId && missing.length > 0,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const { debts, payments } = await getDebtsByIds(userId, missing);
      return debts.map((debt) => computeDebtStatus(debt, payments));
    },
  });

  const debts = useMemo(() => {
    const own = cached ?? [];
    const read = (missing.length > 0 ? server.data : undefined) ?? [];
    return [...own, ...read.filter((d) => !own.some((o) => o.id === d.id))];
  }, [cached, server.data, missing.length]);

  // Signed out (tests, the first paint) there is nothing to wait for.
  const loading = !!userId && (!settled || saving || (missing.length > 0 && !server.isSuccess));
  return { debts, loading };
}
