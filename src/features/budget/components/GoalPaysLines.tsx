import { useTranslation } from "react-i18next";
import { CheckLines } from "../../../shared/components/FormCheck";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { round2 } from "../../../shared/utils/rounding";

/** On a check: what the goal has, what it pays of this expense, what it keeps, and what the user pays on top. */
export function GoalPaysLines({ name, left, pays, amount }: { name: string; /** In the goal once it has paid. */ left: number; pays: number; /** The whole expense. */ amount: number }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const own = round2(amount - pays);
  return (
    <CheckLines
      title={t("goalExpense.goalTitle", { name })}
      lines={[
        { label: t("goalExpense.had"), value: format(round2(left + pays)) },
        { label: t("goalExpense.pays"), value: `−${format(pays)}` },
        { label: t("goalExpense.keeps"), value: format(left), total: true },
        ...(own > 0.005 ? [{ label: t("goalExpense.own"), value: format(own) }] : []),
      ]}
    />
  );
}
