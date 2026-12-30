import { useTranslation } from "react-i18next";
import { SelectField } from "../../../shared/components/SelectField";
import { categoryLabel } from "../../../shared/utils/categories";
import type { CategoryChoice } from "../transactionFilter";

/** The list's filter by kind or category. */
export function CategorySelect({ value, onChange, categories }: { value: string; onChange: (v: string) => void; categories: CategoryChoice[] }) {
  const { t } = useTranslation();
  return (
    <SelectField
      size="sm"
      label={t("common.category")}
      options={[
        { value: "all", label: t("transactions.allCategories") },
        { value: "income", label: t("transactions.income"), icon: "💰" },
        { value: "expense", label: t("transactions.expense"), icon: "💸" },
        ...categories.map((c) => ({ value: c.value, label: categoryLabel(c.name, t), icon: c.icon, keywords: [c.name], group: t("transactions.categories") })),
      ]}
      value={value}
      clearsTo="all"
      onChange={onChange}
    />
  );
}
