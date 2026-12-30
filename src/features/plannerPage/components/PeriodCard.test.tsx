import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import { PeriodCard } from "./PeriodCard";
import { buildPlan, type PlanInput } from "../plannerUtils";
import { computeBillStatus } from "../../bills/billsUtils";
import { monthlyIncome, monthlySalary } from "../../../test/incomes";
import { formatDay, formatDayShort } from "../../../shared/utils/dates";
import type { Bill, DebtWithStatus, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";

// «The whole period»: what you end with, whether you go under on the way, and the
// subtraction behind it. Thursday 24 September 2026, to 31 October.

const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const euro = (n: number) => `€${n.toFixed(2)}`;
const day = (month: number, date: number) => formatDayShort(new Date(2026, month, date), "en");
const rent = computeBillStatus({ id: "rent", userId: "u", name: "Rent", amount: 400, categoryId: "c", frequency: "monthly", dueDay: 28, isActive: true, anchorDate: SEP, createdAt: SEP, updatedAt: SEP } as Bill, [], NOW);
const goal = { id: "goal", userId: "u", name: "Savings", goalType: "targeted", targetPeriod: "monthly", monthlyRequired: 100, currentPeriodSaved: 100, isActive: true, isCompleted: false, createdAt: SEP, updatedAt: SEP } as unknown as InvestmentGoalWithStats;
const debt = { id: "iou", userId: "u", person: "Nikos", direction: "owed_by_me", amount: 50, paid: 0, remaining: 50, payments: [], isSettled: false, date: SEP, dueDate: new Date(2026, 9, 15), createdAt: SEP, updatedAt: SEP } as unknown as DebtWithStatus;
const salary = monthlySalary(1450, 30);

const planOf = (over: Partial<PlanInput> = {}) => buildPlan({ bills: [rent], goals: [goal], debts: [debt], incomes: [salary, monthlyIncome("tips", "Tips", 60.5, 5)], lines: [{ id: "own", label: "Mine", amount: 300, kind: "expense" }], openingBalance: 1000, horizon: 1, now: NOW, ...over });
function open(plan = planOf(), over: Partial<Parameters<typeof PeriodCard>[0]> = {}) {
  render(<PeriodCard plan={plan} scenario={false} formatCurrency={euro} locale="en" {...over} />);
}
/** A line of the subtraction: its name, and the figure beside it. */
const line = (name: string | RegExp) => screen.getAllByText(name).map((el) => el.nextElementSibling?.textContent).filter(Boolean).at(-1);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

describe("what you end with", () => {
  it("is the subtraction under it: what you have, plus what comes, less what goes", () => {
    open();
    // In: 2 × 1.450 + 60,50. Out: 2 × 400, the goal's October 100, 50 owed, 7 days of 10 and October's 300.
    expect(line("You have")).toBe("€1000.00");
    expect(screen.getAllByText("Coming in")[0].nextElementSibling).toHaveTextContent("+€2960.50");
    expect(screen.getAllByText("Going out")[0].nextElementSibling).toHaveTextContent("−€1320.00");
    expect(line("You end with")).toBe("€2640.50");
    expect(2 * 1450 + 60.5).toBe(2960.5);
    expect(2 * 400 + 100 + 50 + 70 + 300).toBe(1320);
    expect(1000 + 2960.5 - 1320).toBe(2640.5);
  });

  it("nothing coming, nothing going: no signs", () => {
    open(planOf({ bills: [], goals: [], debts: [], lines: [], incomes: [] }));
    expect(line("Coming in")).toBe("€0.00"); // the month row, as the subtraction
    expect(line("Going out")).toBe("€0.00");
    expect(line("You end with")).toBe("€1000.00");
  });

  it("from a figure of your own, says so", () => {
    open(planOf({ openingBalance: 1500 }), { scenario: true });
    expect(line("If you had")).toBe("€1500.00");
    expect(screen.queryByText("You have")).not.toBeInTheDocument();
  });
});

describe("whether you go under", () => {
  /** The box's facts: the name of each, and what it says. */
  const facts = () => screen.getAllByRole("term").map((el) => [el.textContent, el.nextElementSibling!.textContent]);

  it("never: the lowest it goes, and when", () => {
    open(planOf({ goals: [], debts: [], lines: [] }));
    expect(screen.getByText("You never go below zero")).toBeInTheDocument();
    expect(facts()).toEqual([["Lowest", `€600.00 · ${day(8, 28)}`]]); // 1.000 − 400
  });

  it("under and back: from which day, for what, and the deepest on its own day", () => {
    // 300 − 5 × 10 − 400 = −150 on the 28th, −160 on the 29th; the pay on the 30th lifts it.
    open(planOf({ openingBalance: 300, goals: [], debts: [], incomes: [salary] }));
    expect(screen.getByText("You drop below zero")).toBeInTheDocument();
    expect(facts()).toEqual([
      ["From", `${day(8, 28)} · Rent`],
      ["Lowest", `−€160.00 · ${day(8, 29)}`],
    ]);
  });

  it("ending under, by a slow drain no bill is to blame for", () => {
    // 65 at 10 a day: under on the seventh day, the 30th; 31 days of 300 more by the end.
    open(planOf({ openingBalance: 65, bills: [], goals: [], debts: [], incomes: [] }));
    expect(screen.getByText("You end below zero")).toBeInTheDocument();
    expect(facts()).toEqual([
      ["From", day(8, 30)],
      ["Lowest", `−€305.00 · ${day(9, 31)}`],
    ]);
    expect(line("You end with")).toBe("−€305.00"); // 65 − 70 − 300
  });
});

describe("month by month", () => {
  it("the months hand on to each other, to the figure at the top", () => {
    open();
    const september = screen.getByRole("region", { name: "September 2026" });
    const october = screen.getByRole("region", { name: "October 2026" });
    // September: 1.000 + 1.450 − 400 − 70; October: + 1.450 + 60,50 − 400 − 100 − 50 − 300.
    expect(september).toHaveTextContent("at the end €1980.00");
    expect(october).toHaveTextContent("at the end €2640.50");
    expect(line("You end with")).toBe("€2640.50");
  });
});

describe("the days", () => {
  it("from today to the last one; past a year ahead a day carries its year", () => {
    open(planOf({ horizon: 15 }));
    expect(screen.getByText(`${day(8, 24)} – ${formatDay(new Date(2027, 11, 31), "en")}`)).toBeInTheDocument();
  });
});
