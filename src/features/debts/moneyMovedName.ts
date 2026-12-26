import type { TFunction } from "i18next";
import { mainAccount, storedCardName, type MoneyAccount } from "../accounts/accountsUtils";

/**
 * Where a debt's money went, in words: the card's name, the main one's for "", that it was deleted, or «Χωρίς κίνηση λεφτών»
 * when none moved.
 */
export function moneyMovedName(accountId: string | undefined, accounts: MoneyAccount[], t: TFunction): string {
  if (accountId === undefined) return t("debts.noMoney");
  return storedCardName(accountId, accounts, t) ?? mainAccount(accounts)?.name ?? t("accounts.noCard");
}
