import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { happenedDayError, parseISODay, startOfDay, todayISO } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { accountOf, mainAccount } from "../../accounts/accountsUtils";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { newDocId } from "../../../firebase/firestore";
import { contributionsWithRefund, refundable, refundRecords, withRefund, type GoalRefund } from "../goalRefund";
import { useAllContributions } from "../useInvestments";

export type RefundChoice = "none" | "all" | "some";

/**
 * «Σου τα επέστρεψαν;» of what a goal that did not happen had already paid: the
 * answers of `GoalRefundFields`, whether they are enough, and what they write.
 */
export function useGoalRefund(goal: InvestmentGoalWithStats) {
  const { t } = useTranslation();
  const { convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();
  const { accounts, latest, transactions, isLoading } = useMoneyAccounts();
  const contributions = useAllContributions();
  const [choice, setChoice] = useState<RefundChoice>();
  /** Per expense, only with «Μόνο μερικά»: what came back, as typed. Not there: nothing did; empty: all of it. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [day, setDay] = useState(todayISO);
  const [tried, setTried] = useState(false);

  const expenses = useMemo(() => refundable(goal, transactions), [goal, transactions]);
  const paidOf = (id: string) => round2(Math.abs(expenses.find((tx) => tx.id === id)?.amount ?? 0));
  const paid = round2(expenses.reduce((sum, tx) => sum + Math.abs(tx.amount), 0));

  /** What came back of one; undefined where what is typed is no part of it. */
  const backOf = (id: string): number | undefined => {
    if (choice === "all") return paidOf(id);
    if (choice !== "some" || typed[id] === undefined) return 0;
    if (!typed[id].trim()) return expenses.length > 1 ? paidOf(id) : undefined;
    const n = parseFloat(typed[id]);
    const amount = round2(baseCurrency === displayCurrency ? n : convertToBase(n));
    return Number.isFinite(amount) && amount > 0 && amount <= paidOf(id) + 0.005 ? Math.min(amount, paidOf(id)) : undefined;
  };
  const returned = Object.fromEntries(expenses.map((tx) => [tx.id, backOf(tx.id) ?? 0]));
  const back = round2(Object.values(returned).reduce((sum, n) => sum + n, 0));
  const lost = round2(paid - back);

  const when = parseISODay(day);
  const dayError = choice === "none" ? undefined : happenedDayError(day);
  const asked = expenses.length > 0;
  const wrong = expenses.filter((tx) => backOf(tx.id) === undefined).map((tx) => tx.id);
  const ready = !asked || choice === "none" || (choice !== undefined && back > 0.005 && wrong.length === 0 && !!when && !dayError);

  const main = mainAccount(accounts);
  /** Back to the card that paid; to the main one where that card is no longer there. */
  const cardFor = (paidFrom: string | undefined) => (paidFrom && !accounts.some((a) => a.id === paidFrom) ? main?.id : paidFrom);
  /** Card by card, what comes back to it. */
  const cards = () => {
    const sums = new Map<string, number>();
    for (const tx of expenses) {
      const id = accountOf({ accountId: cardFor(tx.accountId) }, accounts, main) ?? "";
      if (returned[tx.id] > 0.005) sums.set(id, round2((sums.get(id) ?? 0) + returned[tx.id]));
    }
    return [...sums].map(([id, amount]) => ({ amount, account: accounts.find((a) => a.id === id) }));
  };

  /** What the answers write; nothing where nothing came back. `goalGoes`: the goal is deleted, its own records with it. */
  const records = ({ goalGoes = false } = {}): GoalRefund | undefined =>
    asked && ready && back > 0.005
      ? refundRecords(goal, transactions, { date: when!, returned }, { label: t("goalRefund.record"), cardFor, newId: () => newDocId("transactions"), ...(goalGoes ? {} : { contributions: contributions.data ?? [] }) })
      : undefined;

  /** The goal and Transactions once that is written: what closing it starts from. */
  const after = (refund: GoalRefund | undefined) => {
    if (!refund) return { goal, transactions };
    const saved = (rows: typeof contributions.data = []) => rows.reduce((sum, c) => (c.goalId !== goal.id || c.refundId ? sum : sum + (c.contributionType === "withdrawal" ? -c.amount : c.amount)), 0);
    const freed = round2(saved(contributionsWithRefund(contributions.data ?? [], refund)) - saved(contributions.data));
    return { goal: { ...goal, totalSaved: round2(goal.totalSaved + freed) }, transactions: withRefund(transactions, refund) };
  };

  return {
    asked, isLoading: isLoading || contributions.isLoading, expenses, paid, back, lost, returned, ready, wrong, cards, records, after,
    /** The last reading of the banks was after the money had come back: it holds it. */
    alreadyRead: back > 0.005 && !!when && !!latest && startOfDay(when) < startOfDay(latest.at),
    choice, setChoice, typed, setTyped, day, setDay, dayError, tried, setTried,
  };
}

export type GoalRefundAsk = ReturnType<typeof useGoalRefund>;
