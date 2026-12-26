import type { ReactNode } from "react";
import { DataReadyContext } from "../hooks/useDataReady";
import { noAnswerYet } from "../hooks/usePageLoad";
import { useWorkspace } from "../hooks/useWorkspaceSetting";
import { useCategories, useTransactions } from "../../features/transactions/hooks/useTransactions";

/**
 * Works out `useDataReady` for the app shell: the records, the categories and the user document all have an answer. The
 * queries every page already makes, so no read of its own.
 */
export function DataReadyProvider({ children }: { children: ReactNode }) {
  const ready = !noAnswerYet(useTransactions(), useCategories(), useWorkspace());
  return <DataReadyContext.Provider value={ready}>{children}</DataReadyContext.Provider>;
}
