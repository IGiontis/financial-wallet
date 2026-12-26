import { describe, it, expect } from "vitest";
import { draftProblem, fillParts, partDraftsOf, partsFromDrafts, partsTotals, payParts, stillToPay, withPartDone } from "./goalParts";
import type { GoalPart } from "../../shared/types/IndexTypes";

// The ski trip: house 150–200, lift 50–90, travel 100–200, food 150–200.

const part = (id: string, min: number, max: number): GoalPart => ({ id, label: id, min, max });
const SKI = [part("house", 150, 200), part("lift", 50, 90), part("travel", 100, 200), part("food", 150, 200)];
const filledOf = (saved: number) => fillParts(SKI, saved).map((f) => f.filled);
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

describe("a goal from parts", () => {
  it("adds up to 450–690, the target being the «έως»", () => {
    expect(partsTotals(SKI)).toEqual({ min: 450, max: 690 });
  });

  it("fills every part to its «από» in order before any goes further", () => {
    // 280: house 150, lift 50, then 80 of travel's 100.
    expect(filledOf(280)).toEqual([150, 50, 80, 0]);
    // 450: every «από» met, nothing above any.
    expect(filledOf(450)).toEqual([150, 50, 100, 150]);
    expect(fillParts(SKI, 450).every((f) => f.reachedMin)).toBe(true);
  });

  it("then fills each up to its «έως», in the same order", () => {
    // 520: the «από» 450, then 50 more of the house, 20 of the lift.
    expect(filledOf(520)).toEqual([200, 70, 100, 150]);
    expect(fillParts(SKI, 690).every((f) => f.full)).toBe(true);
  });

  it("places every euro in the goal, and none twice — up to the «έως» total", () => {
    // A second way: what the parts hold is what was saved, capped at 690.
    for (const saved of [0, 1.5, 199.99, 280, 450, 451.25, 600, 690, 900]) {
      expect(sum(filledOf(saved))).toBe(Math.min(saved, 690));
    }
  });
});

describe("parts as they are typed", () => {
  it("keeps the rows with a name and an «έως»; an empty «από» is the «έως»", () => {
    const parts = partsFromDrafts([
      { id: "a", label: " House ", min: "150", max: "200" },
      { id: "b", label: "Lift", min: "", max: "90" },
      { id: "c", label: "", min: "", max: "" },
      { id: "d", label: "Too much", min: "300", max: "100" },
    ]);
    expect(parts).toEqual([
      { id: "a", label: "House", min: 150, max: 200 },
      { id: "b", label: "Lift", min: 90, max: 90 },
      { id: "d", label: "Too much", min: 100, max: 100 },
    ]);
  });

  it("says what is wrong with a row half written", () => {
    expect(draftProblem({ id: "x", label: "", min: "", max: "" })).toBeUndefined();
    expect(draftProblem({ id: "x", label: "House", min: "", max: "" })).toBe("missing");
    expect(draftProblem({ id: "x", label: "", min: "", max: "200" })).toBe("missing");
    expect(draftProblem({ id: "x", label: "House", min: "300", max: "200" })).toBe("minAboveMax");
    expect(draftProblem({ id: "x", label: "House", min: "150", max: "200" })).toBeUndefined();
  });
});

// The demo's trip to Sifnos (item 43): ferry 120–160, rooms 600–760, food
// 200–280. Seven months of 80 and the friend's 160 for the ferry make 720 —
// and the ferry shows 120/160, because the rule fills by order, not by who paid.
describe("the demo trip", () => {
  const TRIP: GoalPart[] = [
    { id: "part-ferry", label: "Ferry", min: 120, max: 160 },
    { id: "part-rooms", label: "Rooms", min: 600, max: 760 },
    { id: "part-food", label: "Food", min: 200, max: 280 },
  ];

  it("at 720 meets the ferry's and the rooms' «from» and leaves food empty", () => {
    expect(fillParts(TRIP, 7 * 80 + 160).map((f) => f.filled)).toEqual([120, 600, 0]);
  });

  it("goes past any «from» only once every «from» (920) is met", () => {
    expect(fillParts(TRIP, 920).map((f) => f.filled)).toEqual([120, 600, 200]);
    expect(fillParts(TRIP, 1000).map((f) => f.filled)).toEqual([160, 640, 200]);
    // A second way: whatever is in, the parts hold it, up to the «έως» total.
    for (const saved of [0, 300, 720, 920, 1000, 1200, 1500]) {
      expect(fillParts(TRIP, saved).reduce((s, f) => s + f.filled, 0)).toBe(Math.min(saved, 1200));
    }
  });
});

describe("what was paid of each part", () => {
  const paid = (amount: number, goalPartId?: string) => ({ amount, goalPartId });

  it("each expense under its own part, the rest apart, and together all of them", () => {
    const expenses = [paid(150.1, "house"), paid(30.2, "house"), paid(95, "lift"), paid(12.4), paid(7, "deleted-part")];
    const { rows, other } = payParts(SKI, expenses);
    expect(rows.map((r) => r.paid)).toEqual([180.3, 95, 0, 0]);
    expect(other).toBe(19.4);
    expect(sum([...rows.map((r) => r.paid), other])).toBe(sum(expenses.map((tx) => tx.amount)));
  });

  it("what may still be asked: each unpaid part's «έως» less what was given, and nothing of a paid one", () => {
    const parts = withPartDone(SKI, "house", true);
    const { rows } = payParts(parts, [paid(180, "house"), paid(50, "lift"), paid(230, "travel")]);
    expect(rows.map((r) => r.done)).toEqual([true, false, false, false]);
    // lift 90 − 50, travel is past its 200 already, food 200.
    expect(stillToPay(rows)).toBe(240);
  });

  it("a ✓ whose expenses were deleted is a part not paid", () => {
    expect(payParts(withPartDone(SKI, "lift", true), []).rows.some((r) => r.done)).toBe(false);
  });

  it("the ✓ comes off as if it had never been put on, and an edit of the parts keeps it", () => {
    const ticked = withPartDone(SKI, "lift", true);
    expect(ticked.filter((p) => p.done).map((p) => p.id)).toEqual(["lift"]);
    expect(withPartDone(ticked, "lift", false)).toEqual(SKI);
    expect(partsFromDrafts(partDraftsOf(ticked))).toEqual(ticked);
  });
});
