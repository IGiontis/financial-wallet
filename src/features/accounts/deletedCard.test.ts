import { describe, it, expect } from "vitest";
import {
  adjustCheckInsForEdit,
  balanceAnchors,
  expectedByAccount,
  freeByAccount,
  goalHeldByAccount,
  goalHeldTotal,
  pendingByAccount,
  projectedTotal,
  readCheckIns,
  recordsSinceByAccount,
  spendCheck,
  withoutAccount,
  type BalanceCheckIn,
  type MoneyAccount,
} from "./accountsUtils";
import { currentBalance, isAfterReading } from "../../shared/utils/balance";
import { buildLedger } from "../transactions/ledger";
import { transferRecords } from "../transactions/transfers";
import { netWorthSeries } from "../analytics/netWorthUtils";
import type { Transaction } from "../../shared/types/IndexTypes";

// A card is deleted: its records stay in the lists and the statistics, and
// change no other card (R96). Alpha 500 and Cash 100, read on New Year's Eve
// at 18:00; everything after it is dated in the new year unless it says so.

const ALPHA: MoneyAccount = { id: "alpha", name: "Alpha", kind: "bank", main: true };
const CASH: MoneyAccount = { id: "cash", name: "Cash", kind: "cash" };
const REV: MoneyAccount = { id: "rev", name: "Revolut", kind: "bank" };
const READ = new Date(2026, 11, 31, 18);
const read = (amounts: Record<string, number>, at = READ): BalanceCheckIn => ({ id: `r${at.getTime()}`, at: at.toISOString(), amounts });

let n = 0;
const tx = (amount: number, accountId: string | undefined, over: Partial<Transaction> = {}, day = new Date(2027, 0, 2, 12)): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", amount, categoryId: "c", description: "", date: day, createdAt: day, updatedAt: day, accountId, ...over }) as Transaction;
const transfer = (from: string, to: string, amount: number, day = new Date(2027, 0, 2, 12)) =>
  transferRecords({ id: `x${++n}`, from, to, amount, date: day, label: "move" }).map((half) => ({ ...half, userId: "u", createdAt: day, updatedAt: day }) as Transaction);
const goal = (amount: number, accountId: string, over: Partial<Transaction> = {}, day?: Date) =>
  tx(amount, accountId, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit", goalId: "g", ...over }, day);

/** Every figure the Banks page and the money card show. */
const shown = (accounts: MoneyAccount[], checkIns: BalanceCheckIn[], rows: Transaction[]) => {
  const readings = readCheckIns(checkIns, accounts, rows);
  const latest = readings.at(-1);
  const anchors = balanceAnchors(readings, rows);
  return { readings, latest, anchors, cards: expectedByAccount(accounts, latest, rows), total: latest ? projectedTotal(latest, rows) : 0, available: currentBalance(rows, anchors.at(-1)) };
};
/** The same after `id` is deleted, as the page does it. */
const deleted = (id: string, accounts: MoneyAccount[], checkIns: BalanceCheckIn[], rows: Transaction[]) =>
  shown(accounts.filter((a) => a.id !== id), withoutAccount(checkIns, id), rows);
const sum = (cards: Record<string, number>) => Math.round(Object.values(cards).reduce((a, b) => a + b, 0) * 100) / 100;

describe("the owner's case: a 30 € coffee from Cash, then Cash is deleted", () => {
  const coffee = tx(30, "cash");

  it("Alpha keeps its 500, on its card, in the total and in the money to spend", () => {
    expect(shown([ALPHA, CASH], [read({ alpha: 500, cash: 100 })], [coffee]).cards).toEqual({ alpha: 500, cash: 70 });
    const after = deleted("cash", [ALPHA, CASH], [read({ alpha: 500, cash: 100 })], [coffee]);
    expect(after.cards).toEqual({ alpha: 500 });
    expect(after.total).toBe(500);
    expect(after.available).toBe(500);
  });

  it("an income of the deleted card adds nothing to Alpha either", () => {
    expect(deleted("cash", [ALPHA, CASH], [read({ alpha: 500, cash: 100 })], [tx(80, "cash", { type: "income" })])).toMatchObject({ cards: { alpha: 500 }, total: 500, available: 500 });
  });

  it("nothing is listed or counted as pending on Alpha for it", () => {
    const { latest } = deleted("cash", [ALPHA, CASH], [read({ alpha: 500, cash: 100 })], [coffee]);
    expect(pendingByAccount([ALPHA], latest, [coffee])).toEqual({});
    expect(recordsSinceByAccount([ALPHA], latest, [coffee])).toEqual({});
  });

  it("Alpha can still pay 490: 500 − 30 would have refused it", () => {
    const { latest } = deleted("cash", [ALPHA, CASH], [read({ alpha: 500, cash: 100 })], [coffee]);
    expect(spendCheck([ALPHA], latest, [coffee], "alpha", 490)).toEqual({ kind: "ok" });
    // The other side of the edge: 500 is all it has.
    expect(spendCheck([ALPHA], latest, [coffee], "alpha", 500.01)).toEqual({ kind: "refuse", on: "bank", holds: 500, short: 0.01 });
  });
});

describe("three cards and every kind of record", () => {
  const cards = [ALPHA, CASH, REV];
  const checkIns = [read({ alpha: 500, cash: 100, rev: 250.1 })];
  const rows = [
    tx(12.35, "alpha"),
    tx(33, "cash"),
    tx(0.1, "rev"),
    tx(20, "cash", { type: "income" }),
    ...transfer("alpha", "cash", 100),
    ...transfer("cash", "rev", 40),
    ...transfer("alpha", "rev", 5.5),
    // A loan's money and its repayment, a business loss, a goal, an investment.
    tx(200, "rev", { type: "income", debtId: "d", debtPart: "loan" }),
    tx(15, "cash", { debtId: "d", debtPart: "principal" }),
    goal(60, "alpha"),
    goal(25, "cash", { heldBy: "Maria" }),
    tx(10, "cash", { isInvestmentTransaction: true, contributionType: "deposit", goalId: "i" }),
  ];
  const before = shown(cards, checkIns, rows);

  it("by hand, before anything is deleted", () => {
    expect(before.cards).toEqual({
      // 500 − 12,35 − 100 − 5,50; the 60 set aside never left it.
      alpha: 382.15,
      // 100 − 33 + 20 + 100 − 40 − 15 − 25 − 10.
      cash: 97,
      // 250,10 − 0,10 + 40 + 5,50 + 200.
      rev: 495.5,
    });
  });

  it.each(["cash", "rev"])("%s deleted: every other card shows what it showed", (gone) => {
    const after = deleted(gone, cards, checkIns, rows);
    const { [gone]: went, ...rest } = before.cards;
    expect(after.cards).toEqual(rest);
    // The total: what the cards add up to, and the old one less the card that went.
    expect(after.total).toBe(sum(after.cards));
    expect(after.total).toBeCloseTo(before.total - went, 10);
    // To spend: the total less the 60 in the goal, all of it on Alpha.
    expect(after.available).toBeCloseTo(after.total - 60, 10);
  });

  it("the main card deleted: the next bank takes its place, and none of the main one's records", () => {
    const after = deleted("alpha", cards, checkIns, rows);
    expect(after.cards).toEqual({ cash: 97, rev: 495.5 });
    expect(after.total).toBe(592.5);
  });

  it("read again at what the cards show, nothing is missing and nothing is extra", () => {
    const after = deleted("cash", cards, checkIns, rows);
    const again = shown([ALPHA, REV], [...withoutAccount(checkIns, "cash"), read(after.cards, new Date(2027, 0, 9, 10))], rows);
    expect(again.latest?.unlogged).toBe(0);
    expect(again.total).toBe(after.total);
  });

  it("5 € really missing from Alpha are still 5 €", () => {
    const after = deleted("cash", cards, checkIns, rows);
    const again = readCheckIns([...withoutAccount(checkIns, "cash"), read({ ...after.cards, alpha: 377.15 }, new Date(2027, 0, 9, 10))], [ALPHA, REV], rows);
    expect(again[1].unlogged).toBe(-5);
  });

  it("the lists and the statistics keep every record: the month is the same with the card and without it", () => {
    const month = { from: new Date(2027, 0, 1), to: new Date(2027, 0, 31), now: new Date(2027, 0, 9) };
    const { in: cameIn, out } = buildLedger(rows, month);
    // In: the 20. Out: 12,35 + 33 + 0,10. Moves, loan money, goals and the investment are neither.
    expect([cameIn, out]).toEqual([20, 45.45]);
  });
});

describe("a transfer with a deleted card at the other end", () => {
  const checkIns = [read({ alpha: 500, cash: 100 })];

  it("100 that left Alpha for Cash stay gone from Alpha", () => {
    expect(deleted("cash", [ALPHA, CASH], checkIns, transfer("alpha", "cash", 100))).toMatchObject({ cards: { alpha: 400 }, total: 400, available: 400 });
  });

  it("100 that reached Alpha from Cash stay on it", () => {
    expect(deleted("cash", [ALPHA, CASH], checkIns, transfer("cash", "alpha", 100))).toMatchObject({ cards: { alpha: 600 }, total: 600, available: 600 });
  });

  it("both cards deleted: a third one does not hear of it", () => {
    const rows = transfer("alpha", "cash", 100);
    expect(shown([REV], [read({ rev: 250 })], rows)).toMatchObject({ cards: { rev: 250 }, total: 250, available: 250 });
  });
});

describe("the readings already taken", () => {
  // Alpha 500 → 480 with 20 written from it; Cash 100 → 55 with 40 written and 5 not.
  const later = new Date(2027, 0, 5, 18);
  const checkIns = [read({ alpha: 500, cash: 100 }), read({ alpha: 480, cash: 55 }, later)];
  const rows = [tx(20, "alpha"), tx(40, "cash")];

  it("the deleted card's written 40 is not money found, nor its missing 5 anyone's", () => {
    expect(readCheckIns(checkIns, [ALPHA, CASH], rows)[1]).toMatchObject({ expected: 540, unlogged: -5 });
    // Alpha alone: 500 − 20 = 480, and 480 was read.
    expect(readCheckIns(withoutAccount(checkIns, "cash"), [ALPHA], rows)[1]).toMatchObject({ total: 480, expected: 480, unlogged: 0 });
  });

  it("the first reading compares with what the living cards' records had said", () => {
    const old = new Date(2026, 11, 1, 12);
    const history = [tx(500, "alpha", { type: "income" }, old), tx(130, "cash", { type: "income" }, old), tx(30, "cash", {}, old)];
    const one = [read({ alpha: 500, cash: 100 })];
    expect(readCheckIns(one, [ALPHA, CASH], history)[0].appSaid).toBe(600);
    expect(readCheckIns(withoutAccount(one, "cash"), [ALPHA], history)[0].appSaid).toBe(500);
  });

  it("the course of the balance ends where the money card is, and keeps what was invested from the deleted card", () => {
    const invested = tx(50, "cash", { isInvestmentTransaction: true, contributionType: "deposit", goalId: "i" }, new Date(2027, 0, 6));
    const all = [...rows, tx(7.5, "alpha", {}, new Date(2027, 0, 7)), tx(9, "cash", {}, new Date(2027, 0, 7)), invested];
    const { anchors, available } = deleted("cash", [ALPHA, CASH], checkIns, all);
    const points = netWorthSeries(all, [], anchors, new Date(2026, 11, 1), new Date(2027, 0, 9));
    // December closes on its own reading; January is 480 − 7,50.
    expect(points.map((p) => p.cash)).toEqual([500, 472.5]);
    expect(available).toBe(472.5);
    expect(points[1].inInvestments).toBe(50);
  });
});

describe("a record that names no card", () => {
  it("still counts on the main one, before and after another card is deleted", () => {
    const rows = [tx(8, undefined), tx(30, "cash")];
    expect(deleted("cash", [ALPHA, CASH], [read({ alpha: 500, cash: 100 })], rows).cards).toEqual({ alpha: 492 });
  });
});

describe("correcting an old record of the deleted card", () => {
  const checkIns = [read({ alpha: 500 })];

  it("changes no reading: not its amount, not its day", () => {
    const coffee = tx(30, "cash", {}, new Date(2026, 11, 20));
    expect(adjustCheckInsForEdit(checkIns, [ALPHA], coffee, { ...coffee, amount: 45 })).toBe(checkIns);
    const changed = { ...coffee, date: new Date(2027, 0, 3) };
    expect(adjustCheckInsForEdit(checkIns, [ALPHA], coffee, changed)).toBe(checkIns);
    expect(shown([ALPHA], checkIns, [changed]).cards).toEqual({ alpha: 500 });
  });

  it("deleting it moves nothing", () => {
    const coffee = tx(30, "cash");
    expect(shown([ALPHA], checkIns, [coffee]).cards).toEqual(shown([ALPHA], checkIns, []).cards);
    expect(shown([ALPHA], checkIns, [coffee]).available).toBe(shown([ALPHA], checkIns, []).available);
  });

  it("moved to Alpha by the reader, Alpha pays it once — and the reading is not off by it", () => {
    const coffee = tx(30, "cash", {}, new Date(2026, 11, 20));
    const moved = { ...coffee, accountId: "alpha" };
    const after = adjustCheckInsForEdit(checkIns, [ALPHA], coffee, moved);
    expect(after[0].amounts).toEqual({ alpha: 470 });
    expect(shown([ALPHA], after, [moved]).cards).toEqual({ alpha: 470 });
  });
});

describe("goal money", () => {
  // 200 set aside in Cash before the reading, 60 of it handed to Maria after.
  const early = new Date(2026, 11, 10);
  const checkIns = [read({ alpha: 500, cash: 300 })];

  it("kept in the deleted card: the goal still has it, so it is held out of what there is to spend", () => {
    const rows = [goal(200, "cash", {}, early)];
    const after = deleted("cash", [ALPHA, CASH], checkIns, rows);
    expect(after.cards).toEqual({ alpha: 500 });
    expect(goalHeldTotal(rows)).toBe(200);
    // 500 − 200.
    expect(after.available).toBe(300);
    expect(goalHeldByAccount([ALPHA], rows)).toEqual({ alpha: 200 });
    expect(freeByAccount([ALPHA], after.latest, rows)).toEqual({ alpha: { expected: 500, held: 200, free: 300 } });
  });

  it("put in or taken out through the deleted card after the reading: the same identity holds", () => {
    const rows = [goal(200, "cash", {}, early), goal(50, "cash"), goal(30, "cash", { contributionType: "withdrawal" })];
    const after = deleted("cash", [ALPHA, CASH], checkIns, rows);
    // In goals 200 + 50 − 30 = 220; to spend 500 − 220.
    expect(goalHeldTotal(rows)).toBe(220);
    expect(after.available).toBe(280);
    expect(after.total - goalHeldTotal(rows)).toBe(280);
  });

  it("handed to Maria from the deleted card touches no other; given back onto Alpha it does", () => {
    const given = goal(60, "cash", { heldBy: "Maria" });
    expect(deleted("cash", [ALPHA, CASH], checkIns, [given])).toMatchObject({ cards: { alpha: 500 }, available: 500 });
    const back = goal(60, "alpha", { heldBy: "Maria", contributionType: "withdrawal" }, new Date(2027, 0, 4));
    expect(deleted("cash", [ALPHA, CASH], checkIns, [given, back])).toMatchObject({ cards: { alpha: 560 }, total: 560, available: 560 });
  });
});

describe("the last card deleted", () => {
  it("no card, no reading: the balance is what every record adds up to, as with no cards at all", () => {
    const rows = [tx(900, "alpha", { type: "income" }), tx(30, "alpha")];
    const after = deleted("alpha", [ALPHA], [read({ alpha: 500 })], rows);
    expect(after).toMatchObject({ readings: [], cards: {}, total: 0, available: 870 });
  });

  it("a new card after it starts from its own figure", () => {
    const rows = [tx(900, "alpha", { type: "income" }), tx(30, "alpha")];
    const added = read({ rev: 50 }, new Date(2027, 0, 1));
    expect(rows.every((row) => isAfterReading(row, new Date(added.at)))).toBe(true);
    expect(shown([REV], [added], rows)).toMatchObject({ cards: { rev: 50 }, total: 50, available: 50 });
  });
});
