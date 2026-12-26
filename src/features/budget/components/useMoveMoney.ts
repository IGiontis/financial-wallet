import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { newDocId } from "../../../firebase/firestore";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { parseISODay, toISODay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { accountMissing, accountOf, chosenAccount, expectedByAccount, goalHeldTotal, mainAccount, realDelta, storedCardName } from "../../accounts/accountsUtils";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { useSpendCheck } from "../../accounts/useSpendCheck";
import { goalElsewhereRecords, onlyCardOf, shareOut, type Place } from "../goalElsewhere";
import { ownSaved } from "../goalHolding";

/**
 * A goal's money on its way to one place: the card it leaves and, for a bill whose amount changes, what it came to;
 * whether that is enough; the records it makes, and what they do to every card and to what is available.
 */
export function useMoveMoney(goal: InvestmentGoalWithStats, place: Place) {
  const { t } = useTranslation();
  const { convert, convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();
  const { accounts, latest, transactions, isLoading } = useMoneyAccounts();
  const asksPrice = place.kind === "bill" && !!place.bill.isVariableAmount;
  const asksCard = place.kind !== "goal" && accounts.length > 0;

  /** The card picked here; until then, the one all of the goal's money is in. */
  const [picked, setAccount] = useState<string>();
  const [price, setPrice] = useState(() => (asksPrice ? String(round2(convert(place.next.amount))) : ""));
  const [today] = useState(() => parseISODay(toISODay(new Date()))!);

  const own = ownSaved(goal);
  const typed = parseFloat(price);
  const priceError = !asksPrice ? undefined : !Number.isFinite(typed) ? "validation.amountRequired" : typed <= 0 ? "validation.amountPositive" : typed > 1_000_000 ? "validation.amountTooLarge" : undefined;
  const paid = asksPrice && !priceError ? round2(baseCurrency === displayCurrency ? typed : convertToBase(typed)) : undefined;
  const share = shareOut(place, own, paid);

  const only = useMemo(() => onlyCardOf(goal, transactions, accounts), [goal, transactions, accounts]);
  // Past what the goal has, the rest is the reader's own money: which card gives it is theirs to say.
  const account = picked ?? (share.added > 0.005 ? "" : (only ?? ""));
  const from = asksCard ? chosenAccount(accounts, account) : "";
  const cardMissing = asksCard && accountMissing(accounts, account);

  const goalName = goal.name;
  const records = useMemo(() => {
    const words = { spent: t("goalEnd.noteSpent"), back: t("goalEnd.noteBack"), moved: t("goalEnd.noteMoved", { name: place.name }), fromGoal: t("goalWizard.fromGoal", { name: goalName }) };
    return goalElsewhereRecords(goal, transactions, { place, date: today, price: paid, accountId: from || undefined }, words, () => newDocId("transactions"));
  }, [goal, goalName, transactions, place, today, paid, from, t]);

  const { before, after, leaves, spendable } = useMemo(() => {
    const now = new Date();
    const rows = records.transactions.map(({ id, data }) => ({ ...data, id, userId: goal.userId, createdAt: now, updatedAt: now }) as Transaction);
    const next = [...transactions, ...rows];
    const holds = { before: expectedByAccount(accounts, latest, transactions), after: expectedByAccount(accounts, latest, next) };
    const main = mainAccount(accounts);
    const free = (held: Record<string, number>, list: Transaction[]) => round2(Object.values(held).reduce((sum, n) => sum + n, 0) - goalHeldTotal(list));
    return {
      ...holds,
      // What someone held comes back to its card in the same write, so only the difference leaves it.
      leaves: round2(-rows.reduce((sum, tx) => (accountOf(tx, accounts, main) === from ? sum + realDelta(tx) : sum), 0)),
      spendable: latest && { before: free(holds.before, transactions), after: free(holds.after, next) },
    };
  }, [records, transactions, accounts, latest, from, goal.userId]);
  const spend = useSpendCheck(from || undefined, Math.max(leaves, 0), { day: today });

  return {
    isLoading, accounts, own, share, today, records, before, after, spendable, spend, asksCard, asksPrice, cardMissing, priceError, price, setPrice, account, setAccount, from,
    cardName: (id: string | undefined) => storedCardName(id, accounts, t) ?? mainAccount(accounts)?.name ?? t("accounts.noCard"),
    ready: !isLoading && !cardMissing && !priceError && !spend.blocked,
  };
}

export type MoveMoney = ReturnType<typeof useMoveMoney>;
