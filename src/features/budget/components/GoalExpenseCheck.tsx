import { useTranslation } from "react-i18next";
import { FormCheck, type CheckRow } from "../../../shared/components/FormCheck";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { categoryLabel } from "../../../shared/utils/categories";
import { formatDay, parseISODay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { GoalPaysLines } from "./GoalPaysLines";
import { spentWords } from "./spentWords";
import type { GoalSpent } from "./useGoalSpent";
import styles from "./css/GoalEnd.module.css";

/** The last step of an expense a goal pays: what it is, what the goal gives and keeps, and in words what the cards do. */
export function GoalExpenseCheck({ goal, spent, onGo }: { goal: InvestmentGoalWithStats; spent: GoalSpent; onGo: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format } = useCurrencyConverter();
  const { part, written, chosen, whole, own, total } = spent;

  const category = spent.categories.find((c) => c.id === spent.category);
  const day = parseISODay(spent.day);
  const names = chosen.map((tx) => tx.description || "—").join(", ");
  const rows: CheckRow<"how">[] = [
    ...(written
      ? [{ step: "how" as const, title: names, sub: t("goalEnd.rowWritten") }]
      : [
          ...(spent.asksCard ? [{ step: "how" as const, title: spent.cardName(spent.from), sub: t("bills.clear.rowCardSub") }] : []),
          ...(spent.asksPayer && spent.payer ? [{ step: "how" as const, title: spent.payer, sub: t("goalEnd.rowPayer") }] : []),
          ...(day ? [{ step: "how" as const, title: formatDay(day, lang), sub: t("common.date") }] : []),
          ...(category ? [{ step: "how" as const, title: categoryLabel(category.name, t), sub: t("common.category") }] : []),
        ]),
    ...(part ? [{ step: "how" as const, title: t(whole ? "goals.partPay.rowWhole" : "goals.partPay.rowSome"), sub: part.label }] : []),
  ];

  const pays = round2(spent.payRecords().contributions.reduce((sum, c) => sum + c.data.amount, 0));
  /** What the goal had not paid before: the rest moves no money. */
  const fresh = written ? round2(chosen.reduce((sum, tx) => (spent.counted(tx) ? sum : sum + Math.abs(tx.amount)), 0)) : total;

  return (
    <FormCheck icon={goal.icon ?? "🎯"} title={written ? (part?.label ?? goal.name) : spent.what.trim()} figure={format(total)} line={t("goalEnd.lineSpent")} rows={rows} onGo={onGo}>
      {fresh > 0.005 && <GoalPaysLines name={goal.name} left={round2(own - pays)} pays={pays} amount={fresh} />}
      <div className={styles.note} role="status">
        {spentWords(spent, format, t)}
      </div>
    </FormCheck>
  );
}
