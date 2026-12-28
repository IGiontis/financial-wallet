import { useMemo } from "react";
import type { Transaction } from "../../shared/types/IndexTypes";
import { isAfterReading } from "../../shared/utils/balance";
import { firestoreToDate } from "../../shared/utils/dates";
import { useMoneyAccounts } from "./useMoneyAccounts";
import { accountOf, mainAccount, spendCheck, type BalanceWay, type SpendVerdict } from "./accountsUtils";
import { round2 } from "../../shared/utils/rounding";

/** The record a correction replaces: what it took from an account (or, an income, gave it), and when. */
export interface ReplacedRecord {
  type?: Transaction["type"];
  accountId?: string;
  amount: number;
  date: Date;
  createdAt?: Date;
  inReading?: boolean;
}

/**
 * The one check every form that takes money OUT of an account must make (`.claude/rules/ui.md` 22): its Next and Save read
 * `blocked`. Refused below zero, or past the limit of a card that may go there (`below` only tells). Belongs where the
 * AMOUNT is typed, in the BASE currency. Pass `undefined` as the account for money coming IN.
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
    /** A correction: the record as it stands. What it takes from the same account is given back first, what it gives it is taken off. */
    replaces?: ReplacedRecord;
    /** For a correction that moves the readings too (`adjustCheckInsForEdit`): what the record takes from this account now. */
    already?: number;
  } = {},
): SpendVerdict & { blocked: boolean; /** Refused: where its balance is updated (`SpendNote`). */ way?: BalanceWay } {
  const { accounts, latest, transactions } = useMoneyAccounts();
  // By value: a form makes these anew on every render.
  const dayAt = day?.getTime();
  const oldAccount = replaces?.accountId;
  const oldAmount = replaces ? (replaces.type === "income" ? -replaces.amount : replaces.amount) : 0;
  const oldDay = replaces ? firestoreToDate(replaces.date).getTime() : undefined;
  const writtenAt = replaces?.createdAt ? firestoreToDate(replaces.createdAt).getTime() : undefined;
  const inReading = replaces?.inReading;
  return useMemo(() => {
    const written = { createdAt: writtenAt === undefined ? undefined : new Date(writtenAt), inReading };
    // Only what the balance still carries can be given back: a record the reading counted is in the figure read.
    const carried = latest && oldDay !== undefined && accountOf({ accountId: oldAccount }, accounts, mainAccount(accounts)) === accountId && isAfterReading({ ...written, date: new Date(oldDay) } as Transaction, latest.at);
    const givenBack = already || (carried ? oldAmount : 0);
    const when = dayAt === undefined ? undefined : { ...written, date: new Date(dayAt) };
    const verdict = spendCheck(accounts, latest, transactions, accountId, amount, givenBack, when);
    if (verdict.kind !== "refuse" || !accountId) return { ...verdict, blocked: false };
    // An `already` correction moves the readings itself, so it takes its difference off any of them.
    const takenAfter = already !== undefined || !when || isAfterReading(when as Transaction, new Date());
    const leaves = takenAfter ? round2(amount - givenBack) : 0;
    return { ...verdict, blocked: true, way: { accountId, cash: verdict.on === "cash", leaves } };
  }, [accounts, latest, transactions, accountId, amount, already, dayAt, oldAccount, oldAmount, oldDay, writtenAt, inReading]);
}
