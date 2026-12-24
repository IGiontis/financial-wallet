import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useCachedList } from "../../../shared/hooks/useCachedList";
import { categoryLabel } from "../../../shared/utils/categories";
import type { InvestmentGoal } from "../../../shared/types/IndexTypes";
import CategoryPicker from "../../categories/CategoryPicker";
import { useCategories } from "../../transactions/hooks/useTransactions";
import { goalCategory, PUT_ASIDE, PUT_ASIDE_ICON, usualGoalCategoryIds } from "../goalCategory";
import { investmentKeys } from "../useInvestments";

/** «Για τι είναι;»: one of the user's own expense categories — the usual ones for goals first — or simply put aside. */
export function GoalWhyStep({ value, onChange, error }: { value: string; onChange: (categoryId: string) => void; error?: string }) {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { data: categories = [] } = useCategories();
  const goals = useCachedList<InvestmentGoal>(investmentKeys.goals(currentUser?.uid ?? ""));
  const usual = useMemo(() => usualGoalCategoryIds(goals, categories), [goals, categories]);
  const picked = goalCategory({ categoryId: value }, categories);
  const hint = picked ? t("goals.whyHint", { category: categoryLabel(picked.name, t) }) : value === PUT_ASIDE ? t("goals.putAsideHint") : undefined;

  return (
    <>
      <CategoryPicker
        categories={categories}
        type="expense"
        value={value}
        onChange={onChange}
        invalid={!!error}
        manage="tile"
        frequent={usual}
        topTitle={t("goals.whyUsual")}
        other={{ icon: PUT_ASIDE_ICON, label: t("goals.putAside"), selected: value === PUT_ASIDE, onChoose: () => onChange(PUT_ASIDE) }}
      />
      {error && <div className="invalid-feedback d-block">{error}</div>}
      {hint && <p className="form-text mb-0 mt-2">{hint}</p>}
    </>
  );
}
