import { beforeAll, describe, it, expect } from "vitest";
import { addDays, addMonths } from "date-fns";
import { groupGoals, progressBand } from "./goalGrouping";
import { relativeToNow } from "./goalDisplay";
import i18n from "../../../i18n";
import { PUT_ASIDE } from "../goalCategory";
import type { Category, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

// Boundaries are checked from both sides: the last day that is still "this month" and the first that is not, and so on
// up the horizons.

const NOW = new Date(2026, 8, 9); // 9 September 2026

const goal = (over: Partial<InvestmentGoalWithStats> = {}): InvestmentGoalWithStats =>
  ({
    id: `g${Math.random()}`,
    userId: "u1",
    name: "Trip",
    goalType: "targeted",
    isActive: true,
    isCompleted: false,
    createdAt: new Date(2026, 1, 1),
    updatedAt: NOW,
    totalDeposited: 0,
    totalWithdrawn: 0,
    totalSaved: 0,
    contributionCount: 0,
    withdrawalCount: 0,
    ...over,
  }) as InvestmentGoalWithStats;

describe("groupGoals — by month", () => {
  const rows = [
    goal({ id: "kitchen", name: "Kitchen", deadline: new Date(2028, 9, 20), remaining: 2500, monthlyRequired: 100 }),
    goal({ id: "rome", name: "Rome", deadline: new Date(2027, 2, 30), remaining: 500.1, monthlyRequired: 71.45 }),
    goal({ id: "insurance", name: "Insurance", deadline: new Date(2027, 2, 4), remaining: 120.2 }),
    goal({ id: "tyres", name: "Tyres", deadline: new Date(2027, 2, 4), remaining: 180 }),
    goal({ id: "holidays", name: "Holidays", deadline: new Date(2027, 5, 1), remaining: 1050 }),
    goal({ id: "late", name: "Phone", deadline: addDays(NOW, -1), remaining: 40 }),
    goal({ id: "someday", name: "Someday", remaining: 10 }),
    goal({ id: "done", name: "Bike", deadline: new Date(2027, 2, 9), isCompleted: true, remaining: 0 }),
  ];
  const stacks = groupGoals(rows, "deadline", NOW);

  it("a month names its goals and its year; the late first, the undated and the reached last", () => {
    expect(stacks.map((s) => [s.label, s.year, s.goals.map((g) => g.id)])).toEqual([
      ["Overdue", undefined, ["late"]],
      // Soonest first; the same day, the one with most left.
      ["March", 2027, ["tyres", "insurance", "rome"]],
      ["June", 2027, ["holidays"]],
      ["October", 2028, ["kitchen"]],
      ["No deadline", undefined, ["someday"]],
      ["Reached", undefined, ["done"]],
    ]);
    expect(stacks.filter((s) => s.urgent).map((s) => s.id)).toEqual(["overdue"]);
  });

  it("what is left adds up, by month and over the whole list", () => {
    // 180 + 120.20 + 500.10.
    expect(stacks[1].remaining).toBe(800.3);
    const cents = (list: { remaining?: number }[]) => list.reduce((sum, one) => sum + Math.round((one.remaining ?? 0) * 100), 0);
    expect(cents(stacks)).toBe(cents(rows));
  });

  it("the same month of two years is two stacks", () => {
    const two = groupGoals([goal({ deadline: new Date(2028, 2, 1) }), goal({ deadline: new Date(2027, 2, 1) })], "deadline", NOW);
    expect(two.map((s) => [s.label, s.year])).toEqual([["March", 2027], ["March", 2028]]);
  });
});

describe("relativeToNow", () => {
  const en = (value: number, unit: Intl.RelativeTimeFormatUnit) => new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(value, unit);

  it("says days up to a month, then months, then years", () => {
    expect(relativeToNow(addDays(NOW, 3), NOW)).toBe(en(3, "day"));
    expect(relativeToNow(addDays(NOW, 30), NOW)).toBe(en(30, "day"));
    // Past thirty it stops counting days at somebody.
    expect(relativeToNow(addMonths(NOW, 2), NOW)).toBe(en(2, "month"));
    expect(relativeToNow(addMonths(NOW, 24), NOW)).toBe(en(2, "year"));
  });

  it("reads backwards as well as forwards", () => {
    expect(relativeToNow(addDays(NOW, -3), NOW)).toBe(en(-3, "day"));
    expect(relativeToNow(addMonths(NOW, -5), NOW)).toBe(en(-5, "month"));
    expect(relativeToNow(NOW, NOW)).toBe(en(0, "day"));
  });
});

// Each dimension is checked for two things: every goal lands somewhere, once, and the order down the page is the one
// worth working through.

describe("groupGoals — by progress", () => {
  const rows = [
    goal({ id: "none", name: "Σέρβις", percentageReached: 0, remaining: 350, monthlyRequired: 70 }),
    goal({ id: "barely", name: "Laptop", percentageReached: 6.8, remaining: 2050 }),
    goal({ id: "third", name: "Σπίτι", percentageReached: 33.3, remaining: 40000 }),
    goal({ id: "half", name: "Έκτακτα", percentageReached: 50, remaining: 3000 }),
    goal({ id: "nearly", name: "Κάμερα", percentageReached: 99.6, remaining: 4 }),
    goal({ id: "done", name: "Ταξίδι", percentageReached: 100, remaining: 0 }),
  ];

  it("reads as a worklist: least done at the top", () => {
    expect(groupGoals(rows, "progress", NOW).map((s) => s.label)).toEqual(["0%", "1–24%", "25–49%", "50–74%", "75–99%", "100%"]);
  });

  it("puts each goal in exactly one band", () => {
    const stacks = groupGoals(rows, "progress", NOW);
    expect(stacks.flatMap((s) => s.goals.map((g) => g.id))).toHaveLength(rows.length);
    expect(stacks.find((s) => s.label === "0%")!.goals.map((g) => g.id)).toEqual(["none"]);
    expect(stacks.find((s) => s.label === "100%")!.goals.map((g) => g.id)).toEqual(["done"]);
  });

  it("floors rather than rounds, so 99.6% is not filed as finished", () => {
    // The difference between "nearly there" and "there" is the whole point of
    // the last band, and €4 short is not there.
    expect(progressBand(goal({ percentageReached: 99.6 })).label).toBe("75–99%");
    expect(progressBand(goal({ percentageReached: 100 })).label).toBe("100%");
    expect(progressBand(goal({ percentageReached: 24.99 })).label).toBe("1–24%");
    expect(progressBand(goal({ percentageReached: 25 })).label).toBe("25–49%");
  });

  it("measures a recurring goal against its period, not against its life", () => {
    // €4,800 saved over a year against a €400 month is not 1,200% of anything.
    const monthly = goal({ targetPeriod: "monthly", targetAmount: 400, totalSaved: 4800, currentPeriodSaved: 250, percentageReached: 62.5 });
    expect(progressBand(monthly).label).toBe("50–74%");
  });

  it("takes a goal with no percentage at all as untouched", () => {
    expect(progressBand(goal()).label).toBe("0%");
  });
});

describe("groupGoals — by status", () => {
  const rows = [
    goal({ id: "ok1", status: "on_track", remaining: 100 }),
    goal({ id: "ok2", status: "on_track", remaining: 100 }),
    goal({ id: "ok3", status: "on_track", remaining: 100 }),
    goal({ id: "late", status: "behind", remaining: 900, monthlyRequired: 900 }),
    goal({ id: "plain" }),
  ];

  it("puts what is behind first, however few of them there are", () => {
    // Sorted by size, a good week would file the one problem underneath three
    // goals that need nothing doing.
    const stacks = groupGoals(rows, "status", NOW);
    expect(stacks[0].goals.map((g) => g.id)).toEqual(["late"]);
    expect(stacks[0].urgent).toBe(true);
    expect(stacks[0].remaining).toBe(900);
  });

  it("keeps a goal with no status of its own rather than dropping it", () => {
    const stacks = groupGoals(rows, "status", NOW);
    expect(stacks.flatMap((s) => s.goals.map((g) => g.id))).toHaveLength(rows.length);
    expect(stacks[stacks.length - 1].goals.map((g) => g.id)).toEqual(["plain"]);
  });
});

describe("groupGoals — by category", () => {
  const cat = (id: string, name: string, icon?: string) => ({ id, name, icon, type: "expense" }) as Category;
  const CATS = [cat("travel", "Travel", "✈️"), cat("games", "Games", "🎮"), cat("moto", "Μηχανή")];
  const by = (goals: InvestmentGoalWithStats[]) => groupGoals(goals, "category", NOW, CATS);
  const never = (n: number) => Array.from({ length: n }, (_, i) => goal({ id: `never${i}`, remaining: 1 }));

  it("one stack per category, biggest first, with its name and icon; its sums are its goals'", () => {
    const stacks = by([
      goal({ id: "console", icon: "🚗", categoryId: "games", remaining: 400, monthlyRequired: 100 }),
      goal({ id: "sifnos", categoryId: "travel", remaining: 350, monthlyRequired: 70 }),
      goal({ id: "rome", categoryId: "travel", remaining: 180, monthlyRequired: 180 }),
    ]);
    // The goal's own icon plays no part.
    expect(stacks.map((s) => [s.label, s.icon])).toEqual([["Travel", "✈️"], ["Games", "🎮"]]);
    expect(stacks[0].goals.map((g) => g.id)).toEqual(["sifnos", "rome"]);
    // By hand: 350 + 180 = 530, 70 + 180 = 250.
    expect([stacks[0].remaining, stacks[0].monthlyNeeded]).toEqual([530, 250]);
    expect(stacks.some((s) => s.unanswered)).toBe(false);
  });

  it("of two as big, by name", () => {
    expect(by([goal({ categoryId: "travel" }), goal({ categoryId: "games" })]).map((s) => s.label)).toEqual(["Games", "Travel"]);
  });

  it("«just put aside» then «no category» come last however many they are, and only the last is still to be asked", () => {
    const rows = [...never(4), goal({ categoryId: PUT_ASIDE }), goal({ categoryId: PUT_ASIDE }), goal({ categoryId: PUT_ASIDE }), goal({ categoryId: "moto" })];
    const stacks = by(rows);
    expect(stacks.map((s) => [s.label, s.goals.length, !!s.unanswered])).toEqual([
      ["Μηχανή", 1, false],
      ["Just put aside", 3, false],
      ["No category", 4, true],
    ]);
    // Every goal in one stack, once.
    expect(new Set(stacks.flatMap((s) => s.goals.map((g) => g.id))).size).toBe(rows.length);
  });

  it("a goal whose category was deleted is asked again", () => {
    expect(by([goal({ id: "g", categoryId: "gone" })])).toMatchObject([{ label: "No category", unanswered: true, goals: [{ id: "g" }] }]);
  });

  it("in Greek, in Greek", async () => {
    await i18n.changeLanguage("el");
    try {
      expect(by([goal({ categoryId: "travel" }), goal({ categoryId: PUT_ASIDE }), goal()]).map((s) => s.label)).toEqual(["Ταξίδια", "Απλά στην άκρη", "Χωρίς κατηγορία"]);
    } finally {
      await i18n.changeLanguage("en");
    }
  });
});

// Investments are not asked what they are for: their icon groups them.
describe("groupGoals — by icon", () => {
  const rows = [
    goal({ id: "tyres", icon: "🚗", remaining: 180, monthlyRequired: 180 }),
    goal({ id: "service", icon: "🚗", remaining: 350, monthlyRequired: 70 }),
    goal({ id: "trip", icon: "✈️", remaining: 1520 }),
    goal({ id: "plain", remaining: 40 }),
  ];

  it("collects the ones that share an icon, biggest stack first", () => {
    const stacks = groupGoals(rows, "icon", NOW);
    expect(stacks[0].icon).toBe("🚗");
    expect(stacks[0].goals.map((g) => g.id)).toEqual(["service", "tyres"]);
    expect(stacks[0].remaining).toBe(530);
    expect(stacks[0].monthlyNeeded).toBe(250);
  });

  it("names the stack with the icon itself; the ones without one say so in words, and are asked nothing", () => {
    const stacks = groupGoals(rows, "icon", NOW);
    expect(stacks[0].label).toBe("🚗");
    const none = stacks.find((s) => s.id === "none")!;
    expect(none.icon).toBeUndefined();
    expect(none.label).toBe("No icon");
    expect(stacks.some((s) => s.unanswered)).toBe(false);
  });
});
