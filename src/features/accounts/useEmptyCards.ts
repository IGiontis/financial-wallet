import { useMemo, useState } from "react";
import type { Transaction } from "../../shared/types/IndexTypes";
import { useMoneyAccounts } from "./useMoneyAccounts";
import { accountOf, canPay, mainAccount } from "./accountsUtils";

/**
 * The places no money can leave, shut where a form asks which one paid (DECISIONS `[account:empty]`). Open all the same:
 * the one already chosen, and the one a corrected record was paid from (`replaces`), which gets its money back first.
 * `openAll` is for a payment the last reading has already counted; the amount's own check refuses any other day.
 */
export function useEmptyCards({
  leaves,
  chosen,
  replaces,
  holds,
}: {
  leaves: boolean;
  chosen?: string;
  replaces?: Pick<Transaction, "accountId">;
  /** What each place shows, by id. */
  holds: Record<string, number | undefined>;
}) {
  const { accounts, latest } = useMoneyAccounts();
  const [opened, setOpened] = useState(false);
  const kept = replaces && accountOf(replaces, accounts, mainAccount(accounts));
  const empty = useMemo(() => {
    // One added since the last reading shows 0,00 without ever being read.
    const known = (id: string) => (Number.isFinite(latest?.checkIn.amounts[id]) ? holds[id] : undefined);
    return new Set(leaves ? accounts.filter((a) => a.id !== chosen && a.id !== kept && !canPay(a, known(a.id))).map((a) => a.id) : []);
  }, [accounts, latest, holds, leaves, chosen, kept]);
  return { shut: (id: string) => !opened && empty.has(id), some: empty.size > 0, opened, openAll: () => setOpened(true) };
}

export type EmptyCards = ReturnType<typeof useEmptyCards>;
