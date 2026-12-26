import type { TFunction } from "i18next";
import type { GoalRefundAsk } from "./useGoalRefund";

/** «Γυρίζουν 100 € στην Alpha Bank. Μένουν 130 € ως έξοδα.» Empty until it is answered. */
export function refundWords(refund: GoalRefundAsk, format: (n: number) => string, t: TFunction): string {
  if (!refund.asked || !refund.ready) return "";
  return [
    ...refund.cards().map(({ amount, account }) => t(account?.kind === "cash" ? "goalRefund.toCash" : account ? "goalRefund.toCard" : "goalRefund.toYou", { amount: format(amount), card: account?.name })),
    ...(refund.alreadyRead ? [t("goalRefund.alreadyRead")] : []),
    refund.lost > 0.005 ? t("goalRefund.stay", { amount: format(refund.lost) }) : t("goalRefund.noneStay"),
  ].join(" ");
}
