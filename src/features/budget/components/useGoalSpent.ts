import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { GoalPart, InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { happenedDayError, parseISODay, toISODay, todayISO } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { accountMissing, accountOf, chosenAccount, mainAccount, storedCardName } from "../../accounts/accountsUtils";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { useSpendCheck } from "../../accounts/useSpendCheck";
import { useRecordLocks } from "../../transactions/hooks/useRecordLocks";
import { useCategories } from "../../transactions/hooks/useTransactions";
import { newDocId } from "../../../firebase/firestore";
import { goalSpendCategoryId } from "../goalCategory";
import { goalEndRecords, goalSpendRecords, payableExpenses, type GoalEndAnswer } from "../goalEnd";
import { goalHolding, ownSaved } from "../goalHolding";
import { withPartDone } from "../goalParts";

/** «Εγώ», in place of someone who holds money of the goal. */
export const ME = "";

/**
 * What a goal's money paid: the answers of `GoalSpentFields`, whether they are enough, and the records they make.
 * `goesOn`: one payment out of a goal that keeps the rest; otherwise the goal closes with it. `part`: the one of its
 * parts it is for; `covered`: the expenses someone else paid for the goal.
 */
export function useGoalSpent(goal: InvestmentGoalWithStats, { goesOn = false, part, covered }: { goesOn?: boolean; part?: GoalPart; covered?: string[] } = {}) {
  const { t } = useTranslation();
  const { convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();
  const toBase = (n: number) => (baseCurrency === displayCurrency ? n : convertToBase(n));
  const { accounts, latest, transactions, isLoading } = useMoneyAccounts();
  const { data: categories = [] } = useCategories();
  const lockOf = useRecordLocks(true);

  const [written, setWritten] = useState<boolean>();
  /** For a part: is this all of it? */
  const [whole, setWhole] = useState<boolean>();
  const [picked, setPicked] = useState<string[]>([]);
  /** Per expense: did the money someone holds pay it? */
  const [byHolder, setByHolder] = useState<Record<string, boolean>>({});
  /** Who paid a new one: `ME` or a holder's name. Asked only while someone holds money. */
  const [payer, setPayer] = useState<string>();
  const [what, setWhat] = useState(part?.label ?? "");
  const [account, setAccount] = useState("");
  const [day, setDay] = useState(todayISO);
  const [price, setPrice] = useState("");
  const [pickedCategory, setPickedCategory] = useState("");
  const [tried, setTried] = useState(false);

  const own = ownSaved(goal);
  const holding = useMemo(() => goalHolding(goal, transactions), [goal, transactions]);
  const held = round2(own - holding.inBanks);
  const category = pickedCategory || goalSpendCategoryId(goal, categories);
  const from = chosenAccount(accounts, account);
  const cardOf = (id: string | undefined) => accountOf({ accountId: id }, accounts, mainAccount(accounts));
  const cardName = (id: string | undefined) => storedCardName(id, accounts, t) ?? mainAccount(accounts)?.name ?? t("accounts.noCard");

  const typed = parseFloat(price);
  const paidNow = Number.isFinite(typed) ? round2(toBase(typed)) : 0;
  /** In the goal's account already: said to be a part's, it moves no money. */
  const counted = useCallback((tx: Transaction) => !!part && (tx.fromGoalId === goal.id || !!covered?.includes(tx.id)), [part, goal.id, covered]);
  const expenses = useMemo(() => {
    const found = payableExpenses(transactions, (tx) => !!lockOf(tx).lock, counted);
    const order = (tx: Transaction) => (!counted(tx) ? 2 : tx.goalPartId ? 1 : 0);
    return found.sort((a, b) => order(a) - order(b));
  }, [transactions, lockOf, counted]);
  /** The part of the goal an expense was said to be for. */
  const partOf = (tx: Transaction) => (counted(tx) ? goal.parts?.find((p) => p.id === tx.goalPartId)?.label : undefined);
  const chosen = expenses.filter((tx) => picked.includes(tx.id));
  // Closing, an expense on the holder's own card comes to the same either way. A goal that goes on must know who still holds what.
  const asked = chosen.filter((tx) => !counted(tx) && holding.holders.some((h) => goesOn || cardOf(h.accountId) !== cardOf(tx.accountId)));
  const answered = asked.every((tx) => byHolder[tx.id] !== undefined);
  const total = written ? round2(chosen.reduce((sum, tx) => sum + Math.abs(tx.amount), 0)) : paidNow;

  const asksPayer = goesOn && written === false && holding.holders.length > 0;
  const holder = asksPayer && payer ? holding.holders.find((h) => h.name === payer) : undefined;
  // What someone held left its card already: a card is asked only for the rest.
  const fromCard = written !== false || holder ? 0 : goesOn ? paidNow : round2(Math.max(paidNow - held, 0));
  const asksCard = written === false && accounts.length > 0 && (goesOn ? !asksPayer || payer === ME : holding.inBanks > 0.005 || fromCard > 0.005);
  const when = parseISODay(day);
  const dayError = happenedDayError(day);
  const spend = useSpendCheck(asksCard ? from : undefined, fromCard, { day: when });
  /** What is wrong with the amount: its words and, where it takes one, the figure in them. */
  const priceError: { key: string; amount?: number } | undefined =
    !Number.isFinite(typed) || typed <= 0
      ? { key: "goalEnd.writePrice" }
      : typed > 10_000_000
        ? { key: "validation.amountTooLarge" }
        : holder && paidNow > holder.amount + 0.005
          ? { key: "goalEnd.moreThanHeld", amount: holder.amount }
          : undefined;
  const cardMissing = asksCard && accountMissing(accounts, account);
  const canSave =
    written === undefined || (!!part && whole === undefined)
      ? false
      : written
        ? chosen.length > 0 && answered
        : !!when && !dayError && !priceError && !!category && !spend.blocked && !cardMissing && (!goesOn || !!what.trim()) && (!asksPayer || payer !== undefined);

  const today = () => parseISODay(toISODay(new Date()))!;
  const words = { spent: t("goalEnd.noteSpent"), back: t("goalEnd.noteBack"), fromGoal: t("goalWizard.fromGoal", { name: goal.name }) };
  const id = () => newDocId("transactions");
  const asWritten = () => ({ how: "written" as const, date: today(), expenses: chosen, byCard: asked.filter((tx) => byHolder[tx.id] === false).map((tx) => tx.id) });
  /** What closing the goal with this answer writes. `from`: the goal and Transactions as they are once something else is written. */
  const endWith = (answer: GoalEndAnswer, from = { goal, transactions }) => goalEndRecords(from.goal, from.transactions, answer, words, id, latest?.at);
  const asNew = () => ({ how: "spent" as const, date: when!, amount: paidNow, accountId: from || undefined, categoryId: category });
  /** What a payment out of a goal that goes on writes; only once the answers are enough (`canSave`). */
  const payRecords = () => ({
    ...goalSpendRecords(goal, transactions, { ...(written ? asWritten() : { ...asNew(), description: what.trim(), holder: holder?.name }), part: part?.id, counted: chosen.filter(counted).map((tx) => tx.id) }, words, id, latest?.at),
    // A ✓ left from an expense since deleted goes too.
    ...(part && (whole || part.done) ? { parts: withPartDone(goal.parts ?? [], part.id, !!whole) } : {}),
  });
  /** What closing it with these answers writes; the same. */
  const closeRecords = () => endWith(written ? asWritten() : asNew());

  /** What someone held, card by card: what paid an expense there, and what comes back to the card it left. */
  const heldLines = () => {
    if (!written || chosen.length === 0 || !answered || held <= 0.005) return [];
    const { byCard } = asWritten();
    const lines = new Map<string, { key: "heldPaid" | "heldCounted"; who: string; card: string; amount: number }>();
    for (const { data } of (goesOn ? payRecords() : closeRecords()).transactions) {
      if (!data.heldBy) continue;
      const key = data.paidExpenseId && !byCard.includes(data.paidExpenseId) ? "heldPaid" : "heldCounted";
      const card = cardName(data.accountId);
      const at = [key, data.heldBy, card].join("|");
      lines.set(at, { key, who: data.heldBy, card, amount: round2((lines.get(at)?.amount ?? 0) + data.amount) });
    }
    return [...lines.values()];
  };

  return {
    goesOn, part, counted, partOf, isLoading, accounts, transactions, categories, expenses, chosen, asked, holding, own, held, total, fromCard, from, cardName, spend, canSave, payRecords, closeRecords, endWith, today, heldLines,
    asksPayer, asksCard, dayError, priceError, tried, setTried,
    written, setWritten, whole, setWhole, picked, setPicked, byHolder, setByHolder, payer, setPayer, what, setWhat, account, setAccount, day, setDay, price, setPrice, category, setCategory: setPickedCategory,
  };
}

export type GoalSpent = ReturnType<typeof useGoalSpent>;
