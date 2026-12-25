import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A card that kept goals' money is deleted, and each goal is told where its
// money is now. The real writer on the demo's in-memory Firestore, which refuses
// to change a missing document. Every figure is worked by hand beside it, then
// reached a second way: from the cards one by one, and from the money to spend.

vi.mock("../../demo/demoMode", async (importOriginal) => ({ ...(await importOriginal<object>()), isDemo: () => true }));
vi.mock("../../firebase/config", () => ({ db: {} }));

import { memoryCollection, MemoryWriteBatch, resetMemoryFirestore } from "../../demo/memoryFirestore";
import { placeGoalMoney } from "../../firebase/firestore";
import type { InvestmentContribution, InvestmentGoal, InvestmentGoalWithStats, Transaction } from "../../shared/types/IndexTypes";
import { currentBalance } from "../../shared/utils/balance";
import { accountsWithout, balanceAnchors, expectedByAccount, freeByAccount, goalHeldByAccount, projectedTotal, readCheckIns, withoutAccount, type BalanceCheckIn, type MoneyAccount } from "../accounts/accountsUtils";
import { monthlyFlows } from "../analytics/analyticsUtils";
import { calculateMetrics } from "../overview/overviewUtils";
import { buildLedger } from "../transactions/ledger";
import { cardsAfter, goalsKeptIn, GONE, keepsGoalMoney, placeGoals, withPlaced, type GoalPlaces } from "./goalPlacing";
import { pairOldGoalSpends } from "./goalSpending";
import { computeGoalStats } from "./investmentsUtils";

const U = "u1";
const ALPHA: MoneyAccount = { id: "alpha", name: "Alpha", kind: "bank", main: true };
const CASH: MoneyAccount = { id: "cash", name: "Cash", kind: "cash" };
const VIVA: MoneyAccount = { id: "viva", name: "Viva", kind: "bank" };
const CARDS = [ALPHA, CASH, VIVA];
const READ: BalanceCheckIn = { id: "r", at: new Date(2026, 11, 30, 20).toISOString(), amounts: { alpha: 500, cash: 300, viva: 396.25 } };
const DEC = new Date(2026, 11, 10, 12);
const jan = (d: number) => new Date(2027, 0, d, 9);

type Row = Record<string, unknown>;
let seed: Record<string, Record<string, Row>>;
const put = (name: string, id: string, row: Row) => void ((seed[name] ??= {})[id] = { userId: U, createdAt: row.date ?? DEC, updatedAt: row.date ?? DEC, ...row });
const goal = (id: string, over: Partial<InvestmentGoal> = {}) => put("investmentGoals", id, { name: id, goalType: "targeted", targetAmount: 1000, isActive: true, isCompleted: false, ...over });
/** A contribution and its record in Transactions; `lone`: the record alone. */
const move = (id: string, goalId: string, amount: number, date: Date, over: Partial<Transaction> = {}, lone = false) => {
  const shared = { goalId, amount, contributionType: amount < 0 ? "withdrawal" : "deposit", date, ...over };
  const abs = { ...shared, amount: Math.abs(amount) };
  if (!lone) put("investmentContributions", `c-${id}`, abs);
  put("transactions", `t-${id}`, { ...abs, type: "investment", categoryId: "", description: goalId, goalName: goalId, isInvestmentTransaction: true, isGoalTransaction: true, ...over });
};
const spent = (id: string, amount: number, date: Date, over: Partial<Transaction> = {}) => put("transactions", id, { type: "expense", categoryId: "food", description: id, amount, date, ...over });

const read = <T>(name: string) => Object.entries(memoryCollection(name)).map(([id, row]) => ({ ...row, id }) as T);
const records = () => read<Transaction>("transactions");
const goals = (): InvestmentGoalWithStats[] => read<InvestmentGoal>("investmentGoals").map((g) => computeGoalStats(g, read<InvestmentContribution>("investmentContributions").filter((c) => c.goalId === g.id)));
const saved = (id: string) => goals().find((g) => g.id === id)!.totalSaved;

/** Every figure of the Banks page and the money card. */
function figures(accounts: MoneyAccount[], checkIns: BalanceCheckIn[], rows = records()) {
  const readings = readCheckIns(checkIns, accounts, rows);
  const latest = readings.at(-1)!;
  const free = freeByAccount(accounts, latest, rows);
  return {
    holds: expectedByAccount(accounts, latest, rows),
    held: Object.fromEntries(accounts.map((a) => [a.id, free[a.id]?.held])),
    free: Object.fromEntries(accounts.map((a) => [a.id, free[a.id]?.free])),
    total: projectedTotal(latest, rows),
    toSpend: currentBalance(rows, balanceAnchors(readings, rows).at(-1)),
  };
}
const sum = (by: Record<string, number>) => Math.round(Object.values(by).reduce((a, b) => a + b, 0) * 100) / 100;

let made = 0;
const place = (accountId: string, places: GoalPlaces, accounts = CARDS, onDevice = pairOldGoalSpends(records())) => {
  const asked = goalsKeptIn(goals(), onDevice, accounts, accountId).map((k) => k.goal);
  return placeGoalMoney(U, asked.map((g) => g.id), (server) => placeGoals(server, { goals: asked, places, accounts, accountId, onDevice, note: "gone", newId: () => `new-${++made}` }));
};
/** What the page does: the goals' money first, then the card itself. */
const remove = async (accountId: string, places: GoalPlaces, accounts = CARDS) => {
  await place(accountId, places, accounts);
  return figures(accountsWithout(accounts, accountId), withoutAccount([READ], accountId));
};
const month = () => {
  const rows = records();
  const january = rows.filter((r) => r.date >= jan(1));
  const { in: cameIn, out } = buildLedger(rows, { from: jan(1), to: new Date(2027, 0, 31), now: jan(9) });
  return { cameIn, out, net: calculateMetrics(january).netIncome, income: calculateMetrics(january).totalIncome, saved: monthlyFlows(january, jan(1), jan(9)).reduce((n, m) => n + m.goals, 0) };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(jan(5));
  made = 0;
  seed = {};
  goal("trip");
  goal("safe");
  // Trip, in Cash: 100 + 75 − 30 freed − 25 that paid the tickets = 120. Another 60 of it Maria holds.
  move("trip1", "trip", 100, DEC, { accountId: "cash" });
  move("trip2", "trip", 75, jan(2), { accountId: "cash" });
  move("trip3", "trip", -30, jan(3), { accountId: "cash" });
  move("trip4", "trip", -25, jan(3), { accountId: "cash", paidExpenseId: "tickets" });
  spent("tickets", 25, jan(3), { accountId: "cash", fromGoalId: "trip", fromGoalName: "trip", fromGoalAmount: 25 });
  move("trip5", "trip", 60, jan(3), { accountId: "cash", heldBy: "Maria" });
  // Safe: 80 in Cash, 40,10 in Alpha.
  move("safe1", "safe", 80, DEC, { accountId: "cash" });
  move("safe2", "safe", 40.1, jan(2), { accountId: "alpha" });
  // An investment from Cash, and groceries from Alpha.
  goal("fund", { goalType: "open_ended" });
  move("fund1", "fund", 10, jan(4), { accountId: "cash", isGoalTransaction: false });
  spent("groceries", 12.35, jan(4), { accountId: "alpha" });
  resetMemoryFirestore(seed);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("before anything is deleted", () => {
  it("by hand: Cash holds 205, 200 of it for the goals", () => {
    expect(figures(CARDS, [READ])).toEqual({
      // Cash 300 − 25 − 60 − 10. Alpha 500 − 12,35.
      holds: { alpha: 487.65, cash: 205, viva: 396.25 },
      held: { alpha: 40.1, cash: 200, viva: 0 },
      free: { alpha: 447.55, cash: 5, viva: 396.25 },
      total: 1088.9,
      toSpend: 848.8,
    });
  });

  it("asks for the two goals and what each keeps there: not Maria's 60, not the investment", () => {
    expect(goalsKeptIn(goals(), records(), CARDS, "cash").map((k) => [k.goal.id, k.amount])).toEqual([["trip", 120], ["safe", 80]]);
    expect(goalsKeptIn(goals(), records(), CARDS, "viva")).toEqual([]);
    expect([keepsGoalMoney(records(), CARDS, "cash"), keepsGoalMoney(records(), CARDS, "viva")]).toEqual([true, false]);
  });

  it("a goal that ended, and one with nothing left there, are not asked", () => {
    move("trip6", "trip", -120, jan(4), { accountId: "cash" });
    goal("safe", { ended: { how: "back", on: "2027-01-04", saved: 80, spent: 0, contributionIds: [], transactionIds: [] } });
    resetMemoryFirestore(seed);
    expect(goalsKeptIn(goals(), records(), CARDS, "cash")).toEqual([]);
  });
});

describe("Cash is deleted", () => {
  it("the trip's money to Viva, the safe's to Alpha: no card's balance moves, only what is set aside", async () => {
    const before = figures(CARDS, [READ]);
    const was = month();
    const after = await remove("cash", { trip: "viva", safe: "alpha" });
    expect(after).toEqual({
      holds: { alpha: 487.65, viva: 396.25 },
      held: { alpha: 120.1, viva: 120 },
      free: { alpha: 367.55, viva: 276.25 },
      total: 883.9,
      toSpend: 643.8,
    });
    // Living cards as they were, and their sum.
    expect(sum(after.holds)).toBe(sum({ alpha: before.holds.alpha, viva: before.holds.viva }));
    // Only Cash's 205 left the money to spend; its 200 for goals sit on the others now.
    expect(after.toSpend).toBeCloseTo(before.toSpend - before.holds.cash, 10);
    expect(after.toSpend).toBe(sum(after.free as Record<string, number>));
    // The goals lost nothing, and the month reads as it did.
    expect([saved("trip"), saved("safe")]).toEqual([180, 120.1]);
    expect(month()).toEqual(was);
    expect(was).toMatchObject({ cameIn: 0, out: 37.35, net: expect.closeTo(-12.35, 10), saved: 175.1 });
  });

  it("both on one card", async () => {
    const after = await remove("cash", { trip: "alpha", safe: "alpha" });
    // 40,10 + 120 + 80.
    expect(after.held).toEqual({ alpha: 240.1, viva: 0 });
    expect(after.free).toEqual({ alpha: 247.55, viva: 396.25 });
    expect(after.toSpend).toBe(643.8);
  });

  it("the trip's money gone: out of the goal, with no expense, no income and nothing on a living card", async () => {
    const was = month();
    const before = records();
    const after = await remove("cash", { trip: GONE, safe: "alpha" });
    expect(after).toEqual({
      holds: { alpha: 487.65, viva: 396.25 },
      held: { alpha: 120.1, viva: 0 },
      free: { alpha: 367.55, viva: 396.25 },
      total: 883.9,
      // 643,80 with it set aside, and the 120 that is not.
      toSpend: 763.8,
    });
    // Maria's 60 are still the trip's.
    expect([saved("trip"), saved("safe")]).toEqual([60, 120.1]);
    const added = records().filter((r) => !before.some((b) => b.id === r.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ userId: U, amount: 120, type: "investment", contributionType: "withdrawal", isGoalTransaction: true, goalId: "trip", accountId: "cash", notes: "gone" });
    expect(added[0].paidExpenseId).toBeUndefined();
    expect(month()).toEqual(was);
  });

  it("both gone: only what was free in Cash leaves the money to spend", async () => {
    const after = await remove("cash", { trip: GONE, safe: GONE });
    expect(after.toSpend).toBe(843.8);
    expect(848.8 - 5).toBeCloseTo(843.8, 10);
    expect(after.held).toEqual({ alpha: 40.1, viva: 0 });
  });

  it("the next reading of the living cards finds nothing missing and nothing extra", async () => {
    const { holds } = await remove("cash", { trip: GONE, safe: "viva" });
    const again: BalanceCheckIn = { id: "r2", at: new Date(2027, 0, 9, 10).toISOString(), amounts: holds };
    const left = accountsWithout(CARDS, "cash");
    expect(readCheckIns([...withoutAccount([READ], "cash"), again], left, records()).at(-1)!.unlogged).toBe(0);
    expect(figures(left, [...withoutAccount([READ], "cash"), again]).holds).toEqual(holds);
  });

  it("Maria's money and what the goal paid keep the card they had", async () => {
    await place("cash", { trip: "viva", safe: "alpha" });
    const cardOf = (id: string) => memoryCollection("transactions")[id].accountId;
    expect(["t-trip1", "t-trip2", "t-trip3", "t-trip4", "t-safe1"].map(cardOf)).toEqual(["viva", "viva", "viva", "viva", "alpha"]);
    expect(["t-trip5", "tickets", "t-safe2", "t-fund1", "groceries"].map(cardOf)).toEqual(["cash", "cash", "alpha", "cash", "alpha"]);
    const contribution = (id: string) => memoryCollection("investmentContributions")[id].accountId;
    expect(["c-trip1", "c-trip4", "c-safe1", "c-trip5", "c-safe2"].map(contribution)).toEqual(["viva", "viva", "alpha", "cash", "alpha"]);
  });

  it("the dialog says beforehand what the cards show afterwards", async () => {
    for (const places of [{ trip: "viva", safe: "alpha" }, { trip: GONE, safe: "alpha" }, { trip: "alpha", safe: "alpha" }] as GoalPlaces[]) {
      resetMemoryFirestore(seed);
      const said = cardsAfter({ goals: goalsKeptIn(goals(), records(), CARDS, "cash").map((k) => k.goal), places, accounts: CARDS, accountId: "cash", checkIns: [READ], transactions: records() });
      const after = await remove("cash", places);
      expect(said.map((c) => c.account.id)).toEqual(["alpha", "viva"].filter((id) => Object.values(places).includes(id)));
      for (const { account, money } of said) expect(money).toEqual({ expected: after.holds[account.id], held: after.held[account.id], free: after.free[account.id] });
    }
  });

  it("a goal not answered yet counts on no card in what the dialog says", () => {
    const said = cardsAfter({ goals: goalsKeptIn(goals(), records(), CARDS, "cash").map((k) => k.goal), places: { safe: "alpha" }, accounts: CARDS, accountId: "cash", checkIns: [READ], transactions: records() });
    expect(said).toEqual([{ account: ALPHA, held: 120.1, money: { expected: 487.65, held: 120.1, free: 367.55 } }]);
  });
});

describe("the main card is deleted", () => {
  // Alpha keeps for the safe its own 40,10, 50 that named no card, and 20 from a card deleted long ago.
  beforeEach(() => {
    move("safe3", "safe", 50, DEC);
    move("safe4", "safe", 20, DEC, { accountId: "old" });
    resetMemoryFirestore(seed);
  });

  it("what counted on it is asked for, whatever card it names", () => {
    expect(goalHeldByAccount(CARDS, records())).toEqual({ alpha: 110.1, cash: 200 });
    expect(goalsKeptIn(goals(), records(), CARDS, "alpha").map((k) => [k.goal.id, k.amount])).toEqual([["safe", 110.1]]);
  });

  it("to Cash: Viva, the next main card, takes none of it", async () => {
    const after = await remove("alpha", { safe: "cash" });
    expect(after.holds).toEqual({ cash: 205, viva: 396.25 });
    // 200 + 110,10, more than Cash has: its free money says so.
    expect(after.held).toEqual({ cash: 310.1, viva: 0 });
    expect(after.free).toEqual({ cash: -105.1, viva: 396.25 });
  });

  it("gone: it is off every card, one withdrawal for all of it", async () => {
    const placed = await place("alpha", { safe: GONE });
    expect(placed.written.transactions.map((r) => r.data.amount)).toEqual([110.1]);
    const left = accountsWithout(CARDS, "alpha");
    expect(left.find((a) => a.main)?.id).toBe("viva");
    expect(goalHeldByAccount(left, records())).toEqual({ cash: 200, viva: 0 });
    expect(saved("safe")).toBe(80);
  });
});

describe("records that do not fit", () => {
  const only = (build: () => void) => {
    seed = {};
    goal("trip");
    build();
    resetMemoryFirestore(seed);
  };

  it("more taken from another card than it kept: what is left of the goal is asked for, and goes whole", async () => {
    const build = () => {
      move("a", "trip", 200, DEC, { accountId: "cash" });
      move("b", "trip", -50, jan(2), { accountId: "alpha" });
    };
    only(build);
    expect(goalsKeptIn(goals(), records(), CARDS, "cash")[0].amount).toBe(150);
    const moved = await remove("cash", { trip: "viva" });
    expect(moved.held).toEqual({ alpha: 0, viva: 150 });
    expect(sum(moved.free as Record<string, number>)).toBe(moved.toSpend);
    only(build);
    const gone = await remove("cash", { trip: GONE });
    expect(saved("trip")).toBe(0);
    expect(goalHeldByAccount(accountsWithout(CARDS, "cash"), records())).toEqual({ alpha: 0 });
    // 500 + 396,25, all of it free.
    expect(gone.toSpend).toBe(896.25);
  });

  it("a record with no contribution moves like the rest; gone, the goal is not taken below what it counts", async () => {
    const build = () => {
      move("a", "trip", 70, DEC, { accountId: "cash" });
      move("old", "trip", 30, DEC, { accountId: "cash" }, true);
    };
    only(build);
    expect((await remove("cash", { trip: "viva" })).held).toEqual({ alpha: 0, viva: 100 });
    only(build);
    const placed = await place("cash", { trip: GONE });
    expect(placed.written.contributions.map((r) => r.data.amount)).toEqual([70]);
    expect(placed.written.transactions.map((r) => r.data.amount)).toEqual([70, 30]);
    expect(saved("trip")).toBe(0);
    expect(goalHeldByAccount([ALPHA, VIVA], records())).toEqual({ alpha: 0 });
  });

  it("an old pair, known by its card, stays a pair when the goal's record moves", async () => {
    const build = () => {
      move("a", "trip", 100, DEC, { accountId: "cash" });
      move("b", "trip", -25, DEC, { accountId: "cash" });
      spent("tickets", 25, DEC, { accountId: "cash", notes: "From the goal “trip”" });
    };
    only(build);
    const pair = () => {
      const rows = pairOldGoalSpends(records());
      return [rows.find((r) => r.id === "t-b")!.paidExpenseId, rows.find((r) => r.id === "tickets")!.fromGoalAmount];
    };
    expect(pair()).toEqual(["tickets", 25]);
    const onDevice = pairOldGoalSpends(records());
    const placed = await place("cash", { trip: "viva" });
    expect(pair()).toEqual(["tickets", 25]);
    expect(memoryCollection("transactions").tickets.accountId).toBe("cash");
    // The device's list says the same as the server's.
    const shown = withPlaced(onDevice, placed);
    expect(shown.find((r) => r.id === "t-b")).toMatchObject({ accountId: "viva", paidExpenseId: "tickets" });
    expect(shown.some((r) => r.tiedOnRead)).toBe(false);
  });
});

describe("the write", () => {
  it("one batch for everything", async () => {
    const commit = vi.spyOn(MemoryWriteBatch.prototype, "commit");
    await place("cash", { trip: GONE, safe: "alpha" });
    expect(commit).toHaveBeenCalledOnce();
  });

  it("a record deleted on another device meanwhile is not named, and gone is what is really there", async () => {
    const onDevice = records();
    delete seed.transactions["t-trip2"];
    delete seed.investmentContributions["c-trip2"];
    resetMemoryFirestore(seed);
    const placed = await place("cash", { trip: GONE, safe: "alpha" }, CARDS, onDevice);
    // 120 − 75.
    expect(placed.written.transactions.map((r) => r.data.amount)).toEqual([45]);
    expect(goalHeldByAccount([ALPHA, VIVA], records())).toEqual({ alpha: 120.1 });
  });

  it("run again after a lost answer, it writes nothing more", async () => {
    await place("cash", { trip: GONE, safe: "alpha" });
    const rows = records();
    const again = await placeGoalMoney(U, ["trip", "safe"], (server) =>
      placeGoals(server, { goals: goals(), places: { trip: GONE, safe: "alpha" }, accounts: CARDS, accountId: "cash", onDevice: records(), note: "gone", newId: () => `new-${++made}` }),
    );
    expect([again.moved, again.written]).toEqual([{ transactions: [], contributions: [] }, { contributions: [], transactions: [] }]);
    expect(records()).toEqual(rows);
  });

  it("refused, nothing changes", async () => {
    const rows = records();
    vi.spyOn(MemoryWriteBatch.prototype, "commit").mockRejectedValue(new Error("refused"));
    await expect(place("cash", { trip: GONE, safe: "alpha" })).rejects.toThrow("refused");
    expect(records()).toEqual(rows);
  });
});
