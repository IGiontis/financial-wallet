import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { categoryLabel } from "../../../shared/utils/categories";
import CategoryPicker from "../../categories/CategoryPicker";
import { frequentCategoryIds } from "../../categories/frequentCategories";

/** Where what a goal paid for is filed: said in a line, changed on a tap. */
export function SpendCategory({ value, onChange, categories, transactions }: { value: string; onChange: (id: string) => void; categories: Category[]; transactions: Transaction[] }) {
  const { t } = useTranslation();
  const [changing, setChanging] = useState(false);
  const name = value ? categoryLabel(categories.find((c) => c.id === value)?.name, t) : "—";
  return (
    <>
      <div className="small text-body-secondary mt-2 d-flex flex-wrap align-items-center gap-2">
        <span>
          {t("common.category")}: <strong>{name}</strong>
        </span>
        <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setChanging((v) => !v)}>
          {t(changing ? "common.close" : "goalWizard.changeCategory")}
        </button>
      </div>
      {changing && (
        <div className="mt-2">
          <CategoryPicker
            manage="link"
            categories={categories}
            value={value}
            type="expense"
            frequent={frequentCategoryIds(transactions, "expense", new Date())}
            onChange={(id) => {
              onChange(id);
              setChanging(false);
            }}
          />
        </div>
      )}
    </>
  );
}
