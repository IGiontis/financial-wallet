import { useCallback, useMemo } from "react";
import { useWorkspaceMissing, useWorkspaceSetting } from "../../shared/hooks/useWorkspaceSetting";
import { useTransactions } from "../transactions/hooks/useTransactions";
import { ACCOUNTS_KEY, CHECK_INS_KEY, balanceAnchors, readCheckIns, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";

// Stored on the user document, not in a collection of their own: a few kilobytes a year, no extra read (the document is
// fetched anyway) and no new security rule.

const isAccount = (a: unknown): a is MoneyAccount =>
  !!a && typeof (a as MoneyAccount).id === "string" && typeof (a as MoneyAccount).name === "string" && ((a as MoneyAccount).kind === "bank" || (a as MoneyAccount).kind === "cash");

const isCheckIn = (c: unknown): c is BalanceCheckIn =>
  !!c && typeof (c as BalanceCheckIn).id === "string" && typeof (c as BalanceCheckIn).at === "string" && !!(c as BalanceCheckIn).amounts && typeof (c as BalanceCheckIn).amounts === "object";

// Whatever the document holds is checked before it is trusted: it is typed by nobody, and one malformed entry should cost that
// entry, not the page.
const cleanAccounts = (stored: unknown): MoneyAccount[] => (Array.isArray(stored) ? stored.filter(isAccount) : []);
const cleanCheckIns = (stored: unknown): BalanceCheckIn[] => (Array.isArray(stored) ? stored.filter(isCheckIn) : []);

/** Only the list of accounts — for a form that offers them, without the readings' arithmetic. */
export function useAccountList(): MoneyAccount[] {
  const [stored] = useWorkspaceSetting<MoneyAccount[]>(ACCOUNTS_KEY, []);
  return useMemo(() => cleanAccounts(stored), [stored]);
}

/** The accounts, their readings, and everything worked out from them. */
export function useMoneyAccounts({ fetch = true }: { fetch?: boolean } = {}) {
  const [storedAccounts, storeAccounts] = useWorkspaceSetting<MoneyAccount[]>(ACCOUNTS_KEY, []);
  const [storedCheckIns, storeCheckIns] = useWorkspaceSetting<BalanceCheckIn[]>(CHECK_INS_KEY, []);
  // `fetch: false` — see `useTransactions`.
  const transactionsQuery = useTransactions({ fetch });
  const { data: transactions = [], isLoading: transactionsLoading } = transactionsQuery;
  // Nothing to show yet: the records (when this screen reads them) or the
  // accounts themselves have never come — see `usePageLoad`.
  const workspaceMissing = useWorkspaceMissing(ACCOUNTS_KEY, CHECK_INS_KEY);
  const missing = (fetch && transactionsQuery.data === undefined) || workspaceMissing;

  const accounts = useMemo(() => cleanAccounts(storedAccounts), [storedAccounts]);
  const checkIns = useMemo(() => cleanCheckIns(storedCheckIns), [storedCheckIns]);
  // Changed only by a function of the list, never by this screen's own copy: another device may have added to it since.
  const setAccounts = useCallback((change: (list: MoneyAccount[]) => MoneyAccount[]) => storeAccounts((stored) => change(cleanAccounts(stored))), [storeAccounts]);
  const setCheckIns = useCallback((change: (list: BalanceCheckIn[]) => BalanceCheckIn[]) => storeCheckIns((stored) => change(cleanCheckIns(stored))), [storeCheckIns]);

  const readings = useMemo(() => readCheckIns(checkIns, accounts, transactions), [checkIns, accounts, transactions]);
  const anchors = useMemo(() => balanceAnchors(readings, transactions), [readings, transactions]);

  return {
    accounts,
    checkIns,
    setAccounts,
    setCheckIns,
    readings,
    latest: readings.at(-1),
    anchors,
    transactions,
    isLoading: transactionsLoading,
    /** Nothing to show yet (never answered, or only failed, and nothing cached) — for `usePageLoad`. */
    missing,
  };
}
