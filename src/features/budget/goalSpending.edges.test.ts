import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Money a goal spent, at its edges: parts, cents, a year's end, the order things are deleted in, old pairs that look
// alike. Every figure is worked by hand. The deletes run against a small in-memory Firestore.

type Data = Record<string, unknown>;
type Ref = { col: string; id: string };
type Query = { col: string; filters: { field: string; value: unknown }[] };

const fs = vi.hoisted(() => {
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  const table = (col: string) => store.get(col) ?? store.set(col, new Map()).get(col)!;
  let auto = 0;
  const update = (r: { col: string; id: string }, d: Record<string, unknown>) => {
    const now = table(r.col).get(r.id);
    if (!now) throw new Error(`No document to update: ${r.col}/${r.id}`);
    table(r.col).set(r.id, Object.fromEntries(Object.entries({ ...now, ...d }).filter(([, v]) => v !== "DELETE_FIELD")));
  };
  // As the live rules: a delete of a missing document is refused.
  const remove = (r: { col: string; id: string }) => {
    if (!table(r.col).delete(r.id)) throw new Error(`PERMISSION_DENIED: ${r.col}/${r.id}`);
  };
  return { store, table, update, remove, nextId: () => `auto-${++auto}`, readsFail: false };
});

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, col: string) => ({ col }),
  doc: (parent: { col?: string }, col?: string, id?: string): Ref => (col === undefined ? { col: parent.col!, id: fs.nextId() } : { col, id: id! }),
  query: (c: { col: string }, ...filters: Query["filters"]): Query => ({ col: c.col, filters }),
  where: (field: string, _op: string, value: unknown) => ({ field, value }),
  getDocs: async (q: Query) => {
    const docs = [...fs.table(q.col)].filter(([, d]) => q.filters.every((f) => d[f.field] === f.value)).map(([id, d]) => ({ id, ref: { col: q.col, id }, data: () => d }));
    return { docs, size: docs.length };
  },
  getDoc: async (r: Ref) => {
    if (fs.readsFail) throw Object.assign(new Error("unavailable"), { code: "unavailable" });
    return { exists: () => fs.table(r.col).has(r.id), data: () => fs.table(r.col).get(r.id) };
  },
  updateDoc: async (r: Ref, d: Data) => fs.update(r, d),
  deleteDoc: async (r: Ref) => fs.remove(r),
  writeBatch: () => {
    const ops: (() => void)[] = [];
    return {
      set: (r: Ref, d: Data) => ops.push(() => fs.table(r.col).set(r.id, d)),
      update: (r: Ref, d: Data) => ops.push(() => fs.update(r, d)),
      delete: (r: Ref) => ops.push(() => fs.remove(r)),
      commit: async () => ops.forEach((op) => op()),
    };
  },
  serverTimestamp: () => new Date(2026, 11, 20, 12),
  deleteField: () => "DELETE_FIELD",
}));
vi.mock("../../firebase/config", () => ({ db: {} }));
vi.mock("../../firebase/syncList", () => ({ syncedList: async () => [], noteDeleted: async () => {}, noteDeletions: async () => {}, noteRecreated: async () => {}, noteReset: async () => {} }));

import { createContributionWithTransaction, deleteContribution, deleteInvestmentGoal, deleteTransaction, writeGoalMoney, reopenInvestmentGoal, updateTransaction } from "../../firebase/firestore";
import type { InvestmentContribution, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { goalPaid } from "../../shared/utils/moneyModel";
import { goalHeldTotal, realDelta } from "../accounts/accountsUtils";
import { monthlyFlows, spendingWaterfall } from "../analytics/analyticsUtils";
import { detectSalary } from "../incomes/detectSalary";
import { calculateMetrics, calculateMoneyLeft } from "../overview/overviewUtils";
import { lineMonthRecords, lineMonthSpend } from "../plannerPage/lineSpending";
import { buildStatement, monthsRange } from "../statement/statementUtils";
import { computeFilterTotals } from "../transactions/filterTotals";
import { buildLedger } from "../transactions/ledger";
import { transactionMonth } from "../transactions/transactionMonth";
import { oneRowPerMove } from "../transactions/transfers";
import { goalEndRecords } from "./goalEnd";
import { pairOldGoalSpends, tieToWrite } from "./goalSpending";

const DEC = 11;
const at = (d: number, month = DEC, year = 2026) => new Date(year, month, d);
const round2 = (n: number) => Math.round(n * 100) / 100 + 0;
const from = at(1);
const to = new Date(2026, DEC, 31, 23, 59, 59, 999);

const tx = (id: string, amount: number, date: Date, extra: Partial<Transaction> = {}): Transaction =>
  ({ id, userId: "u1", type: "expense", amount, categoryId: "food", description: id, date, createdAt: date, updatedAt: date, accountId: "eb", ...extra }) as Transaction;
const goalTx = (id: string, amount: number, date: Date, kind: "deposit" | "withdrawal", goal = "Laptop", extra: Partial<Transaction> = {}) =>
  tx(id, amount, date, { type: "investment", categoryId: "", description: goal, isInvestmentTransaction: true, isGoalTransaction: true, goalId: goal, goalName: goal, contributionType: kind, ...extra });
const paidBy = (amount: number, goal = "Laptop"): Partial<Transaction> => ({ categoryId: "tech", fromGoalId: goal, fromGoalName: goal, fromGoalAmount: amount });

/** [in, out, from goals, net] of December, by every screen that says it. */
function everyScreen(records: Transaction[]) {
  const m = calculateMetrics(records);
  const l = computeFilterTotals(oneRowPerMove(records));
  const c = transactionMonth(records, from).totals;
  const b = buildLedger(records, { from, to, now: to });
  const [f] = monthlyFlows(records, from, to);
  const s = buildStatement(records, from, to, (id) => ({ label: id, icon: "" }));
  return Object.fromEntries(
    Object.entries({
      overview: [m.totalIncome, m.totalExpenses, m.fromGoals, m.netIncome],
      list: [l.earned, l.spent, l.fromGoals, l.net],
      calendar: [c.earned, c.spent, c.fromGoals, c.net],
      ledger: [b.in, b.out, b.fromGoals, b.net],
      statistics: [f.income, f.expenses, f.fromGoals, f.net],
      statement: [s.income, s.expenses, s.fromGoals, s.net],
    }).map(([k, v]) => [k, v.map(round2)]),
  );
}
const expectScreens = (records: Transaction[], figures: [number, number, number, number]) => {
  const screens = everyScreen(records);
  expect(screens).toEqual(Object.fromEntries(Object.keys(screens).map((k) => [k, figures])));
};
/** What is left to spend, three ways. */
const lefts = (records: Transaction[]) => [round2(calculateMoneyLeft(records)), spendingWaterfall(records).at(-1)!.balance, round2(monthlyFlows(records, from, to)[0].kept)];
const card = (records: Transaction[]) => round2(records.reduce((sum, t) => sum + realDelta(t), 0));

describe("a goal paid part of it, to the cent", () => {
  // In 1.450,10. Out 500,42 (300,17 of it the goal's) + 19,99 = 520,41.
  // Net 1.450,10 − 520,41 + 300,17 = 1.229,86. Off the limit: 500,42 − 300,17 = 200,25.
  const records = [tx("pay", 1450.1, at(1), { type: "income" }), tx("milk", 19.99, at(2)), goalTx("out", 300.17, at(5), "withdrawal", "Laptop", { paidExpenseId: "laptop" }), tx("laptop", 500.42, at(5), paidBy(300.17))];

  it("every screen, and what is left", () => {
    expectScreens(records, [1450.1, 520.41, 300.17, 1229.86]);
    expect(lefts(records)).toEqual([1229.86, 1229.86, 1229.86]);
    // The card: 1.450,10 − 520,41, whatever the goal paid.
    expect(card(records)).toBe(929.69);
  });

  it("the limit is charged 200,25, and moves with the category while the goal's part does not", () => {
    const tech = { categoryIds: ["tech"] };
    expect(lineMonthSpend(tech, records, from)).toEqual({ total: 200.25, byCategory: [{ categoryId: "tech", amount: 200.25, count: 1 }] });
    expect(lineMonthRecords(tech, records, from).get("tech")!.map((r) => r.amount)).toEqual([200.25]);
    const moved = records.map((t) => (t.id === "laptop" ? { ...t, categoryId: "gifts" } : t));
    expect([lineMonthSpend(tech, moved, from).total, lineMonthSpend({ categoryIds: ["gifts"] }, moved, from).total]).toEqual([0, 200.25]);
    expectScreens(moved, [1450.1, 520.41, 300.17, 1229.86]);
  });

  it("one half of the pair alone never counts as money in", () => {
    // The expense alone: 500,42 out, 300,17 the goal's, −200,25. The withdrawal alone: nothing in or out.
    expectScreens(records.slice(3), [0, 500.42, 300.17, -200.25]);
    expectScreens(records.slice(2, 3), [0, 0, 0, 0]);
    expect(oneRowPerMove(records.slice(2, 3)).map((t) => t.id)).toEqual(["out"]);
  });
});

describe("over the year's end", () => {
  // Set aside on 31/12, spent on 1/1: each year is asked by itself.
  const records = [tx("pay", 1000, at(31), { type: "income" }), goalTx("in", 400, at(31), "deposit"), goalTx("out", 400, at(1, 0, 2027), "withdrawal", "Laptop", { paidExpenseId: "laptop" }), tx("laptop", 400, at(1, 0, 2027), paidBy(400))];

  it("December keeps 600 of 1.000; January spends 400 and is at 0", () => {
    const flows = monthlyFlows(records, at(1), at(31, 0, 2027));
    expect(flows.map((f) => [f.key, f.income, f.expenses, f.fromGoals, f.net, f.kept])).toEqual([
      ["2026-12", 1000, 0, 0, 1000, 600],
      ["2027-01", 0, 400, 400, 0, 0],
    ]);
    const year = (y: number) => buildStatement(records, monthsRange(y, 0, 11).from, monthsRange(y, 0, 11).to, (id) => ({ label: id, icon: "" }));
    expect([year(2026).net, year(2027).net, year(2027).expenses]).toEqual([1000, 0, 400]);
    expect(lineMonthSpend({ categoryIds: ["tech"] }, records, at(1, 0, 2027)).total).toBe(0);
  });
});

describe("a goal emptied every month is not a salary", () => {
  it("the pay of 1.450 is found, not the 2.000 out of the goal", () => {
    const months = [9, 10, 11].flatMap((m) => [tx(`pay${m}`, 1450, at(1, m), { type: "income" }), goalTx(`out${m}`, 2000, at(2, m), "withdrawal")]);
    expect(detectSalary(months, at(20))).toMatchObject({ amount: 1450, occurrences: 3 });
  });
});

describe("against the store", () => {
  const put = (t: Transaction) => {
    const { id, ...data } = t;
    fs.table("transactions").set(id, data as unknown as Data);
  };
  const records = () => [...fs.table("transactions")].map(([id, d]) => ({ id, ...d }) as unknown as Transaction);
  const one = (id: string) => records().find((t) => t.id === id)!;
  const contribution = (id: string, amount: number, date: Date, contributionType: "deposit" | "withdrawal") => {
    const c = { id, userId: "u1", goalId: "Laptop", amount, contributionType, date } as InvestmentContribution;
    fs.table("investmentContributions").set(id, { ...c });
    return c;
  };
  /** 1.000 set aside in November, 600,60 of it spent on 10/12 on a thing of 700. */
  const spend = async () => {
    put(goalTx("in", 1000, at(3, 10), "deposit"));
    contribution("c-in", 1000, at(3, 10), "deposit");
    const mirror = goalTx("out", 600.6, at(10), "withdrawal", "Laptop", { paidExpenseId: "laptop" });
    const expense = tx("laptop", 700, at(10), paidBy(600.6));
    await createContributionWithTransaction("u1", { goalId: "Laptop", amount: 600.6, contributionType: "withdrawal", date: at(10) }, mirror, { contributionId: "c-out", transactionId: "out", expenseId: "laptop" }, expense);
    return { id: "c-out", userId: "u1", goalId: "Laptop", amount: 600.6, contributionType: "withdrawal", date: at(10) } as InvestmentContribution;
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, DEC, 24, 12));
    fs.store.clear();
    fs.readsFail = false;
    fs.table("investmentGoals").set("Laptop", { userId: "u1", name: "Laptop" });
  });
  afterEach(() => vi.useRealTimers());

  it("the expense deleted, then the withdrawal — or the other way — ends in the same place", async () => {
    const out = await spend();
    // Held 1.000 − 600,60; the card down 700.
    expect([goalHeldTotal(records()), card(records())]).toEqual([399.4, -700]);
    await deleteTransaction("u1", "laptop");
    // The 600,60 is free: still out of the goal, back on no card, earned nowhere.
    expect([goalHeldTotal(records()), card(records())]).toEqual([399.4, 0]);
    expectScreens(records(), [0, 0, 0, 0]);
    await deleteContribution("u1", out);
    const first = records();

    fs.store.clear();
    fs.table("investmentGoals").set("Laptop", { userId: "u1", name: "Laptop" });
    const again = await spend();
    await deleteContribution("u1", again);
    // Back in the goal; the 700 all yours now.
    expect([goalHeldTotal(records()), card(records()), goalPaid(one("laptop"))]).toEqual([1000, -700, 0]);
    expectScreens(records().filter((t) => t.id !== "in"), [0, 700, 0, -700]);
    await deleteTransaction("u1", "laptop");
    expect(records()).toEqual(first);
    expect(first.map((t) => t.id)).toEqual(["in"]);
  });

  it("several withdrawals on one expense: one row, and each deleted takes only its own part", async () => {
    // 200,10 + 100,05 + 49,90 = 350,05 of 400. Yours: 49,95.
    const parts = [200.1, 100.05, 49.9];
    const all = parts.map((amount, i) => {
      put(goalTx(`out${i}`, amount, at(10), "withdrawal", "Laptop", { paidExpenseId: "laptop" }));
      return contribution(`c${i}`, amount, at(10), "withdrawal");
    });
    put(tx("laptop", 400, at(10), paidBy(350.05)));
    expect(oneRowPerMove(records()).map((t) => t.id)).toEqual(["laptop"]);
    expectScreens(records(), [0, 400, 350.05, -49.95]);
    expect(card(records())).toBe(-400);

    await deleteContribution("u1", all[1]);
    // 350,05 − 100,05 = 250; the month pays 150.
    expectScreens(records(), [0, 400, 250, -150]);
    await deleteContribution("u1", all[0]);
    await deleteContribution("u1", all[2]);
    expect("fromGoalId" in one("laptop")).toBe(false);
    expectScreens(records(), [0, 400, 0, -400]);
  });

  it("the goal deleted: what it paid is yours, and nothing stays set aside", async () => {
    await spend();
    await deleteInvestmentGoal("u1", "Laptop");
    expect(records().map((t) => t.id)).toEqual(["laptop"]);
    expect([goalHeldTotal(records()), card(records())]).toEqual([0, -700]);
    expectScreens(records(), [0, 700, 0, -700]);
  });

  it("the goal ended, some of it with a friend: every cent out once, nothing left set aside — and opened again, all as before", async () => {
    // 3 × 333,33 = 999,99; 250,25 of it had been handed to Maria. In the bank 749,74.
    const saved = [goalTx("d1", 333.33, at(1, 9), "deposit"), goalTx("d2", 333.33, at(1, 10), "deposit"), goalTx("d3", 83.08, at(2), "deposit"), goalTx("d4", 250.25, at(3), "deposit", "Laptop", { heldBy: "Maria" })];
    saved.forEach((t) => (put(t), contribution(`c-${t.id}`, t.amount, t.date as unknown as Date, "deposit")));
    const goal = { id: "Laptop", name: "Laptop", totalSaved: 999.99 } as InvestmentGoalWithStats;
    let n = 0;
    const goalsBefore = fs.table("investmentGoals").size;
    const end = goalEndRecords(goal, records(), { how: "spent", date: at(20), amount: 999.99, accountId: "eb", categoryId: "tech" }, { spent: "s", back: "b", fromGoal: "n" }, () => `close-${++n}`);
    await writeGoalMoney("u1", "Laptop", end);

    // The goal stays, with its whole history: four deposits and what took them out.
    expect(fs.table("investmentGoals").size).toBe(goalsBefore);
    expect(fs.table("investmentContributions").size).toBe(saved.length + end.contributions.length);
    const spent = records().filter((t) => t.date === undefined || !saved.some((s) => s.id === t.id));
    expectScreens(spent, [0, 999.99, 999.99, 0]);
    expect(oneRowPerMove(spent).map((t) => t.amount).sort((a, b) => a - b)).toEqual([250.25, 749.74]);
    // The card: 250,25 when handed over, 749,74 now.
    expect([goalHeldTotal(records()), card(records())]).toEqual([0, -999.99]);
    expect(lineMonthSpend({ categoryIds: ["tech"] }, records(), from).total).toBe(0);

    await reopenInvestmentGoal("u1", "Laptop", end.ended);
    expect(records().map((t) => t.id).sort()).toEqual(["d1", "d2", "d3", "d4"]);
    expect([...fs.table("investmentContributions").keys()].sort()).toEqual(["c-d1", "c-d2", "c-d3", "c-d4"]);
    expect([goalHeldTotal(records()), card(records())]).toEqual([749.74, -250.25]);
  });

  it("the category changed after: only the category changes", async () => {
    await spend();
    await updateTransaction("laptop", { amount: 700, type: "expense", categoryId: "gifts", description: "laptop", notes: null, accountId: "eb" });
    expect(one("laptop")).toMatchObject({ ...paidBy(600.6), categoryId: "gifts" });
    expect(lineMonthSpend({ categoryIds: ["gifts"] }, records(), from).total).toBe(99.4);
  });

  it("the expense could not be read: it never goes on saying a goal paid it, with the withdrawal gone", async () => {
    const out = await spend();
    fs.readsFail = true;
    await deleteContribution("u1", out).catch(() => {});
    // Either nothing was deleted or both were put right.
    expect(goalPaid(one("laptop"))).toBe(records().some((t) => t.id === "out") ? 600.6 : 0);
  });

  it("two withdrawals alike on one day, one spent and one set free: deleting the free one leaves the spent one tied", async () => {
    // 100 spent on a thing of 100, and 100 more set free. The free one put back in the goal:
    // the month is −100 + 100 from the goal = 0, as before.
    put(goalTx("spent", 100, at(10), "withdrawal", "Laptop", { paidExpenseId: "thing" }));
    put(tx("thing", 100, at(10), paidBy(100)));
    put(goalTx("free", 100, at(10), "withdrawal"));
    contribution("c-spent", 100, at(10), "withdrawal");
    const free = contribution("c-free", 100, at(10), "withdrawal");
    expectScreens(records(), [0, 100, 100, 0]);
    await deleteContribution("u1", free);
    expectScreens(records(), [0, 100, 100, 0]);
  });

  it("an old pair whose note was changed since is still one the goal paid", async () => {
    put(goalTx("old-out", 700, at(10), "withdrawal", "Ταξίδι"));
    put(tx("old-exp", 700, at(10), { description: "Μαρία", notes: "Από τον στόχο «Ταξίδι»" }));
    expectScreens(pairOldGoalSpends(records()), [0, 700, 700, 0]);
    // The form lets the words change (`recordLock`: goalPaid), and writes just those.
    await updateTransaction("old-exp", { amount: 700, type: "expense", categoryId: "food", description: "Μαρία", notes: "Ξενοδοχείο", accountId: "eb" }, undefined, tieToWrite(pairOldGoalSpends(records()), "old-exp"));
    expect([one("old-out").paidExpenseId, one("old-exp").fromGoalAmount, "tiedOnRead" in one("old-exp")]).toEqual(["old-exp", 700, false]);
    expectScreens(pairOldGoalSpends(records()), [0, 700, 700, 0]);
  });
});

describe("old pairs that look alike", () => {
  const note = (goal: string) => `Από τον στόχο «${goal}»`;
  const byId = (list: Transaction[], id: string) => list.find((t) => t.id === id)!;

  it("two equal spends on one day: each withdrawal its own expense", () => {
    const outs = [goalTx("o1", 50.5, at(10), "withdrawal"), goalTx("o2", 50.5, at(10), "withdrawal")];
    const spent = [tx("e1", 50.5, at(10), { notes: note("Laptop") }), tx("e2", 50.5, at(10), { notes: note("Laptop") })];
    const read = pairOldGoalSpends([...outs, ...spent]);
    expect(new Set(outs.map((o) => byId(read, o.id).paidExpenseId))).toEqual(new Set(["e1", "e2"]));
    // 101 out, 101 from the goal.
    expectScreens(read, [0, 101, 101, 0]);
  });

  it("an unrelated expense of the same day and amount is left alone, whichever comes first", () => {
    const out = goalTx("o", 60, at(10), "withdrawal");
    const own = tx("own", 60, at(10), { notes: note("Laptop") });
    const stranger = tx("stranger", 60, at(10), { description: "Shoes" });
    for (const list of [[out, stranger, own], [own, out, stranger], [stranger, own, out]]) {
      const read = pairOldGoalSpends(list);
      expect([byId(read, "o").paidExpenseId, byId(read, "stranger").fromGoalId]).toEqual(["own", undefined]);
      // 120 out, 60 of it the goal's.
      expectScreens(read, [0, 120, 60, -60]);
    }
  });

  it("an expense whose note names one goal is not given to another whose name is its payee", () => {
    // «Trip» paid 80 to a shop called «Laptop»; «Laptop» the goal only set 80 free.
    const free = goalTx("free", 80, at(10), "withdrawal", "Laptop");
    const trip = goalTx("trip", 80, at(10), "withdrawal", "Trip");
    const expense = tx("exp", 80, at(10), { description: "Laptop", notes: note("Trip") });
    const read = pairOldGoalSpends([free, trip, expense]);
    expect([byId(read, "exp").fromGoalName, byId(read, "trip").paidExpenseId, byId(read, "free").paidExpenseId]).toEqual(["Trip", "exp", undefined]);
  });

  it("what a friend paid of the goal is not tied to money the goal set free that day", () => {
    // As `coveredFundingVars` writes it: the goal's name, no card. Nobody has cards here.
    const free = goalTx("free", 550, at(10), "withdrawal", "Trip", { accountId: undefined });
    const covered = tx("covered", 550, at(10), { description: "Trip", notes: "Πλήρωσε: Νίκος", accountId: undefined });
    // 550 spent and owed to Nikos, none of it from the goal.
    expectScreens(pairOldGoalSpends([free, covered]), [0, 550, 0, -550]);
  });

  it("a goal closed when only part of it had records: that part is the goal's", () => {
    // An old close of 800, 300 of it on record: a withdrawal of 300 and an expense of 800, one day, one card, the goal's own
    // note. It says 300 from the goal: −800 + 300.
    const closed = [goalTx("o", 300, at(10), "withdrawal"), tx("e", 800, at(10), { description: "Laptop", notes: note("Laptop") })];
    let n = 0;
    const today = goalEndRecords({ id: "Laptop", name: "Laptop", totalSaved: 800 } as InvestmentGoalWithStats, [goalTx("d", 300, at(1), "deposit")], { how: "spent", date: at(10), amount: 800, accountId: "eb", categoryId: "food" }, { spent: "s", back: "b", fromGoal: note("Laptop") }, () => `n${++n}`);
    expectScreens(today.transactions.map((r) => ({ ...r.data, id: r.id, userId: "u1", createdAt: at(10), updatedAt: at(10) }) as Transaction), [0, 800, 300, -500]);
    expectScreens(pairOldGoalSpends(closed), [0, 800, 300, -500]);
  });

  it("four hundred records on few days, cards and amounts: the same pairs as looking at every expense for every withdrawal", () => {
    let seed = 11;
    const pick = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const goals = ["Laptop", "Trip"];
    const list = Array.from({ length: 400 }, (_, i) => {
      const goal = goals[pick(2)];
      const [amount, date, accountId] = [[50, 80][pick(2)], at(1 + pick(6)), ["eb", "nbg", undefined][pick(3)]];
      return pick(4) === 0
        ? goalTx(`o${i}`, amount, date, "withdrawal", goal, { accountId })
        : tx(`e${i}`, amount, date, { accountId, ...[{ notes: note(goal) }, { description: goal }, { notes: "other" }][pick(3)] });
    });

    // Worked out the long way: surest tie first, over every withdrawal, the first free expense of the list.
    const pairs = new Map<string, string>();
    const rules = [
      (e: Transaction, o: Transaction) => e.amount === o.amount && e.notes === note(o.goalName!),
      (e: Transaction, o: Transaction) => e.amount === o.amount && !e.notes && e.description === o.goalName,
      (e: Transaction, o: Transaction) => e.amount > o.amount && e.notes === note(o.goalName!),
    ];
    for (const rule of rules)
      for (const o of list.filter((r) => r.id.startsWith("o") && !pairs.has(r.id))) {
        const taken = new Set(pairs.values());
        const e = list.find((r) => r.id.startsWith("e") && !taken.has(r.id) && (r.date as Date).getTime() === (o.date as Date).getTime() && r.accountId === o.accountId && rule(r, o));
        if (e) pairs.set(o.id, e.id);
      }
    const read = pairOldGoalSpends(list);
    expect(pairs.size).toBeGreaterThan(40);
    expect(new Map(read.filter((r) => r.paidExpenseId).map((r) => [r.id, r.paidExpenseId]))).toEqual(pairs);
    expect(read.filter((r) => r.fromGoalId).map((r) => r.id).sort()).toEqual([...pairs.values()].sort());
  });
});
