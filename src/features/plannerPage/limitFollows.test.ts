import { beforeAll, describe, it, expect } from "vitest";
import { buildPlan, type BudgetLine } from "./plannerUtils";
import { currentBalance } from "../../shared/utils/balance";
import { budgetMonth } from "../budgets/budgetMonth";
import { billsStillInside } from "./lineSpending";
import { planMonths } from "./payCycles";
import { computeBillStatus } from "../bills/billsUtils";
import type { Bill, BillPayment, BillWithStatus, Transaction } from "../../shared/types/IndexTypes";

// A limit keeps what is left of it, never more than its share of the days to come: a day with nothing spent lifts the line a
// little, and spending over the limit lowers it. Each figure is checked against a sum done here from the records alone, with nothing borrowed from the plan.

const round2 = (n: number) => Math.round(n * 100) / 100;
const LIMIT = 300;
const OPENING = 2000;
const clothes: BudgetLine = { id: "clothes", label: "Ρούχα", amount: LIMIT, kind: "expense", categoryIds: ["clothes"] };

/** November 2026: thirty days. */
const nov = (day: number) => new Date(2026, 10, day, 10);
const spend = (amount: number, date: Date): Transaction =>
  ({ id: `${date.getTime()}-${amount}`, userId: "u", amount, type: "expense", categoryId: "clothes", date, description: "x", createdAt: date, updatedAt: date }) as Transaction;

/** The plan as the page builds it on `now`: from the money there is then, with the records up to then. */
function planOn(now: Date, records: Transaction[], horizon = 2) {
  const known = records.filter((tx) => (tx.date as Date) <= now);
  const openingBalance = currentBalance(known, { amount: OPENING, date: new Date(2026, 9, 31) });
  return { openingBalance, plan: buildPlan({ bills: [], goals: [], incomes: [], lines: [clothes], now, horizon, openingBalance, skipIds: new Set<string>(), actuals: { transactions: known, debts: [], overrides: {} } }) };
}

/** The plan of a day from the same opening whatever was spent, so that two days differ only in what they keep. */
const planFrom = (now: Date, records: Transaction[]) => ({
  openingBalance: OPENING,
  plan: buildPlan({ bills: [], goals: [], incomes: [], lines: [clothes], now, horizon: 2, openingBalance: OPENING, skipIds: new Set<string>(), actuals: { transactions: records, debts: [], overrides: {} } }),
});

/** What the chart says is left at the end of a day. */
const chartAt = ({ plan }: ReturnType<typeof planOn>, day: Date) => {
  const offset = Math.round((new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() - new Date(plan.start.getFullYear(), plan.start.getMonth(), plan.start.getDate()).getTime()) / 86_400_000);
  return round2(plan.daily.balance[offset]);
};

const END_NOV = new Date(2026, 10, 30);
const END_DEC = new Date(2026, 11, 31);

describe("the planner's chart follows what is really spent on a limit", () => {
  /** What is still kept on a day of November, by hand: what is left, never more than 10 € for each day to come (300 ÷ 30). */
  const kept = (day: number, spent: number) => Math.max(Math.min(LIMIT - spent, 10 * (31 - day)), 0);

  it("nothing spent: the first day all of it is kept, and each day after lets 10 € go", () => {
    expect(chartAt(planOn(nov(1), []), END_NOV)).toBe(OPENING - 300);
    expect(chartAt(planOn(nov(2), []), END_NOV)).toBe(OPENING - 290);
    expect(chartAt(planOn(nov(16), []), END_NOV)).toBe(OPENING - 150);
    expect(chartAt(planOn(nov(30), []), END_NOV)).toBe(OPENING - 10);
    // The months to come keep theirs whole.
    expect(chartAt(planOn(nov(16), []), END_DEC)).toBe(OPENING - 150 - LIMIT);
  });

  it("the owner's skiing: 200 € thought of, 50 spent — the line rises a little a day, with nothing to press", () => {
    const ski: BudgetLine = { ...clothes, amount: 200 };
    const at = (day: number) => {
      const plan = buildPlan({ bills: [], goals: [], incomes: [], lines: [ski], now: new Date(2026, 11, day, 10), horizon: 1, openingBalance: 950, skipIds: new Set<string>(), actuals: { transactions: [spend(50, new Date(2026, 11, 1))], debts: [], overrides: {} } });
      return { end: chartAt({ openingBalance: 950, plan }, END_DEC), kept: plan.rows[0].kept };
    };
    // 1.000 − 50 spent = 950. 150 left, and 200 ÷ 31 for each day to come.
    expect(at(1)).toEqual({ end: 800, kept: 150 });
    expect(at(8)).toEqual({ end: 800, kept: 150 }); // 24 days to come would be 154,84
    expect(at(9)).toEqual({ end: 801.61, kept: 148.39 });
    expect(at(19)).toEqual({ end: 866.13, kept: 83.87 });
    expect(at(31)).toEqual({ end: 943.55, kept: 6.45 });
    for (let day = 9; day <= 31; day++) expect(round2(at(day).end - at(day - 1).end)).toBeGreaterThan(0);
  });

  it("spent as fast as the days go, or faster, the month's end stays put", () => {
    for (const [day, spent] of [[4, 40], [10, 120], [15, 150], [20, 300]]) {
      expect(chartAt(planOn(nov(day), [spend(spent, nov(day))]), END_NOV)).toBe(OPENING - LIMIT);
      expect(chartAt(planOn(nov(day), [spend(spent, nov(day))]), END_DEC)).toBe(OPENING - 2 * LIMIT);
    }
  });

  it("spent late, after days that let it go, it goes down — never below what the whole limit costs", () => {
    const quiet = planOn(nov(28), []);
    const bought = planOn(nov(28), [spend(300, nov(28))]);
    expect(chartAt(quiet, END_NOV)).toBe(OPENING - 30);
    expect(chartAt(bought, END_NOV)).toBe(OPENING - LIMIT);
  });

  it("past the limit it goes down at once, by what went over", () => {
    const at = planOn(nov(10), [spend(200, nov(5)), spend(180, nov(10))]);
    // 380 of 300: 80 over.
    expect(chartAt(at, END_NOV)).toBe(OPENING - 380);
    expect(chartAt(at, END_DEC)).toBe(OPENING - 380 - LIMIT);
  });

  it("counts of an expense only what no goal paid, and one dated later this month from the day it is written", () => {
    const partly = { ...spend(100, nov(4)), fromGoalAmount: 60 } as Transaction;
    const back = { ...spend(60, nov(4)), id: "back", type: "income", isGoalTransaction: true, contributionType: "withdrawal" } as Transaction;
    const later = spend(30, nov(25));
    const records = [partly, back, later];
    const openingBalance = currentBalance(records, { amount: OPENING, date: new Date(2026, 9, 31) });
    expect(openingBalance).toBe(OPENING - 40 - 30);
    const plan = buildPlan({ bills: [], goals: [], incomes: [], lines: [clothes], now: nov(10), horizon: 2, openingBalance, skipIds: new Set<string>(), actuals: { transactions: records, debts: [], overrides: {} } });
    // 70 spent, so 230 are left; 21 days to come at 10 € keep 210.
    expect(plan.rows[0]).toMatchObject({ spent: 70, kept: 210 });
    expect(chartAt({ openingBalance, plan }, END_NOV)).toBe(OPENING - 70 - 210);
  });

  it("every day of a month agrees with the records: money left = opening − spent − what is kept, and a quiet day never lowers it", () => {
    const records = [spend(35.4, nov(2)), spend(60.15, nov(9)), spend(110, nov(14)), spend(71.2, nov(20)), spend(49.99, nov(26))];
    const days = new Set(records.map((tx) => (tx.date as Date).getDate()));
    let before = -Infinity;
    for (let day = 1; day <= 30; day++) {
      const spent = records.filter((tx) => (tx.date as Date).getDate() <= day).reduce((sum, tx) => sum + tx.amount, 0);
      const end = chartAt(planOn(nov(day), records), END_NOV);
      expect(end).toBe(round2(OPENING - spent - kept(day, spent)));
      if (!days.has(day)) expect(end).toBeGreaterThanOrEqual(before);
      before = end;
    }
  });
});

describe("the turn of the month and of the year", () => {
  it("nothing spent from December 2027 to the end of February 2028: every day, turns included, lets go that day's own share", () => {
    const END = new Date(2028, 2, 31);
    // One plan a day, all long enough to reach the same last day.
    const endOn = (now: Date) => {
      const plan = buildPlan({ bills: [], goals: [], incomes: [], lines: [clothes], now, horizon: 5, openingBalance: OPENING, skipIds: new Set<string>(), actuals: { transactions: [], debts: [], overrides: {} } });
      return chartAt({ openingBalance: OPENING, plan }, END);
    };
    let before = endOn(new Date(2027, 11, 1, 10));
    expect(before).toBe(OPENING - 4 * LIMIT);
    for (const [year, month, days] of [[2027, 11, 31], [2028, 0, 31], [2028, 1, 29]])
      for (let day = 2; day <= days + 1; day++) {
        const end = endOn(new Date(year, month, day, 10));
        // Two roundings to the cent, one on each side.
        expect(Math.abs(end - before - LIMIT / days)).toBeLessThan(0.0101);
        before = end;
      }
    // Three months gone with nothing spent: only March is still to pay.
    expect(before).toBe(OPENING - LIMIT);
  });

  it("whatever was spent, the turn gives back at most one day's share, and never takes any", () => {
    for (const [year, month] of [[2026, 10], [2026, 11], [2027, 1], [2028, 1]]) {
      const days = new Date(year, month + 1, 0).getDate();
      const endNext = new Date(year, month + 2, 0);
      for (const spent of [0, 120, 295, 299.99, 300, 380]) {
        const records = spent ? [spend(spent, new Date(year, month, 5, 10))] : [];
        const lastDay = chartAt(planFrom(new Date(year, month, days, 10), records), endNext);
        const nextDay = chartAt(planFrom(new Date(year, month + 1, 1, 10), records), endNext);
        // The last day keeps its share, or what is left when that is less.
        expect(round2(nextDay - lastDay)).toBe(round2(Math.min(LIMIT / days, Math.max(LIMIT - spent, 0))));
      }
    }
  });
});

// Lives made up by a dice that always falls the same, played a day at a time. The sum is done here from the raw figures: what was
// there, less what left, the bills still waiting, and a day's share put aside for each day to come while the limit has money.
describe("made-up lives, day by day: two limits, bills, a plain line and a season together", () => {
  const dice = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
  const MONTHS = [[2026, 10], [2026, 11], [2027, 1], [2028, 1]];

  /** A purchase, with the day it was written down: a future-dated one is known before its day. */
  interface Bought {
    written: number;
    on: number;
    categoryId: string;
    amount: number;
    byGoal: number;
  }

  function life(seed: number) {
    const roll = dice(seed);
    const money = (max: number) => Math.round(roll() * max * 100) / 100;
    const pick = <T,>(of: T[]) => of[Math.floor(roll() * of.length)];
    const [year, month] = pick(MONTHS);
    const days = new Date(year, month + 1, 0).getDate();
    const bought: Bought[] = Array.from({ length: Math.floor(roll() * 14) }, () => {
      const written = 1 + Math.floor(roll() * days);
      const amount = 0.01 + money(90);
      return {
        written,
        on: roll() < 0.25 ? written + Math.floor(roll() * (days - written + 1)) : written,
        categoryId: pick(["groceries", "dining", "home", "ski", "other"]),
        amount: round2(amount),
        byGoal: roll() < 0.25 ? round2(amount * roll()) : 0,
      };
    });
    // Unpaid all month, paid at its price, or for another figure.
    const bills = [1, 2].map((n) => {
      const amount = round2(5 + money(n === 1 ? 60 : 120));
      return { id: `bill${n}`, amount, dueDay: 1 + Math.floor(roll() * 28), paidOn: roll() < 0.25 ? undefined : 1 + Math.floor(roll() * days), paid: roll() < 0.6 ? amount : round2(amount * (0.5 + roll())) };
    });
    return { year, month, days, bought, bills, food: money(400), home: money(250), plain: money(150), ski: money(200), skiRuns: roll() < 0.5 };
  }

  function dayOf(l: ReturnType<typeof life>, day: number) {
    const date = (d: number) => new Date(l.year, l.month, d, 10);
    const monthKey = (offset: number) => {
      const first = new Date(l.year, l.month + offset, 1);
      return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}`;
    };
    const known = l.bought.filter((b) => b.written <= day);
    const paidBills = l.bills.filter((b) => b.paidOn !== undefined && b.paidOn <= day);
    const records: Transaction[] = [
      ...known.map((b, i) => ({ ...spend(b.amount, date(b.on)), id: `x${i}`, categoryId: b.categoryId, createdAt: date(b.written), ...(b.byGoal ? { fromGoalAmount: b.byGoal } : {}) })),
      // What the goal paid comes back to the card it was paid from.
      ...known.filter((b) => b.byGoal).map((b, i) => ({ ...spend(b.byGoal, date(b.on)), id: `g${i}`, categoryId: b.categoryId, type: "income" as const, isGoalTransaction: true, contributionType: "withdrawal" as const })),
      ...paidBills.map((b) => ({ ...spend(b.paid, date(b.paidOn!)), id: `p${b.id}`, categoryId: "home", billId: b.id })),
    ];
    const payments = paidBills.map((b) => ({ id: `p${b.id}`, userId: "u", billId: b.id, periodKey: monthKey(0), amount: b.paid, paidDate: date(b.paidOn!) })) as unknown as BillPayment[];
    const bills = l.bills.map((b) =>
      computeBillStatus({ id: b.id, userId: "u", name: b.id, amount: b.amount, categoryId: "home", frequency: "monthly", isActive: true, dueDay: b.dueDay, createdAt: new Date(2026, 0, 1), anchorDate: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1) } as Bill, payments, date(day)),
    );
    const lines: BudgetLine[] = [
      { id: "food", label: "food", amount: l.food, kind: "expense", categoryIds: ["groceries", "dining"] },
      { id: "home", label: "home", amount: l.home, kind: "expense", categoryIds: ["home"] },
      { id: "plain", label: "plain", amount: l.plain, kind: "expense" },
      { id: "ski", label: "ski", amount: l.ski, kind: "expense", categoryIds: ["ski"], from: monthKey(l.skiRuns ? 0 : 1), to: monthKey(3) },
    ];
    const openingBalance = currentBalance(records, { amount: OPENING, date: date(1) });
    const plan = buildPlan({ bills, goals: [], incomes: [], lines, now: date(day), horizon: 2, openingBalance, skipIds: new Set<string>(), actuals: { transactions: records, debts: [], overrides: {} } });

    const toCome = l.days - day + 1;
    /** A day's share for each day to come, while there is money: `free` is the limit without its bills, `spent` what else it paid. */
    const aside = (free: number, spent: number) => {
      let purse = Math.max(free - spent, 0);
      let kept = 0;
      for (let d = 0; d < toCome; d++) {
        const share = Math.min(Math.max(free, 0) / l.days, purse);
        kept += share;
        purse -= share;
      }
      return kept;
    };
    const own = (...ids: string[]) => known.filter((b) => ids.includes(b.categoryId)).reduce((sum, b) => sum + b.amount - b.byGoal, 0);
    const billsPaid = paidBills.reduce((sum, b) => sum + b.paid, 0);
    const waiting = l.bills.filter((b) => !paidBills.includes(b)).reduce((sum, b) => sum + b.amount, 0);
    const money = OPENING - own("groceries", "dining", "home", "ski", "other") - billsPaid;
    const kept = { food: aside(l.food, own("groceries", "dining")), home: aside(l.home - billsPaid - waiting, own("home")), ski: l.skiRuns ? aside(l.ski, own("ski")) : 0 };
    const end = money - waiting - kept.food - kept.home - kept.ski - (l.plain * toCome) / l.days;
    // The next month whole: its two bills are inside the limit of the house, or cost more than it.
    const endNext = end - l.food - Math.max(l.home, l.bills[0].amount + l.bills[1].amount) - l.plain - l.ski;
    return { plan, openingBalance, money, kept, spentOnFood: own("groceries", "dining"), end, endNext, walked: plan.daily.balance[toCome - 1], walkedNext: plan.daily.balance[toCome - 1 + new Date(l.year, l.month + 2, 0).getDate()] };
  }

  // Played once, for all the checks below.
  let played: { l: ReturnType<typeof life>; days: ReturnType<typeof dayOf>[] }[];
  beforeAll(() => {
    played = Array.from({ length: 24 }, (_, seed) => life(seed + 1)).map((l) => ({ l, days: Array.from({ length: l.days }, (_, i) => dayOf(l, i + 1)) }));
  }, 60_000);

  it("falls on every length of month, with the season running and not, limits kept by the days, by what is left and passed", () => {
    expect(new Set(played.map(({ l }) => l.days))).toEqual(new Set([28, 29, 30, 31]));
    expect(new Set(played.map(({ l }) => l.skiRuns)).size).toBe(2);
    const food = played.flatMap(({ l, days }) => days.map(({ kept, spentOnFood }, i) => (spentOnFood >= l.food ? "passed" : kept.food < l.food - spentOnFood - 0.01 ? "days" : i > 0 ? "left" : "first")));
    expect(new Set(food)).toEqual(new Set(["first", "days", "left", "passed"]));
  });

  /** Half a cent for each of the three limits kept to the cent. */
  const CENTS = 3 * 0.005 + 1e-6;

  it("money left = opening − spent − bills waiting − what is kept, at the end of this month and of the next", () => {
    for (const { l, days } of played)
      for (const at of days) {
        expect(at.openingBalance).toBeCloseTo(at.money, 6);
        expect(Math.abs(at.walked - at.end)).toBeLessThan(CENTS);
        expect(Math.abs(at.walkedNext - at.endNext)).toBeLessThan(CENTS);
        for (const id of ["food", "home", "ski"] as const) {
          const row = at.plan.rows.find((r) => r.id === id)!;
          if (id === "ski" && !l.skiRuns) expect(row.kept).toBeUndefined();
          else expect(Math.abs(row.kept! - at.kept[id])).toBeLessThan(0.005 + 1e-6);
        }
      }
  });

  it("the rows add up to where the line ends", () => {
    for (const { days } of played)
      for (const { plan, openingBalance } of days) {
        const rows = plan.rows.reduce((sum, row) => sum + row.total, 0);
        expect(Math.abs(openingBalance + rows - plan.endingBalance)).toBeLessThan(0.005 * (plan.rows.length + 1) + 1e-6);
      }
  });

  it("a day with nothing written never lowers the month's end, and lifts it by one day's share at most", () => {
    let quiet = 0;
    for (const { l, days } of played) {
      const share = (l.food + l.home + l.plain + (l.skiRuns ? l.ski : 0)) / l.days;
      let before = days[0].walked;
      for (let day = 2; day <= l.days; day++) {
        const { walked } = days[day - 1];
        if (!l.bought.some((b) => b.written === day) && !l.bills.some((b) => b.paidOn === day)) {
          quiet++;
          expect(walked - before).toBeGreaterThan(-1e-6);
          expect(walked - before).toBeLessThan(share + 2 * CENTS);
        }
        before = walked;
      }
    }
    expect(quiet).toBeGreaterThan(200);
  });
});

describe("«~€/μέρα» of a limit, day after day", () => {
  const perDay = (day: number, records: Transaction[]) => budgetMonth([clothes], records.filter((tx) => (tx.date as Date) <= nov(day)), new Date(2026, 10, 1), nov(day)).rows[0].perDay;

  it("goes up the next day when nothing was spent", () => {
    expect(perDay(1, [])).toBe(10); // 300 ÷ 30
    expect(perDay(2, [])).toBe(round2(300 / 29));
    for (let day = 2; day <= 30; day++) expect(perDay(day, [])!).toBeGreaterThan(perDay(day - 1, [])!);
  });

  it("goes down the next day when more than the day's share was spent, stays when exactly it, and up when less", () => {
    expect(perDay(2, [spend(39, nov(1))])).toBe(9); // 261 ÷ 29
    expect(perDay(2, [spend(10, nov(1))])).toBe(10); // 290 ÷ 29
    expect(perDay(2, [spend(5, nov(1))])!).toBeGreaterThan(10);
  });

  it("is never negative: at the limit or past it there is none to show", () => {
    expect(perDay(15, [spend(300, nov(15))])).toBeUndefined();
    expect(perDay(15, [spend(340, nov(15))])).toBeUndefined();
    for (let day = 1; day <= 30; day++) for (const amount of [0, 0.01, 150, 299.99, 300, 1000]) expect(perDay(day, amount ? [spend(amount, nov(1))] : []) ?? 0).toBeGreaterThanOrEqual(0);
  });
});

// A bill in a limit's category is paid out of the limit, before it is paid as after: a limit of 200 with a 60 € bill in it
// costs 200 a month, not 260. On the 10th of November 21 of its 30 days are to come: of the 140 beside the bill, 98 are kept.
describe("a bill inside a limit's categories is paid out of the limit", () => {
  const home: BudgetLine = { id: "home", label: "Σπίτι", amount: 200, kind: "expense", categoryIds: ["home"] };
  const NOW = nov(10);
  const bill = (over: Partial<BillWithStatus> = {}): BillWithStatus =>
    ({ id: "net", userId: "u", name: "Ίντερνετ", amount: 60, categoryId: "home", frequency: "monthly", isActive: true, dueDay: 20, createdAt: new Date(2026, 0, 1), anchorDate: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), currentPeriodKey: "2026-11", isPaidThisPeriod: false, payments: [], monthlyEquivalent: 60, ...over }) as BillWithStatus;
  const at = (date: Date, amount: number, categoryId = "home"): Transaction => ({ ...spend(amount, date), id: `${categoryId}${date.getTime()}${amount}`, categoryId });

  const planWith = (bills: BillWithStatus[], transactions: Transaction[] = [], over: { horizon?: number; line?: BudgetLine; skip?: string[]; opening?: number } = {}) =>
    buildPlan({ bills, goals: [], incomes: [], lines: [over.line ?? home], now: NOW, horizon: over.horizon ?? 3, openingBalance: over.opening ?? OPENING, skipIds: new Set(over.skip ?? []), actuals: { transactions, debts: [], overrides: {} } });
  /** The balance at the end of a day, off the daily walk. */
  const endOf = (plan: ReturnType<typeof planWith>, y: number, m: number, d: number) => chartAt({ openingBalance: 0, plan }, new Date(y, m, d));

  it("takes 200 a month in all, not 260 — this month and the next ones", () => {
    const plan = planWith([bill()]);
    expect(plan.rows.map((r) => [r.id, r.total])).toEqual([["net", -240], ["home", -518]]); // November to February: 4 × 60, and 98 + 3 × (200 − 60)
    expect(endOf(plan, 2026, 10, 30)).toBe(OPENING - 158);
    expect(endOf(plan, 2026, 11, 31)).toBe(OPENING - 358);
    expect(endOf(plan, 2027, 0, 31)).toBe(OPENING - 558);
  });

  it("the day the bill is paid changes nothing further on: the chart no longer jumps up", () => {
    const before = planWith([bill()]);
    const paid = bill({ isPaidThisPeriod: true, payments: [{ id: "p", billId: "net", periodKey: "2026-11", amount: 60, paidDate: NOW }] as unknown as BillWithStatus["payments"] });
    const after = planWith([paid], [{ ...at(NOW, 60), billId: "net" }], { opening: OPENING - 60 });
    for (const [y, m, d] of [[2026, 10, 30], [2026, 11, 31], [2027, 0, 31]]) expect(endOf(after, y, m, d)).toBe(endOf(before, y, m, d));
  });

  /** The 60 € bill paid today for `amount`, with `spent` before it: the plan before and after. */
  const payToday = (amount: number, spent: number, over: { limit?: number; dueDay?: number } = {}) => {
    const line = { ...home, amount: over.limit ?? 200 };
    const records = spent ? [at(nov(5), spent)] : [];
    const due = { dueDay: over.dueDay ?? 20 };
    const paid = bill({ ...due, isPaidThisPeriod: true, payments: [{ id: "p", billId: "net", periodKey: "2026-11", amount, paidDate: NOW }] as unknown as BillWithStatus["payments"] });
    return { before: planWith([bill(due)], records, { line }), after: planWith([paid], [...records, { ...at(NOW, amount), billId: "net" }], { line, opening: OPENING - amount }) };
  };

  it("paid at its price, no balance changes from its due day on, whatever the limit has left, and until then only the 60 have gone", () => {
    for (const limit of [0, 45, 120, 333.33])
      for (const spent of [0, 17.35, 90, 260])
        for (const dueDay of [3, 10, 28]) {
          const { before, after } = payToday(60, spent, { limit, dueDay });
          const off = Array.from(before.daily.balance, (balance, day) => Math.abs(balance - after.daily.balance[day] - (day < dueDay - 10 ? 60 : 0)));
          expect(Math.max(...off)).toBeLessThan(1e-6);
        }
  });

  it("paid dearer or cheaper than planned, the limit takes up the difference: all of it when little is left, its share of the days otherwise", () => {
    const change = (amount: number, spent: number, limit?: number) => {
      const { before, after } = payToday(amount, spent, { limit });
      return round2(endOf(after, 2026, 10, 30) - endOf(before, 2026, 10, 30));
    };
    // Nothing else spent: 98 of 140 were kept (21 days of 30). At 80 they are 84 of 120, at 40 112 of 160: 20 € more cost 6, 20 less give 6.
    expect(change(80, 0)).toBe(-6);
    expect(change(40, 0)).toBe(6);
    // 100 spent: 40 were left and kept. At 80 there are 20, at 70 30: the month still ends 200 lower.
    expect(change(80, 100)).toBe(0);
    expect(change(70, 100)).toBe(0);
    // At 40, 60 are left and all kept: 160 × 21 ÷ 30 would be 112.
    expect(change(40, 100)).toBe(0);
    // The limit used up, or smaller than the bill: every euro shows.
    expect(change(80, 140)).toBe(-20);
    expect(change(80, 0, 50)).toBe(-20);
  });

  it("each month to come costs the more of the limit and its bills; this one what is billed and what is kept beside it", () => {
    // Worked out from the records and the bills alone.
    for (const limit of [0, 50, 60, 200, 333.33])
      for (const billed of [0.01, 60, 199.99, 240])
        for (const spent of [0, 30, 150, 260]) {
          const plan = planWith([bill({ amount: billed })], spent ? [at(nov(5), spent)] : [], { line: { ...home, amount: limit } });
          // What is still to leave: the spent has left already. Beside the bill, what is left or the share of 21 days in 30.
          const beside = Math.max(limit - billed, 0);
          const november = billed + Math.max(Math.min(beside - spent, (beside * 21) / 30), 0);
          const later = Math.max(limit, billed);
          expect(endOf(plan, 2026, 10, 30)).toBeCloseTo(OPENING - november, 2);
          expect(endOf(plan, 2027, 0, 31)).toBeCloseTo(OPENING - november - 2 * later, 2);
          // The rows say the same as the line: in, out and what is left.
          const rows = plan.rows.reduce((sum, row) => sum + row.total, 0);
          expect(Math.abs(OPENING + rows - plan.endingBalance)).toBeLessThan(0.02);
        }
  });

  it("leaves a bill of another category, and one switched off, out of the limit", () => {
    // All 200 beside the bill: 140 of November's are kept.
    expect(endOf(planWith([bill({ categoryId: "phone" })]), 2026, 11, 31)).toBe(OPENING - (60 + 140) - 260);
    expect(endOf(planWith([bill()], [], { skip: ["net"] }), 2026, 11, 31)).toBe(OPENING - 140 - 200);
    // The limit off: the bill alone.
    expect(endOf(planWith([bill()], [], { skip: ["home"] }), 2026, 11, 31)).toBe(OPENING - 2 * 60);
  });

  it("takes it only in the months it falls in: a bill every three months", () => {
    const water = bill({ id: "water", amount: 90, frequency: "monthly", intervalCount: 3, dueDay: 15, anchorDate: new Date(2026, 11, 1), createdAt: new Date(2026, 11, 1) });
    const plan = planWith([water], [], { horizon: 5 });
    const perMonth = planMonths(plan).slice(0, 5).map((m) => round2(m.lines));
    const billed = planMonths(plan).slice(0, 5).map((m) => round2(m.bills));
    // November has its 90 € bill, and of the 110 beside it the share of 21 days in 30: 77.
    perMonth.forEach((lines, i) => expect(round2(lines + billed[i])).toBe(i === 0 ? 167 : 200));
    expect(billed.filter((b) => b > 0).length).toBeGreaterThan(0);
  });

  it("a day's balance does not depend on how far ahead the plan looks", () => {
    const long = planWith([bill({ dueDay: 28 })], [at(nov(3), 41.7)], { horizon: 12 });
    for (const horizon of [1, 2, 3, 6]) {
      const short = planWith([bill({ dueDay: 28 })], [at(nov(3), 41.7)], { horizon });
      for (let day = 0; day <= short.days; day++) expect(short.daily.balance[day]).toBeCloseTo(long.daily.balance[day], 6);
    }
  });

  it("a season takes its bills in its own months only", () => {
    const winter: BudgetLine = { ...home, from: "2026-12", to: "2027-01" };
    const plan = planWith([bill()], [], { line: winter });
    expect(endOf(plan, 2026, 10, 30)).toBe(OPENING - 60);
    expect(endOf(plan, 2026, 11, 31)).toBe(OPENING - 260);
    expect(endOf(plan, 2027, 0, 31)).toBe(OPENING - 460);
  });

  it("says what of the limit waits for its bills, month by month", () => {
    const bills = [bill(), bill({ id: "tv", amount: 12.5 }), bill({ id: "phone", categoryId: "phone", amount: 30 })];
    const plan = planWith(bills);
    expect(billsStillInside(home, plan.events, bills, NOW)).toBe(72.5);
    expect(billsStillInside(home, plan.events, bills, new Date(2026, 11, 1))).toBe(72.5);
    expect(billsStillInside({ categoryIds: ["food"] }, plan.events, bills, NOW)).toBe(0);
    // With the limit's own row they make the month's 200.
    expect(round2(planMonths(plan)[1].lines + 72.5)).toBe(200);
  });
});
