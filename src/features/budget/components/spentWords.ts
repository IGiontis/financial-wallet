import type { TFunction } from "i18next";
import { round2 } from "../../../shared/utils/rounding";
import type { GoalSpent } from "./useGoalSpent";

/** What the answers of `useGoalSpent` do to the goal and to the cards, in words. Empty until they are enough to say. */
export function spentWords(spent: GoalSpent, format: (n: number) => string, t: TFunction): string {
  const { goesOn, written, chosen, own, held, total, fromCard, from, spend, asksCard } = spent;
  if (total <= 0.005 || spend.blocked || (!written && asksCard && !from)) return "";
  const heldWords = () => spent.heldLines().map(({ key, who, amount, card }) => t(`goalEnd.${key}`, { who, amount: format(amount), card }));
  const cardWords = () => (fromCard > 0.005 ? t("goalEnd.leaves", { amount: format(fromCard), card: spent.cardName(from) }) : t("goalEnd.leavesNothing"));

  /** One payment: what the goal pays of it, what it keeps, and what the card does. */
  const goesOnWords = () => {
    if (!spent.canSave) return [];
    const paid = round2(spent.payRecords().contributions.reduce((sum, c) => sum + c.data.amount, 0));
    const left = format(round2(own - paid));
    const before = written ? round2(chosen.reduce((sum, tx) => (spent.counted(tx) ? sum + Math.abs(tx.amount) : sum), 0)) : 0;
    const rest = round2(total - before - paid);
    return [
      paid > 0.005 ? t("goalEnd.goalPays", { amount: format(paid), left }) : before > 0.005 ? t("goalEnd.goalPaidBefore", { amount: format(before) }) : t("goalEnd.goalPaysNothing", { left }),
      ...(rest > 0.005 ? [t("goalEnd.cardPays", { amount: format(rest) })] : []),
      ...(written ? heldWords() : [cardWords()]),
    ];
  };
  const over = round2(total - own);
  const closingWords = () => [
    written ? t(held > 0.005 ? "goalEnd.paidByGoalHeld" : "goalEnd.paidByGoal", { amount: format(Math.min(total, own)) }) : cardWords(),
    ...(held > 0.005 && !written && fromCard > 0.005 ? [t("goalEnd.heldPart", { amount: format(Math.min(held, total)) })] : []),
    ...heldWords(),
    ...(over < -0.005 ? [t("goalEnd.under", { amount: format(-over) })] : []),
    ...(over > 0.005 ? [t("goalEnd.over", { amount: format(over) })] : []),
  ];
  return (goesOn ? goesOnWords() : closingWords()).join(" ");
}
