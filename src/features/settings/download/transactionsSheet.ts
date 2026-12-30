import type { TFunction } from "i18next";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { categoryLabel, findCategory } from "../../../shared/utils/categories";
import { goalPaid } from "../../../shared/utils/moneyModel";
import { mainAccount, storedCardName, type MoneyAccount } from "../../accounts/accountsUtils";
import { buildLedger } from "../../transactions/ledger";
import type { Cell, Column } from "./xlsx";

export interface SheetNames {
  categories: Category[];
  accounts: MoneyAccount[];
  /** What the amounts are stored in: they are written as stored, never converted. */
  currency: string;
  t: TFunction;
}

const FIRST = new Date(1900, 0, 1);
const LAST = new Date(9999, 11, 31);

/**
 * The transactions list as a sheet: the same rows, newest first (`buildLedger`), money in with a plus and money out with a minus.
 * Filtered on «Είδος», the amounts add up to the app's own income and expenses; what only changed pockets is a «Μετακίνηση».
 */
export function transactionsSheet(transactions: Transaction[], { categories, accounts, currency, t }: SheetNames): { columns: Column[]; rows: Cell[][] } {
  const main = mainAccount(accounts);
  const columns: Column[] = [
    { title: t("common.date"), width: 13 },
    { title: t("settings.download.what"), width: 32 },
    { title: t("common.category"), width: 22 },
    { title: t("transactions.wizard.type"), width: 14 },
    { title: `${t("common.amount")} (${currency})`, width: 15, money: true },
    { title: t("transactions.wizard.account"), width: 22 },
    { title: t("transactions.fromGoal"), width: 14, money: true },
    { title: t("common.notes"), width: 40 },
  ];
  const rows = buildLedger(transactions, { from: FIRST, to: LAST })
    .days.flatMap((day) => day.rows)
    .map(({ tx, date, sign, amount, counted }): Cell[] => [
      date,
      tx.description || tx.goalName,
      categoryLabel(tx.isGoalTransaction ? "Goal" : tx.isInvestmentTransaction ? "Investments" : findCategory(categories, tx.categoryId)?.name, t),
      t(!counted ? "settings.download.moved" : sign > 0 ? "transactions.income" : "transactions.expense"),
      sign * amount,
      storedCardName(tx.accountId, accounts, t) ?? main?.name,
      goalPaid(tx) || undefined,
      tx.notes,
    ]);
  return { columns, rows };
}
