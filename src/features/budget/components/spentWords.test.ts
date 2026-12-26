import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { round2 } from "../../../shared/utils/rounding";
import { spentWords } from "./spentWords";
import type { GoalSpent } from "./useGoalSpent";

// Each word with its figures, so a sentence is checked by what it counts.
const t = ((key: string, options: Record<string, unknown> = {}) => `${key.replace("goalEnd.", "")}(${Object.values(options).join(",")})`) as unknown as TFunction;
const format = (n: number) => n.toFixed(2);

/** The user had `own` in the goal, `held` of it with someone else, and it cost `total`. */
const spent = (own: number, total: number, held = 0, more: object = {}) =>
  ({
    goesOn: false,
    written: false,
    chosen: [],
    own,
    held,
    total,
    fromCard: round2(Math.max(total - held, 0)),
    from: "revolut",
    spend: { blocked: false },
    asksCard: true,
    canSave: true,
    cardName: () => "Revolut",
    heldLines: () => [],
    counted: () => false,
    payRecords: () => ({ contributions: [{ data: { amount: Math.min(own, total) } }], transactions: [] }),
    ...more,
  }) as unknown as GoalSpent;

describe("closing it", () => {
  it.each([
    ["it cost what was saved", 560, 560, "leaves(560.00,Revolut)"],
    ["it cost less", 560, 500.45, "leaves(500.45,Revolut) under(59.55)"],
    ["it cost more", 560, 571.1, "leaves(571.10,Revolut) over(11.10)"],
  ])("%s", (_name, own, total, said) => {
    expect(spentWords(spent(own, total), format, t)).toBe(said);
    // What is left over less what is added is what was saved less what it cost.
    const of = (word: string) => Number(new RegExp(`${word}\\(([\\d.]+)`).exec(said)?.[1] ?? 0);
    expect(of("under") - of("over")).toBeCloseTo(own - total, 2);
  });

  it("someone holds a part: the card gives the rest, and both make the price", () => {
    expect(spentWords(spent(700, 700, 500), format, t)).toBe("leaves(200.00,Revolut) heldPart(500.00)");
  });

  it("already written: no card is named, the goal pays up to what it has", () => {
    expect(spentWords(spent(560, 600, 0, { written: true }), format, t)).toBe("paidByGoal(560.00) over(40.00)");
  });
});

describe("one payment of a goal that goes on", () => {
  it("what the goal pays, what it keeps, what the card adds", () => {
    // 100 in the goal, 130 paid: 0 stay, 30 are the card's.
    expect(spentWords(spent(100, 130, 0, { goesOn: true }), format, t)).toBe("goalPays(100.00,0.00) cardPays(30.00) leaves(130.00,Revolut)");
  });

  it("nothing while its answers are not enough", () => {
    expect(spentWords(spent(100, 130, 0, { goesOn: true, canSave: false }), format, t)).toBe("");
  });
});

it.each([
  ["no price", { total: 0 }],
  ["a card that has not got it", { spend: { blocked: true } }],
  ["no card yet", { from: "" }],
])("%s: says nothing", (_name, more) => expect(spentWords(spent(560, 500, 0, more), format, t)).toBe(""));
