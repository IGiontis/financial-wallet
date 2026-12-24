import { useTranslation } from "react-i18next";
import { categoryLabel } from "../../../shared/utils/categories";
import { useCategories } from "../../transactions/hooks/useTransactions";
import { goalCategory, PUT_ASIDE, PUT_ASIDE_ICON } from "../goalCategory";

/** What a goal is for, in words with its icon; undefined when there is no answer (or its category is gone). */
export function useGoalWhy(categoryId: string | undefined): string | undefined {
  const { t } = useTranslation();
  const { data: categories = [] } = useCategories();
  if (categoryId === PUT_ASIDE) return `${PUT_ASIDE_ICON} ${t("goals.putAside")}`;
  const category = goalCategory({ categoryId }, categories);
  return category && `${category.icon ?? "🧾"} ${categoryLabel(category.name, t)}`;
}
