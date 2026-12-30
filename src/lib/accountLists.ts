/** The first word of the query key of every list the account keeps on the server: what `refreshOnReturn` asks for again. */
export const ACCOUNT_LISTS = {
  transactions: "transactions",
  categories: "categories",
  investments: "investments",
  bills: "bills",
  debts: "debts",
  businessEntries: "businessEntries",
  workspace: "workspace",
} as const;
