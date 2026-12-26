import { describe, expect, it } from "vitest";
import { depositStays } from "./depositDelete";
import { recordsDeletion } from "./goalHolding";
import { mirrorOf } from "./goalSpending";
import { computeGoalStats } from "./investmentsUtils";
import { readCheckIns, realDelta, type MoneyAccount } from "../accounts/accountsUtils";
import type { InvestmentContribution, InvestmentGoal, Transaction } from "../../shared/types/IndexTypes";

// One deposit deleted on its own. Every figure is checked a second way: the goal's records walked by hand.

const CARDS: MoneyAccount[] = [
  { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
  { id: "revolut", name: "Revolut", kind: "bank" },
];
const latest = readCheckIns([{ id: "c", at: new Date(2026, 9, 1).toISOString(), amounts: { eurobank: 2000, revolut: 900 } }], CARDS, [])[0];
const cents = (n: number) => Math.round(n * 100);

type Move = { id: string; kind: "deposit" | "withdrawal"; amount: number; accountId?: string; heldBy?: string; day?: number; more?: Partial<InvestmentContribution> };
const move = ({ id, kind, amount, accountId, heldBy, day = 15, more }: Move) => {
  const date = new Date(2026, 9, day);
  return { id, userId: "u", goalId: "trip", amount, contributionType: kind, accountId, heldBy, date, createdAt: date, updatedAt: date, ...more } as InvestmentContribution;
};
const twinOf = (c: InvestmentContribution, savings = true) => ({ ...c, id: `t-${c.id}`, type: "investment", categoryId: "", description: "Trip", isInvestmentTransaction: true, isGoalTransaction: savings || undefined }) as unknown as Transaction;
const born = new Date(2026, 8, 1);
const TRIP = { id: "trip", userId: "u", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, isActive: true, isCompleted: false, createdAt: born, updatedAt: born } as InvestmentGoal;
const goalOf = (moves: InvestmentContribution[], more: Partial<InvestmentGoal> = {}) => computeGoalStats({ ...TRIP, ...more }, moves);

describe("a deposit of an investment something has come out of", () => {
  const stocks = (moves: InvestmentContribution[]) => goalOf(moves, { goalType: "open_ended", targetPeriod: undefined, targetAmount: undefined });
  const first = move({ id: "a", kind: "deposit", amount: 1000, day: 2 });
  const out = move({ id: "w", kind: "withdrawal", amount: 1200, day: 5 });
  const later = move({ id: "b", kind: "deposit", amount: 300, day: 9 });

  it("stays when what came out needs it, and goes when it came in afterwards", () => {
    const moves = [first, out, later];
    // Without the 1.000 all 1.200 would read as gain.
    expect(depositStays(first, stocks(moves), [], [], moves)).toEqual({ why: "used", left: 300 });
    expect(depositStays(later, stocks(moves), [], [], moves)).toBeUndefined();
    // Gone, the investment holds exactly that much less.
    expect(stocks(moves).totalSaved - stocks([first, out]).totalSaved).toBe(later.amount);
  });
});

describe("a deposit that can go by itself", () => {
  const moves = [move({ id: "a", kind: "deposit", amount: 500, accountId: "eurobank" }), move({ id: "b", kind: "deposit", amount: 300, accountId: "revolut" }), move({ id: "w", kind: "withdrawal", amount: 180, accountId: "eurobank" })];
  const all = moves.map((m) => twinOf(m));

  it("while all of it is still in the goal, to the cent", () => {
    // 800 − 180 = 620 in it.
    expect(depositStays(moves[0], goalOf(moves), [], all, moves)).toBeUndefined();
    const last = [...moves, move({ id: "w2", kind: "withdrawal", amount: 120, accountId: "eurobank" })];
    expect(depositStays(last[0], goalOf(last), [], last.map((m) => twinOf(m)), last)).toBeUndefined();
    const over = [...moves, move({ id: "w2", kind: "withdrawal", amount: 120.01, accountId: "eurobank" })];
    expect(depositStays(over[0], goalOf(over), [], over.map((m) => twinOf(m)), over)).toEqual({ why: "used", left: 499.99 });
  });

  it("goes back to what is free, with no card moving: it had never left one", () => {
    const { cards, spendable } = recordsDeletion((tx) => tx.id === "t-b", CARDS, latest, all);
    expect(cards).toEqual([]);
    // By hand: 2.900 on the cards, less what the goal holds.
    expect(spendable).toEqual({ before: 2900 - 620, after: 2900 - 320 });
  });

  it("handed to someone, goes back to the card it was given from", () => {
    const given = move({ id: "n", kind: "deposit", amount: 250, accountId: "revolut", heldBy: "Nikos" });
    const rows = [...all, twinOf(given)];
    const { cards, spendable } = recordsDeletion((tx) => tx.id === "t-n", CARDS, latest, rows);
    expect(cards).toEqual([{ accountId: "revolut", before: 650, after: 900 }]);
    expect(spendable!.after - spendable!.before).toBe(250);
  });

  it("given before the last reading: the card stays as it was read, and nothing is promised", () => {
    const given = move({ id: "n", kind: "deposit", amount: 250, accountId: "revolut", heldBy: "Nikos", more: { date: new Date(2026, 8, 20) } });
    const { cards, spendable } = recordsDeletion((tx) => tx.id === "t-n", CARDS, latest, [...all, twinOf(given)]);
    expect(cards).toEqual([{ accountId: "revolut", before: 900, after: 900 }]);
    expect(spendable!.after).toBe(spendable!.before);
  });

  it("of an investment, goes back to the card it left", () => {
    const put = move({ id: "i", kind: "deposit", amount: 100.1, accountId: "revolut" });
    const { cards, spendable } = recordsDeletion((tx) => tx.id === "t-i", CARDS, latest, [twinOf(put, false)]);
    expect(cards).toEqual([{ accountId: "revolut", before: 799.9, after: 900 }]);
    expect(spendable).toEqual({ before: 2799.9, after: 2900 });
  });
});

describe("a deposit that cannot go by itself says why", () => {
  const a = move({ id: "a", kind: "deposit", amount: 500, accountId: "eurobank" });

  it("its goal is closed", () => {
    const ended = { how: "back", on: "2026-10-20", saved: 500, spent: 0, contributionIds: ["w"], transactionIds: [] } as InvestmentGoal["ended"];
    expect(depositStays(a, goalOf([a], { ended }), [], [twinOf(a)], [a])).toEqual({ why: "ended" });
  });

  it("someone paid it and is owed for it; with no debt any more, it goes", () => {
    const paid = move({ id: "p", kind: "deposit", amount: 200, more: { coveredBy: "Nikos", debtId: "d1" } });
    expect(depositStays(paid, goalOf([a, paid]), [], [twinOf(a)], [a, paid])).toEqual({ why: "covered", who: "Nikos" });
    const free = { ...paid, debtId: undefined };
    expect(depositStays(free, goalOf([a, free]), [], [twinOf(a)], [a, free])).toBeUndefined();
  });

  it("it came from another goal, for as long as that goal is there", () => {
    const from = computeGoalStats({ ...TRIP, id: "car", name: "Car", ended: { how: "moved", on: "2026-10-15", saved: 500, spent: 0, contributionIds: ["w-car", "a"], transactionIds: [] } }, []);
    expect(depositStays(a, goalOf([a]), [from], [twinOf(a)], [a])).toEqual({ why: "moved", name: "Car" });
    expect(depositStays(a, goalOf([a]), [], [twinOf(a)], [a])).toBeUndefined();
  });

  it("the goal as a whole has less than it, though the person still holds it all", () => {
    const given = move({ id: "g", kind: "deposit", amount: 300, accountId: "eurobank", heldBy: "Nikos" });
    const out = move({ id: "o", kind: "withdrawal", amount: 100, accountId: "eurobank" });
    expect(depositStays(given, goalOf([given, out]), [], [twinOf(given), twinOf(out)], [given, out])).toEqual({ why: "used", left: 200 });
  });

  it("the person who held it no longer has it all, whatever the banks hold", () => {
    const given = move({ id: "g", kind: "deposit", amount: 300, accountId: "eurobank", heldBy: "Νίκος" });
    const back = move({ id: "r", kind: "withdrawal", amount: 100, accountId: "eurobank", heldBy: "νικος" });
    const moves = [a, given, back];
    const rows = moves.map((m) => twinOf(m));
    expect(depositStays(given, goalOf(moves), [], rows, moves)).toEqual({ why: "used", left: 200 });
    // And his 200 do not make up for what the banks are short of.
    const spent = move({ id: "s", kind: "withdrawal", amount: 50, accountId: "eurobank" });
    expect(depositStays(a, goalOf([...moves, spent]), [], [...rows, twinOf(spent)], [...moves, spent])).toEqual({ why: "used", left: 450 });
  });
});

describe("any history of a goal", () => {
  // A small fixed walk, the same every run.
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

  it("lets a deposit go exactly when nobody, and no bank, is left below nothing", () => {
    let went = 0;
    let stayed = 0;
    for (let round = 0; round < 400; round++) {
      const held: Record<string, number> = {};
      const moves: InvestmentContribution[] = [];
      for (let i = 0; i < 2 + next(7); i++) {
        const who = ["", "", "Nikos", "Maria"][next(4)];
        const has = held[who] ?? 0;
        const out = has > 0 && next(3) === 0;
        const amount = out ? 1 + next(has) : 1 + next(50000);
        held[who] = has + (out ? -amount : amount);
        moves.push(move({ id: `m${i}`, kind: out ? "withdrawal" : "deposit", amount: amount / 100, accountId: "eurobank", heldBy: who || undefined, day: 2 + i }));
      }
      const rows = moves.map((m) => twinOf(m));
      const goal = goalOf(moves);
      for (const deposit of moves.filter((m) => m.contributionType === "deposit")) {
        // By hand: what its place is left with once it is taken out.
        const left = held[deposit.heldBy ?? ""] - cents(deposit.amount);
        const stays = depositStays(deposit, goal, [], rows, moves);
        expect(stays === undefined, `round ${round}, ${deposit.id}`).toBe(left >= 0);
        if (stays) stayed++;
        else {
          went++;
          const { cards, spendable } = recordsDeletion((tx) => tx.id === `t-${deposit.id}`, CARDS, latest, rows);
          // It is free again, all of it, whichever way it had gone; the card moves only for what had left it.
          expect(cents(spendable!.after) - cents(spendable!.before)).toBe(cents(deposit.amount));
          expect(cents((cards[0]?.after ?? 0) - (cards[0]?.before ?? 0))).toBe(deposit.heldBy ? -cents(realDelta(twinOf(deposit))) : 0);
          expect(cents(goalOf(moves.filter((m) => m !== deposit)).totalSaved)).toBe(cents(goal.totalSaved) - cents(deposit.amount));
        }
      }
    }
    expect(Math.min(went, stayed)).toBeGreaterThan(100);
  });
});

describe("the record in Transactions that goes with it", () => {
  const a = move({ id: "a", kind: "deposit", amount: 50, accountId: "revolut" });

  it("of the same goal, kind, amount and moment only", () => {
    const wrong = [{ ...twinOf(a), goalId: "car" }, { ...twinOf(a), amount: 50.01 }, { ...twinOf(a), contributionType: "withdrawal" as const }, { ...twinOf(a), date: new Date(2026, 9, 15, 1) }, { ...twinOf(a), isInvestmentTransaction: undefined }];
    expect(mirrorOf(a, wrong)).toBeUndefined();
    expect(mirrorOf(a, [...wrong, twinOf(a)])?.id).toBe("t-a");
  });

  it("of two alike, the one kept in the same place", () => {
    const other = { ...twinOf(a), id: "t-other", accountId: "eurobank" };
    const held = { ...twinOf(a), id: "t-held", heldBy: "Nikos" };
    expect(mirrorOf(a, [other, held, twinOf(a)])?.id).toBe("t-a");
    expect(mirrorOf({ ...a, heldBy: "Nikos" }, [twinOf(a), other, held])?.id).toBe("t-held");
  });

  it("paying the same expense comes before the place, and paying none before another's", () => {
    const out = { ...a, contributionType: "withdrawal" as const, paidExpenseId: "x" };
    const pays = { ...twinOf(out), id: "t-x", accountId: "eurobank" };
    expect(mirrorOf(out, [{ ...twinOf(out), id: "t-y", paidExpenseId: "y" }, pays])?.id).toBe("t-x");
    expect(mirrorOf({ ...out, paidExpenseId: "z" }, [pays, { ...twinOf(out), id: "t-none", accountId: "eurobank", paidExpenseId: undefined }])?.id).toBe("t-none");
  });
});
