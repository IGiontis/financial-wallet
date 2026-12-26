import type { BillWithStatus, CreateDebtPaymentDTO, CreateTransactionDTO, DebtWithStatus, GoalEndTo, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { textKey } from "../../shared/utils/cleanText";
import { firestoreToDate, toISODay } from "../../shared/utils/dates";
import { round2 } from "../../shared/utils/rounding";
import { goalCardOf, mainAccount, type MoneyAccount } from "../accounts/accountsUtils";
import { billPaidRecords } from "../bills/billPaid";
import { restingNow } from "../bills/billsUtils";
import { nextPayment, type NextPayment } from "../bills/payPeriods";
import { debtCashIds, debtCashRecords } from "../debts/debtCash";
import { computeDebtStatus, debtFields } from "../debts/debtsUtils";
import { contributionMirror, goalPots, moneyOut, type GoalEndRecords, type GoalOf, type Words } from "./goalEnd";
import { goalHolding, ownSaved } from "./goalHolding";
import { isSavingsGoal } from "./goalKinds";

// «Πάνε αλλού» (DECISIONS `[goal:elsewhere]`): a goal closes and its money goes to a debt, a bill, another goal or an
// investment, through the records each of those writes anyway, beside the goal's withdrawals. The withdrawals name the
// record they paid (`paidExpenseId`), it names the goal (`fromGoal…`), and all of it is one batch (`writeGoalMoney`).
// What the place does not need is available again.

/** One place the money can go. */
export type Place =
  | { kind: "debt"; id: string; name: string; debt: DebtWithStatus }
  | { kind: "bill"; id: string; name: string; bill: BillWithStatus; next: NextPayment }
  | { kind: "goal" | "invest"; id: string; name: string; goal: InvestmentGoalWithStats };

export type PlaceKind = Place["kind"];
export const PLACE_KINDS: readonly PlaceKind[] = ["debt", "bill", "goal", "invest"];

const byDay = (a: Date | undefined, b: Date | undefined) => (a ? firestoreToDate(a).getTime() : Infinity) - (b ? firestoreToDate(b).getTime() : Infinity) || 0;

/** Every place this goal's money can go: what I owe and what is due soonest first, then the goals still filling and the investments. */
export function placesFor(goalId: string, { debts, bills, goals }: { debts: DebtWithStatus[]; bills: BillWithStatus[]; goals: InvestmentGoalWithStats[] }): Record<PlaceKind, Place[]> {
  const others = goals.filter((g) => g.id !== goalId && g.isActive && !g.ended);
  return {
    debt: debts
      .filter((d) => d.direction === "owed_by_me" && !d.isSettled && d.remaining > 0.005)
      .sort((a, b) => byDay(a.dueDate, b.dueDate))
      .map((debt) => ({ kind: "debt", id: debt.id, name: debt.label?.trim() || debt.person, debt })),
    bill: bills
      .filter((b) => b.isActive && !restingNow(b))
      .map((bill) => ({ kind: "bill" as const, id: bill.id, name: bill.name, bill, next: nextPayment(bill) }))
      .filter((p) => p.next.owed)
      .sort((a, b) => byDay(a.next.date, b.next.date)),
    goal: others.filter((g) => isSavingsGoal(g) && (g.remaining ?? 0) > 0.005).map((goal) => ({ kind: "goal", id: goal.id, name: goal.name, goal })),
    invest: others.filter((g) => !isSavingsGoal(g)).map((goal) => ({ kind: "invest", id: goal.id, name: goal.name, goal })),
  };
}

/** What goes to a place out of `saved`: the goal's part, what is left over and, for a bill dearer than the goal, what you add. */
export function shareOut(place: Place, saved: number, price?: number): { total: number; given: number; left: number; added: number } {
  const needs = place.kind === "debt" ? place.debt.remaining : place.kind === "bill" ? (price ?? place.next.amount) : place.kind === "goal" ? (place.goal.remaining ?? 0) : saved;
  const given = round2(Math.min(needs, saved));
  // A bill is paid whole: half of it paid would still read as paid.
  const total = place.kind === "bill" ? round2(needs) : given;
  return { total, given, left: round2(saved - given), added: round2(total - given) };
}

/** The one card or cash all of the goal's money is in, by its records; undefined when it is in more, with someone, or not on record. */
export function onlyCardOf(goal: GoalOf, transactions: Transaction[], accounts: MoneyAccount[]): string | undefined {
  const main = mainAccount(accounts);
  const pots = goalPots(goal, transactions);
  const cards = new Set(pots.map((pot) => (pot.recorded && !pot.heldBy ? goalCardOf(pot, accounts, main) : undefined)));
  return cards.size === 1 ? [...cards][0] : undefined;
}

export interface MoveAnswer {
  place: Place;
  /** Today. */
  date: Date;
  /** What the bill came to; its expected amount when left out. */
  price?: number;
  /** The card a repayment, a bill or an investment is paid from. Between goals no card is asked. */
  accountId?: string;
}

export interface MoveWords extends Words {
  /** On the withdrawals: where they went. */
  moved: string;
}

/** Everything closing the goal writes when its money goes elsewhere, under ids made here. */
export function goalElsewhereRecords(goal: GoalOf, transactions: Transaction[], { place, date, price, accountId }: MoveAnswer, words: MoveWords, newId: () => string): GoalEndRecords {
  const out = moneyOut(goal, transactions, words, newId);
  const { total, given } = shareOut(place, out.saved, price);
  const deposits: GoalEndRecords["contributions"] = [];
  const written: GoalEndRecords["transactions"] = [];
  const to: GoalEndTo = { kind: place.kind, id: place.id, name: place.name, amount: given };
  let debtPayments: GoalEndRecords["debtPayments"];
  let billPayments: GoalEndRecords["billPayments"];

  /** Takes the goal's part for the record under `id`: what someone holds first, for it returns to its card either way. */
  const payFor = (id: string) => {
    const { recorded } = out.take([...out.heldPots, ...out.keptFor(accountId)], given, { expenseId: id, date, notes: words.moved });
    return recorded > 0.005 ? { fromGoalId: goal.id, fromGoalName: goal.name, fromGoalAmount: recorded } : {};
  };

  if (place.kind === "debt") {
    const id = newId();
    // "" is the main account: a repayment with no card at all is one that moved no money.
    const data: CreateDebtPaymentDTO = { debtId: place.id, amount: total, date, accountId: accountId ?? "", notes: words.fromGoal };
    /** Its money, as the debt writes it: what came off the debt, and the interest. */
    const cash = (payment: CreateDebtPaymentDTO) =>
      debtCashRecords(computeDebtStatus(debtFields(place.debt), [...place.debt.payments, { ...payment, id, userId: place.debt.userId, createdAt: new Date() }])).records.filter((r) => r.debtPaymentId === id);
    const ids = cash(data).map((r) => r.id);
    const payment = { ...data, ...payFor(ids.find((it) => it === debtCashIds.principal(id)) ?? ids[0]) };
    debtPayments = [{ id, data: payment }];
    for (const { id: cashId, createdAt: _written, ...record } of cash(payment)) written.push({ id: cashId, data: record satisfies CreateTransactionDTO });
    to.paymentId = id;
  }

  if (place.kind === "bill") {
    const id = newId();
    const transactionId = newId();
    const { periodKey, installmentIndex } = place.next;
    const parts = place.bill.installmentTotal > 1 ? { installmentIndex } : {};
    const paid = billPaidRecords(place.bill, { periodKey, ...parts, amount: total, paidDate: date, accountId }, transactionId);
    billPayments = [{ id, data: paid.payment }];
    const ofGoal = payFor(transactionId);
    written.push({ id: transactionId, data: { ...paid.expense, ...ofGoal, ...("fromGoalId" in ofGoal ? { notes: words.fromGoal } : {}) } });
    to.paymentId = id;
  }

  if (place.kind === "goal") {
    let left = given;
    // Out of each place it is kept in and into the other goal in the same place, so no card moves.
    for (const pot of [...out.heldPots, ...out.keptFor()]) {
      const amount = round2(Math.min(pot.amount, left));
      if (amount <= 0.005) continue;
      left = round2(left - amount);
      const id = pot.recorded ? newId() : undefined;
      const data = { goalId: place.id, amount, contributionType: "deposit" as const, date, notes: words.fromGoal, accountId: pot.accountId, heldBy: pot.heldBy };
      deposits.push({ id: newId(), data });
      if (id) written.push({ id, data: { ...contributionMirror(place.goal, data), fromGoalId: goal.id, fromGoalName: goal.name, fromGoalAmount: amount } });
      out.take([pot], amount, { expenseId: id, date, notes: words.moved });
    }
  }

  if (place.kind === "invest") {
    const id = newId();
    const data = { goalId: place.id, amount: total, contributionType: "deposit" as const, date, notes: words.fromGoal, accountId };
    deposits.push({ id: newId(), data });
    written.push({ id, data: { ...contributionMirror(place.goal, data, false), ...payFor(id) } });
  }

  out.take(out.pots, out.saved, { date });
  const taken = out.records();
  const contributions = [...taken.contributions, ...deposits];
  const all = [...taken.transactions, ...written];
  return {
    contributions,
    transactions: all,
    ties: [],
    ...(debtPayments ? { debtPayments } : {}),
    ...(billPayments ? { billPayments } : {}),
    ended: { how: "moved", on: toISODay(date), saved: out.saved, spent: 0, contributionIds: contributions.map((c) => c.id), transactionIds: all.map((r) => r.id), to },
  };
}

/**
 * Why a goal whose money went to another goal or an investment cannot take it back: that one has ended, or no longer
 * holds as much where it was put. Opened anyway, it would be left with less than nothing.
 */
export function cannotTakeBack({ ended }: Pick<InvestmentGoalWithStats, "ended">, goals: InvestmentGoalWithStats[], transactions: Transaction[]): "closed" | "used" | undefined {
  const to = ended?.to;
  if (!to || (to.kind !== "goal" && to.kind !== "invest")) return undefined;
  const other = goals.find((g) => g.id === to.id);
  if (!other) return undefined;
  if (other.ended) return "closed";
  if (ownSaved(other) + 0.005 < to.amount) return "used";
  if (to.kind === "invest") return undefined;
  const ids = new Set(ended.transactionIds);
  const put = transactions.filter((tx) => ids.has(tx.id) && tx.goalId === to.id);
  const { holders, inBanks } = goalHolding(other, transactions);
  const heldNow = (name: string) => holders.find((h) => textKey(h.name) === textKey(name))?.amount ?? 0;
  const inBank = round2(put.reduce((sum, tx) => (tx.heldBy ? sum : sum + tx.amount), 0));
  return inBank > inBanks + 0.005 || put.some((tx) => tx.heldBy && tx.amount > heldNow(tx.heldBy) + 0.005) ? "used" : undefined;
}
