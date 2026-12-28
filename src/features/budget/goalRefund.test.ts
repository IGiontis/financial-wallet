import { describe, expect, it } from "vitest";
import type { InvestmentContribution, InvestmentGoal, Transaction } from "../../shared/types/IndexTypes";
import { currentBalance } from "../../shared/utils/balance";
import { balanceAnchors, expectedByAccount, freeToSpend, goalHeldTotal, readCheckIns, type BalanceCheckIn, type MoneyAccount } from "../accounts/accountsUtils";
import { monthlyFlows, spendingWaterfall } from "../analytics/analyticsUtils";
import { netWorthSeries } from "../analytics/netWorthUtils";
import { frequentCategoryIds } from "../categories/frequentCategories";
import { carriesPayee } from "../names/payeeNames";
import { calculateMetrics, groupByMonth, sumGoalSavings } from "../overview/overviewUtils";
import { computeFilterTotals } from "../transactions/filterTotals";
import { transactionMonth } from "../transactions/transactionMonth";
import { oneRowPerMove } from "../transactions/transfers";
import { goalEndRecords, goalExpenses } from "./goalEnd";
import { goalDeletion, goalHolding } from "./goalHolding";
import { contributionsWithRefund, countedContributions, refundable, refundRecords, withRefund } from "./goalRefund";
import { pairOldGoalSpends } from "./goalSpending";
import { computeGoalStats } from "./investmentsUtils";

// Money given back for a trip that did not happen. Every figure is worked a second way: the cards against what the
// bank really held each day, and every report against a life where only what was lost had ever been paid.

const cents = (n: number) => Math.round(n * 100) / 100 + 0;
const day = (month: number, d: number, hour = 0) => new Date(2026, month - 1, d, hour);
const WORDS = { spent: "s", back: "b", fromGoal: "f" };
const ACCOUNTS = [
  { id: "A", name: "Alpha", kind: "bank", isMain: true },
  { id: "B", name: "Beta", kind: "bank" },
] as unknown as MoneyAccount[];

let n = 0;
const newId = () => `new-${++n}`;
const cardFor = (id: string | undefined) => id;

const tx = (id: string, fields: Partial<Transaction> & { amount: number; date: Date }) => ({ id, userId: "u", type: "expense", categoryId: "travel", description: id, createdAt: fields.date, updatedAt: fields.date, ...fields }) as Transaction;

interface Paid {
  id: string;
  amount: number;
  /** Of it, out of the goal. */
  goal: number;
  card: string;
  date: Date;
  back: number;
}

const GOAL = { id: "g", userId: "u", name: "Trip", targetAmount: 1200, goalType: "targeted", isActive: true, createdAt: day(9, 1), updatedAt: day(9, 1) } as unknown as InvestmentGoal;
const DEPOSIT = 800;

/** The goal's records and its payments. `holder`: who keeps its money, and pays with it. */
function life(payments: Paid[], holder?: string) {
  const mirror = (id: string, contributionType: "deposit" | "withdrawal", amount: number, date: Date, accountId: string, paidExpenseId?: string) =>
    tx(id, { amount, date, type: "investment", categoryId: "", description: "Trip", isInvestmentTransaction: true, isGoalTransaction: true, goalId: "g", goalName: "Trip", contributionType, accountId, heldBy: holder, paidExpenseId } as Partial<Transaction> & { amount: number; date: Date });
  const transactions = [tx("salary", { amount: 1500, date: day(10, 28), type: "income", accountId: "A", categoryId: "salary" }), mirror("dep", "deposit", DEPOSIT, day(10, 1), "A")];
  const contributions: InvestmentContribution[] = [{ id: "c-dep", userId: "u", goalId: "g", amount: DEPOSIT, contributionType: "deposit", date: day(10, 1), createdAt: day(10, 1), updatedAt: day(10, 1) }];
  for (const p of payments) {
    if (p.amount <= 0) continue;
    transactions.push(tx(p.id, { amount: p.amount, date: p.date, createdAt: new Date(p.date.getTime() + 12 * 3600e3), accountId: p.card, fromGoalId: "g", fromGoalName: "Trip", fromGoalAmount: p.goal }));
    if (p.goal <= 0) continue;
    transactions.push({ ...mirror(`w-${p.id}`, "withdrawal", p.goal, p.date, holder ? p.card : "A", p.id), createdAt: new Date(p.date.getTime() + 12 * 3600e3) });
    contributions.push({ id: `c-${p.id}`, userId: "u", goalId: "g", amount: p.goal, contributionType: "withdrawal", date: p.date, paidExpenseId: p.id, createdAt: p.date, updatedAt: p.date });
  }
  return { transactions, contributions };
}

/** What the bank really held at a moment. */
const really = (card: string, at: Date, payments: Paid[], refundDay: Date, holder?: string) => {
  let held = card === "A" ? (holder ? 2000 - DEPOSIT : 2000) : 500;
  if (card === "A" && at >= day(10, 28)) held += 1500;
  for (const p of payments) {
    if (p.card !== card) continue;
    if (at >= new Date(p.date.getTime() + 12 * 3600e3)) held -= p.amount - (holder ? p.goal : 0);
    if (at >= refundDay) held += p.back;
  }
  return cents(held);
};

const READINGS = [day(10, 5, 20), day(11, 10, 8), day(11, 10, 20), day(11, 20, 20), day(12, 5, 20), day(12, 20, 20)];
const subsets = <T,>(items: T[]): T[][] => items.reduce<T[][]>((all, item) => [...all, ...all.map((s) => [...s, item])], [[]]);

const PAYMENTS = [
  { id: "hotel", amount: 180, goal: 180, card: "A", backs: [0.01, 100, 180] },
  { id: "hotel", amount: 180, goal: 100, card: "B", backs: [60, 100, 180] },
  { id: "hotel", amount: 180, goal: 0, card: "B", backs: [100, 180] },
].flatMap((p) => p.backs.flatMap((back) => [0, 33.33, 50].map((ferry): Paid[] => [{ id: p.id, amount: p.amount, goal: p.goal, card: p.card, date: day(11, 10), back }, { id: "ferry", amount: 50, goal: 50, card: "A", date: day(11, 15), back: ferry }])));
const REFUND_DAYS = [day(11, 15), day(11, 25), day(12, 10), day(12, 24)];

const NOW = day(12, 26, 12);
const reports = (rows: Transaction[]) => {
  const flows = monthlyFlows(rows, day(9, 1), NOW);
  return {
    flows,
    waterfall: spendingWaterfall(rows),
    // A month with nothing but moves is an empty one, as with a transfer.
    byMonth: groupByMonth(rows).filter((m) => m.income || m.expenses || m.goals || m.fromGoals || m.investments || m.goalsNet || m.investmentsNet),
    metrics: calculateMetrics(rows),
    saved: sumGoalSavings(rows),
    calendar: [10, 11, 12].map((m) => transactionMonth(rows, day(m, 1))),
    totals: computeFilterTotals(oneRowPerMove(rows)),
    list: oneRowPerMove(rows).map((r) => `${r.id} ${cents(r.amount)} ${r.fromGoalAmount ?? "-"}`).sort(),
    names: rows.filter((r) => carriesPayee(r)).map((r) => r.id).sort(),
    frequent: frequentCategoryIds(rows, "expense", NOW),
  };
};
/** The calendar's rows without what says when they were changed. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value, (key, v) => (key === "updatedAt" || key === "createdAt" ? undefined : v)));

const statsOf = (contributions: InvestmentContribution[]) => {
  const { totalSaved, spentSoFar, remaining, percentageReached, totalDeposited, totalWithdrawn } = computeGoalStats(GOAL, countedContributions(contributions));
  return { totalSaved, spentSoFar: spentSoFar ?? 0, remaining, percentageReached, totalDeposited, totalWithdrawn };
};
/** The same life, had only what was lost ever been paid: the goal pays for that first. */
const onlyLost = (payments: Paid[]) => payments.map((p) => ({ ...p, amount: cents(p.amount - p.back), goal: cents(Math.min(p.goal, p.amount - p.back)), back: 0 }));

const returnedOf = (payments: Paid[]) => Object.fromEntries(payments.map((p) => [p.id, p.back]));

describe("a refund against what the bank really held", () => {
  it.each([["in your own bank", undefined], ["held by a friend", "Nikos"]])("every reading adds up, whichever were taken and whenever it came back: money %s", (_name, holder) => {
    let checked = 0;
    for (const payments of PAYMENTS)
      for (const refundDay of REFUND_DAYS) {
        const { transactions, contributions } = life(payments, holder);
        const refund = refundRecords(GOAL, transactions, { date: refundDay, returned: returnedOf(payments) }, { label: "Back", cardFor, newId, contributions });
        const rows = withRefund(transactions, refund);
        for (const taken of subsets(READINGS.slice(1))) {
          const checkIns: BalanceCheckIn[] = [READINGS[0], ...taken].map((at) => ({ id: at.toISOString(), at: at.toISOString(), amounts: { A: really("A", at, payments, refundDay, holder), B: really("B", at, payments, refundDay, holder) } }) as unknown as BalanceCheckIn);
          const readings = readCheckIns(checkIns, ACCOUNTS, rows);
          expect(readings.slice(1).map((r) => r.unlogged)).toEqual(readings.slice(1).map(() => 0));
          const holds = expectedByAccount(ACCOUNTS, readings.at(-1), rows);
          expect(holds).toEqual({ A: really("A", NOW, payments, refundDay, holder), B: really("B", NOW, payments, refundDay, holder) });
          // Free to spend: what the cards hold less what the goal keeps there, and the same from the balance card's side.
          expect(currentBalance(rows, balanceAnchors(readings, rows).at(-1))).toBe(freeToSpend(holds, rows));
          checked += 1;
        }
      }
    expect(checked).toBe(PAYMENTS.length * REFUND_DAYS.length * 32);
  });

  it("the balances of the months behind stay what they were, and the refund's month gains it", () => {
    const payments: Paid[] = [{ id: "hotel", amount: 180, goal: 180, card: "A", date: day(11, 10), back: 100 }];
    const { transactions, contributions } = life(payments);
    const checkIns = [READINGS[0], READINGS[3]].map((at) => ({ id: at.toISOString(), at: at.toISOString(), amounts: { A: really("A", at, payments, day(12, 10)), B: 500 } }) as unknown as BalanceCheckIn);
    const position = (rows: Transaction[]) => netWorthSeries(rows, [], balanceAnchors(readCheckIns(checkIns, ACCOUNTS, rows), rows), day(10, 1), NOW).map((p) => cents(p.cash + p.saved));
    const rows = withRefund(transactions, refundRecords(GOAL, transactions, { date: day(12, 10), returned: { hotel: 100 } }, { label: "Back", cardFor, newId, contributions }));
    // 2.500 and the salary; 180 gone in November; 100 of it back in December.
    expect(position(transactions)).toEqual([4000, 3820, 3820]);
    expect(position(rows)).toEqual([4000, 3820, 3920]);
  });
});

describe("a refund in the reports", () => {
  it("every one reads as if only what was lost had been paid, and so does the goal", () => {
    for (const payments of PAYMENTS)
      for (const refundDay of REFUND_DAYS) {
        const { transactions, contributions } = life(payments);
        const refund = refundRecords(GOAL, transactions, { date: refundDay, returned: returnedOf(payments) }, { label: "Back", cardFor, newId, contributions });
        const rows = withRefund(transactions, refund);
        const other = life(onlyLost(payments));
        expect(plain(reports(rows))).toEqual(plain(reports(other.transactions)));
        const after = contributionsWithRefund(contributions, refund);
        expect(statsOf(after)).toEqual(statsOf(other.contributions));
        // The goal's records in Transactions hold what its contributions say.
        const stats = computeGoalStats(GOAL, countedContributions(after));
        expect(goalHeldTotal(rows)).toBe(cents(stats.totalSaved));
        expect(goalHolding(stats, rows).inBanksRecorded).toBe(cents(stats.totalSaved));
      }
  });

  it("the card alone shows it: out on the old day, in on the new one", () => {
    const { transactions, contributions } = life([{ id: "hotel", amount: 180, goal: 180, card: "A", date: day(11, 10), back: 100 }]);
    const rows = withRefund(transactions, refundRecords(GOAL, transactions, { date: day(12, 10), returned: { hotel: 100 } }, { label: "Back", cardFor, newId, contributions }));
    const only = (list: Transaction[]) => list.filter((r) => r.refundId).map((r) => [r.refundPart, r.type, r.amount, r.description, r.date.getTime()]);
    expect(only(oneRowPerMove(rows))).toEqual([]);
    expect(only(oneRowPerMove(rows, { onCard: true })).sort()).toEqual([["in", "income", 100, "Back · hotel", day(12, 10).getTime()], ["out", "expense", 100, "hotel", day(11, 10).getTime()]]);
    expect(rows.find((r) => r.id === "hotel")).toMatchObject({ amount: 80, fromGoalAmount: 80, fromGoalId: "g", categoryId: "travel" });
  });
});

describe("the goal that did not happen", () => {
  const latestOf = (rows: Transaction[], payments: Paid[], refundDay: Date) =>
    readCheckIns([READINGS[0], READINGS[4]].map((at) => ({ id: at.toISOString(), at: at.toISOString(), amounts: { A: really("A", at, payments, refundDay), B: really("B", at, payments, refundDay) } }) as unknown as BalanceCheckIn), ACCOUNTS, rows).at(-1);

  it("closed: everything it kept and got back is free, and it is left with nothing", () => {
    for (const payments of PAYMENTS)
      for (const refundDay of REFUND_DAYS) {
        const { transactions, contributions } = life(payments);
        const refund = refundRecords(GOAL, transactions, { date: refundDay, returned: returnedOf(payments) }, { label: "Back", cardFor, newId, contributions });
        const rows = withRefund(transactions, refund);
        const goal = computeGoalStats(GOAL, countedContributions(contributionsWithRefund(contributions, refund)));
        const closing = goalEndRecords(goal, rows, { how: "back", date: day(12, 26) }, WORDS, newId);
        // 800 put in, less what of it was lost for good.
        const lostOfGoal = onlyLost(payments).reduce((sum, p) => sum + p.goal, 0);
        expect(closing.ended.saved).toBe(cents(DEPOSIT - lostOfGoal));
        const closed = [...rows, ...closing.transactions.map(({ id, data }) => ({ ...data, id, createdAt: NOW }) as unknown as Transaction)];
        expect(goalHeldTotal(closed)).toBe(0);
        const latest = latestOf(closed, payments, refundDay);
        const holds = expectedByAccount(ACCOUNTS, latest, closed);
        expect(freeToSpend(holds, closed)).toBe(cents(really("A", NOW, payments, refundDay) + really("B", NOW, payments, refundDay)));
      }
  });

  it("deleted: the cards hold what the bank does, all of it free, and only what was lost is spent", () => {
    for (const payments of PAYMENTS)
      for (const refundDay of REFUND_DAYS) {
        const { transactions } = life(payments);
        const refund = refundRecords(GOAL, transactions, { date: refundDay, returned: returnedOf(payments) }, { label: "Back", cardFor, newId });
        expect(refund.contributionChanges).toEqual([]);
        expect(refund.rows.some((r) => r.data.goalId)).toBe(false);
        const refunded = withRefund(transactions, refund);
        const latest = latestOf(transactions, payments, refundDay);
        const { cards, spendable } = goalDeletion("g", ACCOUNTS, latest, transactions, refunded);
        const holds = { A: really("A", NOW, payments, refundDay), B: really("B", NOW, payments, refundDay) };
        for (const card of cards) expect(card.after).toBe(holds[card.accountId as "A" | "B"]);
        expect(spendable?.after).toBe(cents(holds.A + holds.B));
        const kept = refunded.filter((r) => r.goalId !== "g");
        expect(cents(monthlyFlows(kept, day(9, 1), NOW).reduce((sum, m) => sum + m.expenses, 0))).toBe(cents(payments.reduce((sum, p) => sum + p.amount - p.back, 0)));
        // Nothing of what was given back still names the goal.
        for (const p of payments) if (p.back) expect(kept.find((r) => r.id === p.id)?.fromGoalId).toBeUndefined();
      }
  });
});

describe("what can be given back", () => {
  it("only plain expenses of a goal still open", () => {
    const { transactions } = life([{ id: "hotel", amount: 180, goal: 180, card: "A", date: day(11, 10), back: 0 }]);
    const more = [...transactions, tx("bill", { amount: 10, date: day(11, 1), fromGoalId: "g", billId: "b" }), tx("loan", { amount: 10, date: day(11, 1), fromGoalId: "g", debtPaymentId: "p" }), tx("other", { amount: 10, date: day(11, 1), fromGoalId: "x" })];
    expect(refundable(GOAL as never, more).map((r) => r.id)).toEqual(["hotel"]);
    expect(refundable({ ...GOAL, ended: { how: "spent", on: "2026-12-01", saved: 0, spent: 0, contributionIds: [], transactionIds: [] } } as never, more)).toEqual([]);
  });

  it("never more than was paid, nor back before it was paid", () => {
    const { transactions, contributions } = life([{ id: "hotel", amount: 180, goal: 180, card: "A", date: day(11, 10), back: 0 }]);
    const refund = refundRecords(GOAL, transactions, { date: day(11, 2), returned: { hotel: 500 } }, { label: "Back", cardFor, newId, contributions });
    const back = refund.rows.filter((r) => r.data.refundPart === "in");
    // Into the goal and onto the card, 180 each, on the day the hotel was paid.
    expect(back.map((r) => [r.data.amount, r.data.date.getTime()])).toEqual([[180, day(11, 10).getTime()], [180, day(11, 10).getTime()]]);
    expect(goalHeldTotal(withRefund(transactions, refund))).toBe(800);
  });

  it("a payment of two pots loses from the first and frees from the rest", () => {
    const { transactions, contributions } = life([{ id: "hotel", amount: 180, goal: 100, card: "A", date: day(11, 10), back: 0 }]);
    const w = transactions.find((r) => r.id === "w-hotel")!;
    const c = contributions.find((r) => r.id === "c-hotel")!;
    const rows = withRefund([...transactions, { ...w, id: "w2", amount: 80, accountId: "B" }], refundRecords(GOAL, [...transactions, { ...w, id: "w2", amount: 80, accountId: "B" }], { date: day(12, 1), returned: { hotel: 60 } }, { label: "Back", cardFor, newId, contributions: [...contributions, { ...c, id: "c2", amount: 80 }] }));
    // 120 lost: 100 of the first pot and 20 of the second; 60 back in the goal.
    expect(rows.find((r) => r.id === "w-hotel")?.amount).toBe(100);
    expect(rows.find((r) => r.id === "w2")?.amount).toBe(20);
    expect(rows.find((r) => r.id === "hotel")).toMatchObject({ amount: 120, fromGoalAmount: 120 });
    expect(goalHeldTotal(rows)).toBe(800 - 120);
  });

  it("a pair from before the two named each other is tied for good, and still adds up", () => {
    const { transactions, contributions } = life([{ id: "hotel", amount: 180, goal: 180, card: "A", date: day(11, 10), back: 0 }]);
    const old = transactions.map((r) => {
      const { fromGoalId: _a, fromGoalName: _b, fromGoalAmount: _c, paidExpenseId: _d, ...rest } = r;
      return { ...rest, ...(r.id === "hotel" ? { notes: "Από τον στόχο «Trip»" } : {}) } as Transaction;
    });
    const loose = contributions.map(({ paidExpenseId: _p, ...c }) => c as InvestmentContribution);
    const paired = pairOldGoalSpends(old);
    const refund = refundRecords(GOAL, paired, { date: day(12, 1), returned: { hotel: 100 } }, { label: "Back", cardFor, newId, contributions: loose });
    const rows = withRefund(paired, refund);
    expect(rows.find((r) => r.id === "hotel")).toMatchObject({ amount: 80, fromGoalId: "g", fromGoalAmount: 80 });
    expect(rows.find((r) => r.id === "w-hotel")).toMatchObject({ amount: 80, paidExpenseId: "hotel" });
    expect(rows.some((r) => r.tiedOnRead)).toBe(false);
    expect(statsOf(contributionsWithRefund(loose, refund))).toMatchObject({ totalSaved: 720, spentSoFar: 80 });
    expect(goalHeldTotal(rows)).toBe(720);
    expect(goalExpenses({ id: "g" }, rows).map((r) => r.amount)).toEqual([80]);
  });

  it("the same pair, its words changed before: its contribution names nothing yet, and the goal gets back what was given back", () => {
    const paid: Paid = { id: "hotel", amount: 180, goal: 180, card: "A", date: day(11, 10), back: 0 };
    const { transactions, contributions } = life([paid]);
    const loose = contributions.map(({ paidExpenseId: _p, ...c }) => c as InvestmentContribution);
    // 800 put in, 180 of it paid: 800 − 80 with 100 back, all 800 with 180 back.
    for (const [back, saved, spent] of [[100, 720, 80], [180, 800, 0]]) {
      const refund = refundRecords(GOAL, transactions, { date: day(12, 1), returned: { hotel: back } }, { label: "Back", cardFor, newId, contributions: loose });
      const rows = withRefund(transactions, refund);
      const after = contributionsWithRefund(loose, refund);
      expect(statsOf(after)).toMatchObject({ totalSaved: saved, spentSoFar: spent });
      expect(goalHeldTotal(rows)).toBe(saved);
      // As if only what was lost had ever been paid.
      expect(statsOf(after)).toEqual(statsOf(life(onlyLost([{ ...paid, back }])).contributions));
      // The goal that did not go ahead lets go of all of it.
      expect(goalEndRecords(computeGoalStats(GOAL, countedContributions(after)), rows, { how: "back", date: day(12, 26) }, WORDS, newId).ended.saved).toBe(saved);
    }
  });
});
