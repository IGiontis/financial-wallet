import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../shared/hooks/useAuth";
import { workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
import { transactionKeys } from "../transactions/hooks/useTransactions";

/**
 * As a form that works out balances opens, asks for what another device wrote since: the readings, and the records that came
 * after them. The account's document and the changes only, usually two reads; the form is open and usable meanwhile. With no
 * connection, or no answer, it goes on with what this device holds.
 */
export function useFreshBalances(open: boolean) {
  const queryClient = useQueryClient();
  const userId = useAuth().currentUser?.uid ?? "";
  useEffect(() => {
    if (!open || !userId || navigator.onLine === false) return;
    for (const queryKey of [workspaceKeys.all(userId), transactionKeys.all(userId)]) void queryClient.refetchQueries({ queryKey, type: "active" });
  }, [open, userId, queryClient]);
}
