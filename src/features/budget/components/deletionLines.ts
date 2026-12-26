import type { TFunction } from "i18next";
import type { CheckLine } from "../../../shared/components/FormCheck";
import { cardMoveLine, mainAccount, storedCardName, type MoneyAccount } from "../../accounts/accountsUtils";
import type { GoalDeletion } from "../goalHolding";

/** What a delete does to each card, a line each: «Eurobank  1.000 → 1.050 €». */
export function deletionLines(cards: GoalDeletion["cards"], accounts: MoneyAccount[], format: (amount: number) => string, t: TFunction): CheckLine[] {
  const main = mainAccount(accounts);
  const nameOf = (id: string) => storedCardName(id, accounts, t) ?? (main ? t("bills.pay.mainCard", { name: main.name }) : t("accounts.noCard"));
  return cards.map(({ accountId, before, after }) => ({
    label: nameOf(accountId),
    ...(before === undefined || after === undefined ? { value: t("accounts.cardUnchanged") } : cardMoveLine(before, after, format, t)),
  }));
}
