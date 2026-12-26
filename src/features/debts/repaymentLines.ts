import type { TFunction } from "i18next";
import type { CheckLine } from "../../shared/components/FormCheck";
import type { RepaymentPreview } from "./debtsUtils";

/** What a repayment does to the debt, for its check: the part that is interest, and what is owed before and after. */
export function repaymentLines(preview: RepaymentPreview, format: (n: number) => string, t: TFunction): CheckLine[] {
  const { interest, principal, remainingBefore, remainingAfter, settles } = preview;
  return [
    ...(interest > 0
      ? [
          { label: t("debts.wizard.toInterest"), value: format(interest) },
          { label: t("debts.wizard.toDebt"), value: format(principal) },
        ]
      : []),
    { label: t("debts.wizard.before"), value: format(remainingBefore) },
    { label: t("debts.wizard.after"), value: remainingAfter > 0 ? t("debts.wizard.remains", { amount: format(remainingAfter) }) : t("debts.wizard.cleared"), tone: settles ? "income" : undefined },
  ];
}
