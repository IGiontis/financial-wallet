import { useMemo } from "react";
import type { Transaction } from "../../shared/types/IndexTypes";
import { isAfterReading } from "../../shared/utils/balance";
import { firestoreToDate } from "../../shared/utils/dates";
import { useMoneyAccounts } from "./useMoneyAccounts";
import { mainAccount, spendCheck, type BalanceFix, type SpendVerdict } from "./accountsUtils";

/** The record a correction replaces: what it took, from where, and when. */
export interface ReplacedRecord {
  accountId?: string;
  amount: number;
  date: Date;
  createdAt?: Date;
  inReading?: boolean;
}

/**
 * «Μπορείς να τα βγάλεις από εκεί;» — the one check every form that takes
 * money OUT of an account must make (`.claude/rules/ui.md` 22).
 *
 * No account may go below zero, cards included, so the verdict is REFUSE for
 * both kinds and `blocked` is what a form's Next and Save read. A card marked
 * as able to go below zero is only told where it lands (`below`, not blocked) —
 * down to its limit, past which it is refused too.
 *
 * It belongs where the AMOUNT is typed, after the card and the day, and it
 * re-runs on every change of any of them. Amounts are in the BASE currency.
 * Pass `undefined` as the account for money coming IN: nothing leaves then.
 *
 *   const spend = useSpendCheck(accountId, amount, { day });
 *   …
 *   <SpendNote check={spend} />
 *   next: if (spend.blocked) stay on the amount
 */
export function useSpendCheck(
  accountId: string | undefined,
  amount: number,
  {
    day,
    replaces,
    already,
  }: {
    /** The day the money left: one the last balance update has already counted takes nothing more. */
    day?: Date | null;
    /** A correction: the record as it stands. What it already takes from the same account is given back first. */
    replaces?: ReplacedRecord;
    /** For a correction that moves the readings too (`adjustCheckInsForEdit`): what the record takes from this account now. */
    already?: number;
  } = {},
): SpendVerdict & { blocked: boolean; /** Refused, and the balance can be brought up to date from here (`SpendNote`). */ fix?: BalanceFix } {
  const { accounts, latest, transactions } = useMoneyAccounts();
  // By value: a form makes these anew on every render.
  const dayAt = day?.getTime();
  const oldAccount = replaces?.accountId;
  const oldAmount = replaces?.amount ?? 0;
  const oldDay = replaces ? firestoreToDate(replaces.date).getTime() : undefined;
  const writtenAt = replaces?.createdAt ? firestoreToDate(replaces.createdAt).getTime() : undefined;
  const inReading = replaces?.inReading;
  return useMemo(() => {
    const written = { createdAt: writtenAt === undefined ? undefined : new Date(writtenAt), inReading };
    const placeOf = (id: string | undefined) => (accounts.some((a) => a.id === id) ? id : mainAccount(accounts)?.id);
    // Only what the balance still carries can be given back: a record the reading counted is in the figure read.
    const carried = latest && oldDay !== undefined && placeOf(oldAccount) === accountId && isAfterReading({ ...written, date: new Date(oldDay) } as Transaction, latest.at);
    const givenBack = already || (carried ? oldAmount : 0);
    const when = dayAt === undefined ? undefined : { ...written, date: new Date(dayAt) };
    const verdict = spendCheck(accounts, latest, transactions, accountId, amount, givenBack, when);
    if (verdict.kind !== "refuse" || !accountId) return { ...verdict, blocked: false };
    // A record moved from another account: a reading taken now would freeze that one without its money back.
    // An `already` correction moves the readings itself, so it can.
    const movesReadings = already !== undefined;
    const elsewhere = !movesReadings && oldDay !== undefined && placeOf(oldAccount) !== accountId;
    const fix: BalanceFix | undefined = elsewhere
      ? undefined
      : {
          accountId,
          leaves: Math.round((amount - givenBack) * 100) / 100,
          weighed: movesReadings || !when || isAfterReading(when as Transaction, new Date()),
          floor: verdict.limit !== undefined ? -verdict.limit : 0,
        };
    return { ...verdict, blocked: true, fix };
  }, [accounts, latest, transactions, accountId, amount, already, dayAt, oldAccount, oldAmount, oldDay, writtenAt, inReading]);
}
