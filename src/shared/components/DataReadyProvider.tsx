import type { ReactNode } from "react";
import { DataReadyContext } from "../hooks/useDataReady";
import { noAnswerYet } from "../hooks/usePageLoad";
import { useWorkspace } from "../hooks/useWorkspaceSetting";
import { useCategories, useTransactions } from "../../features/transactions/hooks/useTransactions";

/**
 * Works out `useDataReady` for the app shell: the account's records, its
 * categories and its user document all have an answer (from the server or this
 * device's copy). The same three reads every page already makes — shared
 * queries, no read of its own.
 */
export function DataReadyProvider({ children }: { children: ReactNode }) {
  const ready = !noAnswerYet(useTransactions(), useCategories(), useWorkspace());
  return <DataReadyContext.Provider value={ready}>{children}</DataReadyContext.Provider>;
}
