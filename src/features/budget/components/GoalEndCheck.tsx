import { useTranslation } from "react-i18next";
import { CheckLines, FormCheck, type CheckLine, type CheckRow } from "../../../shared/components/FormCheck";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { categoryLabel } from "../../../shared/utils/categories";
import { formatDay, parseISODay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { refundWords } from "./refundWords";
import { spentWords } from "./spentWords";
import type { GoalRefundAsk } from "./useGoalRefund";
import type { GoalSpent } from "./useGoalSpent";
import styles from "./css/GoalEnd.module.css";

/**
 * The last step of closing a goal: what it held, what of it was spent or came back, and what is free again — lines that
 * add up — then in words what is written. Money going elsewhere has its own (`GoalMove`).
 */
export function GoalEndCheck({ goal, how, spent, refund, begun, onGo }: { goal: InvestmentGoalWithStats; how: "spent" | "back" | "off"; spent: GoalSpent; refund: GoalRefundAsk; /** It has paid expenses already. */ begun: boolean; onGo: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format } = useCurrencyConverter();
  const { own, holding, total, written, chosen } = spent;

  const given = how === "spent" ? total : 0;
  const back = how === "off" ? refund.back : 0;
  const added = round2(Math.max(given - own, 0));
  const free = round2(own + back + added - given);
  const lines: CheckLine[] = [
    { label: t("goalEnd.had"), value: format(own) },
    ...(back > 0.005 ? [{ label: t("goalEnd.gotBack"), value: format(back) }] : []),
    ...(added > 0.005 ? [{ label: t("goalEnd.to.added"), value: format(added) }] : []),
    ...(given > 0.005 ? [{ label: t("goalEnd.youSpent"), value: `−${format(given)}` }] : []),
    { label: t("goalEnd.back"), value: format(free), total: true, tone: free > 0.005 ? "income" : undefined },
  ];

  const category = spent.categories.find((c) => c.id === spent.category);
  const day = parseISODay(spent.day);
  const backOn = back > 0.005 ? parseISODay(refund.day) : undefined;
  const rows: CheckRow<"how">[] =
    how !== "spent"
      ? backOn
        ? [{ step: "how", title: formatDay(backOn, lang), sub: t("goalRefund.record") }]
        : []
      : written
        ? [{ step: "how", title: chosen.map((tx) => tx.description || "—").join(", "), sub: t("goalEnd.rowWritten") }]
        : [
            ...(spent.asksCard ? [{ step: "how" as const, title: spent.cardName(spent.from), sub: t("bills.clear.rowCardSub") }] : []),
            ...(day ? [{ step: "how" as const, title: formatDay(day, lang), sub: t("common.date") }] : []),
            ...(category ? [{ step: "how" as const, title: categoryLabel(category.name, t), sub: t("common.category") }] : []),
          ];

  /** Where what is freed is: in the user's banks, or with someone who gives it back. */
  const freed = [
    ...(holding.inBanks > 0.005 ? [t("goalEnd.backBank", { amount: format(holding.inBanks) })] : []),
    ...holding.holders.map((h) => t("goalEnd.backHeld", { who: h.name, amount: format(h.amount), card: spent.cardName(h.accountId) })),
  ];
  const writes = how === "spent" && !written ? spent.closeRecords().transactions.filter((r) => r.data.type === "expense").length : 0;
  const says = [
    ...(how === "spent" ? [spentWords(spent, format, t)] : freed),
    ...(how === "off" ? [refundWords(refund, format, t)] : []),
    ...(writes > 0 ? [t("goalEnd.writes", { count: writes, amount: format(given) })] : []),
    t(how === "off" || (how === "back" && !begun) ? "goalEnd.backStays" : "goalEnd.doneStays"),
  ].filter(Boolean);

  return (
    <FormCheck
      icon={goal.icon ?? "🎯"}
      title={goal.name}
      figure={format(how === "spent" ? given : free)}
      line={t(how === "spent" ? "goalEnd.lineSpent" : "goalEnd.lineFree")}
      rows={rows}
      onGo={onGo}
    >
      <CheckLines title={t("goalEnd.to.sum")} lines={lines} />
      <div className={styles.note} role="status">
        {says.join(" ")}
      </div>
    </FormCheck>
  );
}
