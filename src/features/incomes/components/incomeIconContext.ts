import { createContext, useCallback, useContext } from "react";
import type { Category } from "../../../shared/types/IndexTypes";
import { incomeIcon, type Income } from "../incomesUtils";

/**
 * The categories an income's icon is read from (`incomeIcon`), handed down once by the page. With none given, an income
 * shows its stored kind's icon.
 */
export const IncomeCategoriesContext = createContext<readonly Category[]>([]);

/** `(income) => icon`: the category's icon, or the kind's for a record without one. */
export function useIncomeIcon() {
  const categories = useContext(IncomeCategoriesContext);
  return useCallback((income: Pick<Income, "kind" | "categoryId">) => incomeIcon(income, categories), [categories]);
}
