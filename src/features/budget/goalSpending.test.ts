import { describe, it, expect } from "vitest";
import { mirrorOf, pairOldGoalSpends, withLessFromGoal } from "./goalSpending";
import { expectedByAccount, goalHeldTotal, readCheckIns, type MoneyAccount } from "../accounts/accountsUtils";
import { FLOW_DEFICIT_ID, FLOW_FROM_GOALS_ID, FLOW_LEFTOVER_ID, moneyFlow, monthlyFlows, savingsRate, spendingWaterfall } from "../analytics/analyticsUtils";
import { periodTotals } from "../analytics/dashboardUtils";
import { calculateMetrics, calculateMoneyLeft, groupByMonth, leftOf } from "../overview/overviewUtils";
import { lineMonthRecords, lineMonthSpend } from "../plannerPage/lineSpending";
import { buildStatement } from "../statement/statementUtils";
import { computeFilterTotals } from "../transactions/filterTotals";
import { buildLedger } from "../transactions/ledger";
import { recordLock } from "../transactions/linkedRecords";
import { transactionMonth } from "../transactions/transactionMonth";
import { oneRowPerMove } from "../transactions/transfers";
import { goalPaid } from "../../shared/utils/moneyModel";
import type { InvestmentContribution, Transaction } from "../../shared/types/IndexTypes";

// December 2026. The salary 1.450. A laptop of 1.000 bought with the goal
// «Laptop», filled over the months before. 820 of everything else, 300 of it
// in the laptop's own category. 120 set aside for another goal.
//
// By hand: 1.450 in, 1.820 out, 1.000 of it the goal's. This month's money
// paid 820 and put 120 aside: 1.450 − 820 − 120 = 510 left.

const DEC = 11;
const at = (d: number, month = DEC) => new Date(2026, month, d, 12);
const tx = (id: string, amount: number, date: Date, extra: Partial<Transaction> = {}): Transaction =>
  ({ id, userId: "u", type: "expense", amount, categoryId: "food", description: id, date, createdAt: date, updatedAt: date, accountId: "eb", ...extra }) as Transaction;
const goalTx = (id: string, amount: number, date: Date, kind: "deposit" | "withdrawal", goal: string, extra: Partial<Transaction> = {}) =>
  tx(id, amount, date, { type: "investment", categoryId: "", isInvestmentTransaction: true, isGoalTransaction: true, goalId: goal.toLowerCase(), goalName: goal, contributionType: kind, ...extra });

const salary = tx("salary", 1450, at(1), { type: "income", categoryId: "salary" });
const food = tx("market", 520, at(5));
const mouse = tx("mouse", 300, at(6), { categoryId: "tech" });
const aside = goalTx("aside", 120, at(7), "deposit", "Trip");
const filled = goalTx("filled", 1000, at(3, 9), "deposit", "Laptop");
const laptop = tx("laptop", 1000, at(10), { categoryId: "tech", fromGoalId: "laptop", fromGoalName: "Laptop", fromGoalAmount: 1000 });
const out = goalTx("out", 1000, at(10), "withdrawal", "Laptop", { paidExpenseId: "laptop" });

const MONTH = [salary, food, mouse, aside, laptop, out];
const from = new Date(2026, DEC, 1);
const to = new Date(2026, DEC, 31, 23, 59, 59);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the month did, asked of every screen's own function. */
function everyScreen(records: Transaction[]) {
  const metrics = calculateMetrics(records);
  const list = computeFilterTotals(records);
  const calendar = transactionMonth(records, from).totals;
  const ledger = buildLedger(records, { from, to, now: to });
  const [flow] = monthlyFlows(records, from, to);
  const statement = buildStatement(records, from, to, (id) => ({ label: id, icon: "" }));
  const pick = (income: number, expenses: number, fromGoals: number, net: number) => [income, expenses, fromGoals, net].map(round2);
  return {
    overview: pick(metrics.totalIncome, metrics.totalExpenses, metrics.fromGoals, metrics.netIncome),
    list: pick(list.earned, list.spent, list.fromGoals, list.net),
    calendar: pick(calendar.earned, calendar.spent, calendar.fromGoals, calendar.net),
    ledger: pick(ledger.in, ledger.out, ledger.fromGoals, ledger.net),
    statistics: pick(flow.income, flow.expenses, flow.fromGoals, flow.net),
    statement: pick(statement.income, statement.expenses, statement.fromGoals, statement.net),
  };
}

/** What is left to spend of the month, asked of every screen that says it. */
function everyLeft(records: Transaction[]) {
  const flow = moneyFlow(records)!;
  const node = (id: string) => flow.nodes.find((n) => n.id === id)?.value ?? 0;
  return {
    overview: round2(calculateMoneyLeft(records)),
    chart: round2(groupByMonth(records).reduce((sum, p) => sum + leftOf(p), 0)),
    waterfall: spendingWaterfall(records).at(-1)!.balance,
    sankey: round2(node(FLOW_LEFTOVER_ID) - node(FLOW_DEFICIT_ID)),
  };
}

const same = <T>(value: T, keys: object) => Object.fromEntries(Object.keys(keys).map((k) => [k, value]));

describe("a laptop a goal paid", () => {
  it("every screen: 1.450 in, 1.820 out, 1.000 from the goal, 630 net", () => {
    const screens = everyScreen(MONTH);
    expect(screens).toEqual(same([1450, 1820, 1000, 630], screens));
    // A second way: the same month had the laptop never been bought.
    const without = everyScreen([salary, food, mouse, aside]);
    expect(without).toEqual(same([1450, 820, 0, 630], without));
  });

  it("every screen that says what is left: 510", () => {
    const left = everyLeft(MONTH);
    expect(left).toEqual(same(1450 - 820 - 120, left));
    const without = everyLeft([salary, food, mouse, aside]);
    expect(left).toEqual(without);
  });

  it("the banks: 1.000 leaves the card once, and what is set aside goes down with it", () => {
    const accounts: MoneyAccount[] = [{ id: "eb", name: "Eurobank", kind: "bank", main: true }];
    const latest = readCheckIns([{ id: "c", at: new Date(2026, DEC, 1, 8).toISOString(), amounts: { eb: 2000 } }], accounts, [filled, ...MONTH]).at(-1)!;
    // 2.000 + 1.450 − 1.820; the 120 stays in the bank, set aside.
    expect(expectedByAccount(accounts, latest, [filled, ...MONTH])).toEqual({ eb: 1630 });
    expect(goalHeldTotal([filled, ...MONTH])).toBe(120);
    // A second way: spendable moved by what the month left. 2.000 − 1.000 held before; 1.630 − 120 after.
    expect(1630 - 120 - (2000 - 1000)).toBe(calculateMoneyLeft(MONTH));
  });

  it("is one row, the expense — and the withdrawal shows again once the expense is gone", () => {
    expect(oneRowPerMove(MONTH).map((t) => t.id)).toEqual(["salary", "market", "mouse", "aside", "laptop"]);
    expect(oneRowPerMove(MONTH.filter((t) => t !== laptop)).map((t) => t.id)).toContain("out");
  });

  it("the expense deleted: its 1.000 is free to spend, and earned nowhere", () => {
    const rest = MONTH.filter((t) => t !== laptop);
    const screens = everyScreen(rest);
    expect(screens).toEqual(same([1450, 820, 0, 630], screens));
    const left = everyLeft(rest);
    expect(left).toEqual(same(510 + 1000, left));
  });

  it("takes nothing of its category's limit: 300 of tech, not 1.300", () => {
    const line = { categoryIds: ["tech", "food"] };
    const spent = lineMonthSpend(line, MONTH, from);
    expect([spent.total, spent.byCategory]).toEqual([
      820,
      [
        { categoryId: "food", amount: 520, count: 1 },
        { categoryId: "tech", amount: 300, count: 1 },
      ],
    ]);
    const rows = [...lineMonthRecords(line, MONTH, from).values()].flat();
    expect(rows.reduce((sum, r) => sum + r.amount, 0)).toBe(spent.total);
  });

  it("its money is locked, its words are not", () => {
    expect(recordLock(laptop, new Map())).toEqual({ kind: "goalPaid", goal: "Laptop", payeeLocked: false });
  });
});

describe("a goal paid part of it", () => {
  // The laptop cost 1.200, the goal had 1.000: 200 came out of the month.
  const dear = { ...laptop, amount: 1200 };
  const records = MONTH.map((t) => (t === laptop ? dear : t));

  it("the month pays the rest, everywhere", () => {
    const screens = everyScreen(records);
    expect(screens).toEqual(same([1450, 2020, 1000, 430], screens));
    const left = everyLeft(records);
    expect(left).toEqual(same(510 - 200, left));
  });

  it("the limit is charged the 200, and the row says 200", () => {
    const line = { categoryIds: ["tech"] };
    expect(lineMonthSpend(line, records, from).total).toBe(500);
    expect(lineMonthRecords(line, records, from).get("tech")!.map((r) => r.amount).sort((a, b) => a - b)).toEqual([200, 300]);
  });
});

describe("money a goal set free", () => {
  // 400 of the goal not needed after all, back to the spendable money.
  const freed = goalTx("freed", 400, at(12), "withdrawal", "Laptop");
  const records = [salary, food, freed];

  it("is income nowhere, and is there to spend everywhere", () => {
    const screens = everyScreen(records);
    expect(screens).toEqual(same([1450, 520, 0, 930], screens));
    const left = everyLeft(records);
    expect(left).toEqual(same(930 + 400, left));
    expect(moneyFlow(records)!.nodes.find((n) => n.id === FLOW_FROM_GOALS_ID)?.value).toBe(400);
  });

  it("is not saving: 1.000 in, 500 out and 2.000 set free is a rate of 50%, as without it", () => {
    const month = [tx("pay", 1000, at(1), { type: "income" }), tx("rent", 500, at(2))];
    const rate = (rows: Transaction[]) => {
      const [m] = monthlyFlows(rows, from, to);
      return [m.kept, savingsRate(m.income, m.kept)];
    };
    // By hand: (1.000 − 500) / 1.000.
    expect(rate([...month, goalTx("free", 2000, at(3), "withdrawal", "Laptop")])).toEqual([500, 50]);
    expect(rate(month)).toEqual([500, 50]);
  });
});

describe("over two months", () => {
  it("the goal filled in October and spent in December: each month by itself, and the two together", () => {
    const flows = monthlyFlows([tx("pay", 1450, at(1, 9), { type: "income" }), filled, ...MONTH], new Date(2026, 9, 1), to);
    expect(flows.map((f) => [f.key, f.net, f.kept])).toEqual([
      ["2026-10", 1450, 450],
      ["2026-11", 0, 0],
      ["2026-12", 630, 510],
    ]);
    const totals = periodTotals(flows);
    expect([totals.income, totals.expenses, totals.fromGoals, totals.net]).toEqual([2900, 1820, 1000, 2080]);
  });
});

describe("pairs written before they named each other", () => {
  const oldOut = goalTx("old-out", 700, at(10), "withdrawal", "Ταξίδι");
  const oldExpense = tx("old-exp", 700, at(10), { description: "Μαρία", notes: "Από τον στόχο «Ταξίδι»" });
  const byId = (list: Transaction[], id: string) => list.find((t) => t.id === id)!;

  it("are tied as they are read — one row, 0 net — and the records given are not touched", () => {
    const read = pairOldGoalSpends([salary, oldOut, oldExpense]);
    expect(byId(read, "old-out").paidExpenseId).toBe("old-exp");
    expect([byId(read, "old-exp").fromGoalName, goalPaid(byId(read, "old-exp"))]).toEqual(["Ταξίδι", 700]);
    expect(oneRowPerMove(read).map((t) => t.id)).toEqual(["salary", "old-exp"]);
    const screens = everyScreen(read);
    expect(screens).toEqual(same([1450, 700, 700, 1450], screens));
    expect([oldOut.paidExpenseId, oldExpense.fromGoalId]).toEqual([undefined, undefined]);
  });

  it("by the goal's name, as closing a goal wrote it", () => {
    const named = tx("named", 700, at(10), { description: "ταξιδι" });
    expect(byId(pairOldGoalSpends([oldOut, named]), "named").fromGoalAmount).toBe(700);
  });

  it("never a stranger: another day, card, amount, or an expense that says nothing of the goal", () => {
    const strangers = [
      { ...oldExpense, id: "day", date: at(11) },
      { ...oldExpense, id: "card", accountId: "rev" },
      { ...oldExpense, id: "less", amount: 699.99 },
      { ...oldExpense, id: "silent", notes: undefined },
    ];
    const read = pairOldGoalSpends([oldOut, ...strangers]);
    expect(read).toEqual([oldOut, ...strangers]);
  });

  it("two withdrawals never share an expense, and one already tied is left alone", () => {
    const second = { ...oldOut, id: "old-out-2" };
    const read = pairOldGoalSpends([oldOut, second, oldExpense]);
    expect(read.filter((t) => t.paidExpenseId === "old-exp")).toHaveLength(1);
    const once = pairOldGoalSpends(read);
    expect(once.filter((t) => t.paidExpenseId === "old-exp")).toHaveLength(1);
    expect(pairOldGoalSpends(MONTH)).toBe(MONTH);
  });
});

describe("the record that goes with a contribution", () => {
  const date = new Date(2026, 9, 5);
  const put = { id: "c", goalId: "g", amount: 100, contributionType: "deposit", date, accountId: "revolut" } as unknown as InvestmentContribution;
  const row = (id: string, more: Partial<Transaction> = {}) => ({ id, goalId: "g", amount: 100, contributionType: "deposit", date, isInvestmentTransaction: true, ...more }) as unknown as Transaction;

  it("of two alike, the one kept where the contribution was, whichever comes first", () => {
    const rows = [row("a", { accountId: "eurobank" }), row("b", { accountId: "revolut" }), row("n", { accountId: "revolut", heldBy: "Nikos" })];
    expect(mirrorOf(put, rows)?.id).toBe("b");
    expect(mirrorOf(put, [...rows].reverse())?.id).toBe("b");
    // An older one, written before cards were kept, still goes with it when it is the only one.
    expect(mirrorOf(put, [row("old")])?.id).toBe("old");
  });
});

describe("withLessFromGoal", () => {
  it("takes a part, and at nothing left is an ordinary expense", () => {
    expect(withLessFromGoal(laptop, 400).fromGoalAmount).toBe(600);
    const plain = withLessFromGoal({ ...laptop, goalPartId: "screen" }, 1000);
    expect(["fromGoalId", "fromGoalName", "fromGoalAmount", "goalPartId"].some((k) => k in plain)).toBe(false);
    expect(goalPaid(plain)).toBe(0);
  });
});
