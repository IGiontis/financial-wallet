import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Category, FuelType } from "../../../shared/types/IndexTypes";
import { intlLocale } from "../../../i18n";
import { categoryLabel } from "../../../shared/utils/categories";
import { dayToDate, formatWeekdayDayYear } from "../../../shared/utils/dates";
import { fuelFacts } from "../fuelFacts";
import { TransactionReviewBody } from "./TransactionReviewBody";

interface ReviewedValues {
  amount: number | "";
  type: "income" | "expense";
  categoryId: string;
  date: string;
  description: string;
  notes: string;
  showFuelDetails: boolean;
  fuelType: FuelType | "";
  pricePerUnit: number | "";
  quantity: number | "";
  odometer: number | "";
  place: string;
}

/** The review step of the new and the edit wizard: the form's answers, read back as the record they will make. */
export function TransactionReview({
  values,
  categories,
  formatAmount,
  currency,
  subtitle,
  lead,
}: {
  values: ReviewedValues;
  categories: Category[];
  formatAmount: (n: number) => string;
  currency: string;
  subtitle: string;
  lead?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const category = categories.find((c) => c.id === values.categoryId);
  const income = values.type === "income";

  return (
    <TransactionReviewBody
      subtitle={subtitle}
      lead={lead}
      icon={category?.icon ?? ""}
      name={values.description}
      meta={categoryLabel(category?.name, t)}
      facts={[{ label: t("common.date"), value: formatWeekdayDayYear(dayToDate(values.date), lang) }]}
      tone={values.type}
      amount={`${income ? "+" : "−"}${formatAmount(Number(values.amount))}`}
      amountNote={t(income ? "transactions.amountNoteIn" : "transactions.amountNoteOut")}
      notes={values.notes || undefined}
      fuel={values.showFuelDetails ? fuelFacts(values, values.description, t, currency, intlLocale(lang)) : []}
    />
  );
}
