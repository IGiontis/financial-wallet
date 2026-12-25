import { describe, it, expect } from "vitest";
import { buildLedger, ledgerCourse, LEDGER_SIDES } from "./ledger";
import type { Transaction } from "../../shared/types/IndexTypes";

// October 2026, read on the 14th. Every figure worked out by hand first, then
// a second way: the running net's last value against the net, the days
// against the totals.

const at = (day: number, h: number, m = 0, month = 9) => new Date(2026, month, day, h, m);
let n = 0;
const tx = (extra: Partial<Transaction> & { amount: number; date: Date; createdAt: Date }): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", categoryId: "food", description: "", updatedAt: extra.createdAt, ...extra }) as Transaction;

const RECORDS = [
  tx({ type: "income", categoryId: "salary", amount: 1450, description: "Μισθός", date: at(1, 0), createdAt: at(1, 9) }),
  tx({ amount: 50, description: "Σούπερ μάρκετ", accountId: "rev", date: at(1, 0), createdAt: at(1, 18) }),
  // On the 3rd: the rent written at 07:00, the coffee at 08:00 — the date's own hours say otherwise.
  tx({ categoryId: "coffee", amount: 3.5, description: "Καφές", date: at(3, 3), createdAt: at(3, 8) }),
  tx({ categoryId: "rent", amount: 400, description: "Ενοίκιο", date: at(3, 21), createdAt: at(3, 7) }),
  // Moves between pockets: a transfer (two halves, one row), a goal deposit, a loan received.
  tx({ amount: 200, description: "Revolut → Eurobank", transferId: "x", transferPart: "out", date: at(5, 0), createdAt: at(5, 10) }),
  tx({ type: "income", amount: 200, description: "Revolut → Eurobank", transferId: "x", transferPart: "in", date: at(5, 0), createdAt: at(5, 10) }),
  tx({ type: "investment", amount: 100, description: "Στόχος", isGoalTransaction: true, isInvestmentTransaction: true, contributionType: "deposit", date: at(6, 0), createdAt: at(6, 10) }),
  // Money back out of a goal was earned before it went in: a move too.
  tx({ type: "investment", amount: 30, description: "Από στόχο", isGoalTransaction: true, isInvestmentTransaction: true, contributionType: "withdrawal", date: at(7, 0), createdAt: at(7, 10) }),
  tx({ type: "income", amount: 500, description: "Δάνειο", debtId: "d", debtPart: "loan", date: at(8, 0), createdAt: at(8, 10) }),
  // September: outside.
  tx({ amount: 10, description: "Σεπτέμβρης", date: at(30, 0, 0, 8), createdAt: at(30, 9, 0, 8) }),
];

const OCT = { from: new Date(2026, 9, 1), to: new Date(2026, 9, 31), now: at(14, 12) };

describe("the ledger of a month", () => {
  const ledger = buildLedger(RECORDS, OCT);

  it("counts in 1.450 and out 453,50 — moves between pockets listed, not counted", () => {
    // In: the salary alone. Out: 50 + 3,50 + 400.
    expect([ledger.in, ledger.out, ledger.net]).toEqual([1450, 453.5, 996.5]);
    expect(1450 - (50 + 3.5 + 400)).toBe(996.5);
    // Eight rows: the transfer is one, September is out.
    expect(ledger.count).toBe(8);
    // A second way: the days add up to the same totals.
    expect(ledger.days.reduce((s, d) => s + d.in, 0)).toBe(1450);
    expect(ledger.days.reduce((s, d) => s + d.out, 0)).toBe(453.5);
  });

  it("runs the net record by record, in the order they were written, and ends on the net", () => {
    const oldestFirst = [...ledger.days].reverse().flatMap((d) => [...d.rows].reverse());
    expect(oldestFirst.map((r) => [r.tx.description, r.running])).toEqual([
      ["Μισθός", 1450],
      ["Σούπερ μάρκετ", 1400],
      ["Ενοίκιο", 1000],
      ["Καφές", 996.5],
      ["Revolut → Eurobank", 996.5],
      ["Στόχος", 996.5],
      ["Από στόχο", 996.5],
      ["Δάνειο", 996.5],
    ]);
    expect(oldestFirst.at(-1)!.running).toBe(ledger.net);
  });

  it("lists each day newest first, by when it was written — not by the date's own hour", () => {
    const third = ledger.days.find((d) => d.date.getDate() === 3)!;
    expect(third.rows.map((r) => r.tx.description)).toEqual(["Καφές", "Ενοίκιο"]);
    expect([third.in, third.out]).toEqual([0, 403.5]);
    expect(ledger.days[0].date.getDate()).toBe(8);
  });

  it("spends 453,50 over the 14 days begun: 32,39 a day", () => {
    expect(ledger.perDay).toBe(32.39);
    expect(Math.round((453.5 / 14) * 100) / 100).toBe(32.39);
  });

  it("splits the spending by category, largest first, the shares making the whole", () => {
    expect(ledger.spending.map((c) => [c.categoryId, c.amount])).toEqual([
      ["rent", 400],
      ["food", 50],
      ["coffee", 3.5],
    ]);
    expect(ledger.spending.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 10);
    expect(ledger.earning.map((c) => c.categoryId)).toEqual(["salary"]);
  });

  it("keeps each category's records — only the counted ones, newest first, adding up to its figure", () => {
    // «food» out is the supermarket alone: the transfer and the goal deposit carry the same category but are moves.
    const food = ledger.spending.find((c) => c.categoryId === "food")!;
    expect(food.rows.map((r) => r.tx.description)).toEqual(["Σούπερ μάρκετ"]);
    // Nothing came in under «food»: the 30 back from the goal is a move.
    expect(ledger.earning.find((c) => c.categoryId === "food")).toBeUndefined();
    // A second way: every category's rows sum to its amount and number its count, and the side's rows to its total.
    for (const c of [...ledger.spending, ...ledger.earning]) {
      expect(c.rows.reduce((s, r) => s + r.amount, 0)).toBeCloseTo(c.amount, 10);
      expect(c.rows).toHaveLength(c.count);
    }
    expect(ledger.spending.flatMap((c) => c.rows).reduce((s, r) => s + r.amount, 0)).toBe(ledger.out);
    // Newest first: two coffees a day apart list the later one on top.
    const two = buildLedger(
      [tx({ categoryId: "coffee", amount: 2, description: "first", date: at(2, 9), createdAt: at(2, 9) }), tx({ categoryId: "coffee", amount: 3, description: "second", date: at(4, 9), createdAt: at(4, 9) })],
      OCT,
    );
    expect(two.spending[0].rows.map((r) => r.tx.description)).toEqual(["second", "first"]);
  });
});

describe("narrowing it", () => {
  it("to money in, money out, or the moves", () => {
    expect(buildLedger(RECORDS, { ...OCT, kinds: ["in"] }).count).toBe(1);
    expect(buildLedger(RECORDS, { ...OCT, kinds: ["out"] }).count).toBe(3);
    const moves = buildLedger(RECORDS, { ...OCT, kinds: ["moves"] });
    expect(moves.days.flatMap((d) => d.rows.map((r) => r.tx.description)).sort()).toEqual(["Revolut → Eurobank", "Δάνειο", "Στόχος", "Από στόχο"].sort());
    expect([moves.in, moves.out]).toEqual([0, 0]);
  });

  it("to two kinds at once — each pair is the two singles together, and its totals theirs", () => {
    const single = Object.fromEntries(LEDGER_SIDES.map((side) => [side, buildLedger(RECORDS, { ...OCT, kinds: [side] })]));
    // The three kinds split the month with nothing left over and nothing twice.
    expect(single.in.count + single.out.count + single.moves.count).toBe(buildLedger(RECORDS, OCT).count);

    const inOut = buildLedger(RECORDS, { ...OCT, kinds: ["in", "out"] });
    expect(inOut.count).toBe(4);
    // Without the moves the in, out and net are the whole month's: moves count in neither.
    expect([inOut.in, inOut.out, inOut.net]).toEqual([1450, 453.5, 996.5]);

    const inMoves = buildLedger(RECORDS, { ...OCT, kinds: ["in", "moves"] });
    expect(inMoves.count).toBe(single.in.count + single.moves.count);
    expect([inMoves.in, inMoves.out]).toEqual([1450, 0]);
    expect(inMoves.days.flatMap((d) => d.rows.map((r) => r.tx.description)).sort()).toEqual(["Μισθός", "Από στόχο", "Revolut → Eurobank", "Στόχος", "Δάνειο"].sort());

    const outMoves = buildLedger(RECORDS, { ...OCT, kinds: ["out", "moves"] });
    expect(outMoves.count).toBe(7);
    expect([outMoves.in, outMoves.out, outMoves.net]).toEqual([0, 453.5, -453.5]);
    // A second way: the running net ends on the net, and the spending list on the out.
    expect([...outMoves.days].reverse().flatMap((d) => [...d.rows].reverse()).at(-1)!.running).toBe(outMoves.net);
    expect(outMoves.spending.reduce((s, c) => s + c.amount, 0)).toBe(outMoves.out);
    expect(outMoves.earning).toEqual([]);

    // All three named is the same as none named.
    expect(buildLedger(RECORDS, { ...OCT, kinds: ["moves", "in", "out"] })).toEqual(buildLedger(RECORDS, OCT));
  });

  it("to one card, and to a word", () => {
    const rev = buildLedger(RECORDS, { ...OCT, account: "rev", accountOf: (t) => t.accountId ?? "main" });
    expect(rev.days.flatMap((d) => d.rows.map((r) => r.tx.description))).toEqual(["Σούπερ μάρκετ"]);
    expect(buildLedger(RECORDS, { ...OCT, query: "καφ" }).out).toBe(3.5);
  });

  it("a transfer to each of its two cards: minus on the one it left, plus on the one it reached, once on all", () => {
    const pair = { amount: 200, description: "Revolut → Cash", transferId: "y", date: at(5, 0), createdAt: at(5, 10) };
    const halves = [tx({ ...pair, transferPart: "out", accountId: "rev" }), tx({ ...pair, type: "income", transferPart: "in", accountId: "cash" })];
    const of = (account?: string) => buildLedger(halves, { ...OCT, account, accountOf: (t) => t.accountId }).days.flatMap((d) => d.rows.map((r) => r.sign * r.amount));
    expect(of("rev")).toEqual([-200]);
    expect(of("cash")).toEqual([200]);
    expect(of()).toEqual([-200]);
    const cash = buildLedger(halves, { ...OCT, account: "cash", accountOf: (t) => t.accountId });
    expect([cash.in, cash.out, cash.net]).toEqual([0, 0, 0]);
  });

  it("to one category — its rows, and the out they add up to", () => {
    const food = buildLedger(RECORDS, { ...OCT, categories: ["food"] });
    const rows = food.days.flatMap((d) => d.rows);
    expect(rows.every((r) => r.tx.categoryId === "food")).toBe(true);
    // A second way: the counted rows of the category, added up by hand — the supermarket's 50, nothing of September's.
    expect(food.out).toBe(Math.round(rows.filter((r) => r.counted && r.sign < 0).reduce((sum, r) => sum + r.amount, 0) * 100) / 100);
    expect(buildLedger(RECORDS, { ...OCT, categories: ["rent"] }).out).toBe(400);
    expect(buildLedger(RECORDS, { ...OCT, categories: ["rent"], kinds: ["in"] }).count).toBe(0);
  });

  it("to a name that is both an income and an expense category: both, in and out", () => {
    const both = buildLedger(RECORDS, { ...OCT, categories: ["salary", "rent"] });
    expect([both.in, both.out]).toEqual([1450, 400]);
    // A second way: the two on their own add up to the pair.
    expect(buildLedger(RECORDS, { ...OCT, categories: ["salary"] }).count + buildLedger(RECORDS, { ...OCT, categories: ["rent"] }).count).toBe(both.count);
  });
});

describe("how a side built up over the stretch", () => {
  const ledger = buildLedger(RECORDS, OCT);

  it("climbs day by day to the month's out, and stops at today", () => {
    const course = ledgerCourse(ledger.days, { ...OCT, by: "day", side: "out" });
    // October has 31 days; the 14th is today, so 14 of them have begun.
    expect(course.slots).toBe(31);
    expect(course.values).toHaveLength(14);
    // By hand: 50 on the 1st, then the coffee 3,50 and the rent 400 on the 3rd; nothing after.
    expect(course.values.slice(0, 4)).toEqual([50, 50, 453.5, 453.5]);
    // Its end is the out the heading shows, and the out its categories add up to.
    expect(course.values.at(-1)).toBe(ledger.out);
    expect(course.values.at(-1)).toBe(ledger.spending.reduce((sum, c) => sum + c.amount, 0));
  });

  it("does the same for what came in", () => {
    const course = ledgerCourse(ledger.days, { ...OCT, by: "day", side: "in" });
    // The salary on the 1st; neither the 30 back from the goal on the 7th nor the loan is income.
    expect(course.values[0]).toBe(1450);
    expect(course.values[6]).toBe(1450);
    expect(course.values.at(-1)).toBe(ledger.in);
  });

  it("draws a past month whole", () => {
    const course = ledgerCourse(ledger.days, { ...OCT, now: new Date(2026, 11, 2), by: "day", side: "out" });
    expect([course.slots, course.values.length, course.values.at(-1)]).toEqual([31, 31, 453.5]);
  });

  it("goes month by month over a year, up to the month that has begun", () => {
    const year = { from: new Date(2026, 0, 1), to: new Date(2026, 11, 31), now: at(14, 12) };
    const yearLedger = buildLedger(RECORDS, year);
    const course = ledgerCourse(yearLedger.days, { ...year, by: "month", side: "out" });
    expect(course.slots).toBe(12);
    expect(course.values).toHaveLength(10);
    // September's 10, then October's 453,50 on top.
    expect(course.values.slice(7)).toEqual([0, 10, 463.5]);
    expect(course.values.at(-1)).toBe(yearLedger.out);
  });
});
