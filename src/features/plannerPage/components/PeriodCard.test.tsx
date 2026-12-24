import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { PeriodCard } from "./PeriodCard";
import { buildPlan, type PlanInput } from "../plannerUtils";
import { computeBillStatus } from "../../bills/billsUtils";
import { monthlyIncome, monthlySalary } from "../../../test/incomes";
import { formatWeekdayDay } from "../../../shared/utils/dates";
import type { Bill, DebtWithStatus, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";

// «The whole period»: what you end with, whether you go under on the way, and the
// subtraction behind it. Thursday 24 September 2026, to 31 October.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const euro = (n: number) => `€${n.toFixed(2)}`;
const day = (month: number, date: number) => formatWeekdayDay(new Date(2026, month, date), "en");
const rent = computeBillStatus({ id: "rent", userId: "u", name: "Rent", amount: 400, categoryId: "c", frequency: "monthly", dueDay: 28, isActive: true, anchorDate: SEP, createdAt: SEP, updatedAt: SEP } as Bill, [], NOW);
const goal = { id: "goal", userId: "u", name: "Savings", goalType: "targeted", targetPeriod: "monthly", monthlyRequired: 100, currentPeriodSaved: 100, isActive: true, isCompleted: false, createdAt: SEP, updatedAt: SEP } as unknown as InvestmentGoalWithStats;
const debt = { id: "iou", userId: "u", person: "Nikos", direction: "owed_by_me", amount: 50, paid: 0, remaining: 50, payments: [], isSettled: false, date: SEP, dueDate: new Date(2026, 9, 15), createdAt: SEP, updatedAt: SEP } as unknown as DebtWithStatus;
const salary = monthlySalary(1450, 30);

const planOf = (over: Partial<PlanInput> = {}) => buildPlan({ bills: [rent], goals: [goal], debts: [debt], incomes: [salary, monthlyIncome("tips", "Tips", 60.5, 5)], lines: [{ id: "own", label: "Mine", amount: 300, kind: "expense" }], openingBalance: 1000, horizon: 1, now: NOW, ...over });
function open(plan = planOf(), over: Partial<Parameters<typeof PeriodCard>[0]> = {}) {
  const onHorizon = vi.fn();
  render(<PeriodCard plan={plan} horizon={1} onHorizon={onHorizon} scenario={false} formatCurrency={euro} locale="en" inSheet {...over} />);
  return onHorizon;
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
    expect(line("Money you have today")).toBe("€1000.00");
    expect(line("Coming in · 2 salaries")).toBe("+€2960.50");
    expect(line("Going out")).toBe("−€1320.00");
    expect(line("You end with")).toBe("€2640.50");
    expect(2 * 1450 + 60.5).toBe(2960.5);
    expect(2 * 400 + 100 + 50 + 70 + 300).toBe(1320);
    expect(1000 + 2960.5 - 1320).toBe(2640.5);
    expect(screen.getByText(`on ${day(9, 31)}`)).toBeInTheDocument();
    expect(screen.getByText("The months leave +€1640.50 (not counting the €1000.00 you have)")).toBeInTheDocument();
  });

  it("says what the two sides are made of, parts that add up to each", () => {
    open();
    expect(screen.getByText("Salary €2900.00 · other €60.50")).toBeInTheDocument();
    const parts = screen.getByText(/^Bills €/).textContent!;
    expect(parts).toBe("Bills €800.00 · Goals €100.00 · Debts €50.00 · Mine €370.00");
    expect([...parts.matchAll(/€([\d.]+)/g)].reduce((sum, m) => sum + Number(m[1]), 0)).toBe(1320);
  });

  it("leaves out the parts there are none of", () => {
    open(planOf({ goals: [], debts: [], lines: [], incomes: [salary] }));
    expect(screen.getByText("Bills €800.00")).toBeInTheDocument();
    expect(screen.queryByText(/^Salary €/)).not.toBeInTheDocument();
  });

  it("with no salary names none", () => {
    open(planOf({ incomes: [monthlyIncome("tips", "Tips", 60.5, 5)] }));
    expect(line("Coming in")).toBe("+€60.50");
    expect(screen.queryByText(/salar/)).not.toBeInTheDocument();
  });

  it("nothing coming, nothing going: no parts, no signs", () => {
    open(planOf({ bills: [], goals: [], debts: [], lines: [], incomes: [] }));
    expect(line("Coming in")).toBe("€0.00");
    expect(line("Going out")).toBe("€0.00");
    expect(line("You end with")).toBe("€1000.00");
  });

  it("from a figure of your own, says so", () => {
    open(planOf({ openingBalance: 1500 }), { scenario: true });
    expect(line("If you had")).toBe("€1500.00");
    expect(screen.queryByText("Money you have today")).not.toBeInTheDocument();
  });
});

describe("whether you go under", () => {
  it("never: the lowest it goes, and when", () => {
    open(planOf({ goals: [], debts: [], lines: [] }));
    expect(screen.getByText("You never go below zero")).toBeInTheDocument();
    expect(screen.getByText(`Lowest point €600.00 · ${day(8, 28)}`)).toBeInTheDocument(); // 1.000 − 400
  });

  it("under and back: from which day, for what, and the deepest on its own day", () => {
    // 300 − 5 × 10 − 400 = −150 on the 28th, −160 on the 29th; the pay on the 30th lifts it.
    open(planOf({ openingBalance: 300, goals: [], debts: [], incomes: [salary] }));
    expect(screen.getByText("You go below zero, then come back")).toBeInTheDocument();
    expect(screen.getByText(`Below zero from ${day(8, 28)}, at “Rent” · lowest €-160.00 on ${day(8, 29)}`)).toBeInTheDocument();
  });

  it("ending under, by a slow drain no bill is to blame for", () => {
    // 65 at 10 a day: under on the seventh day, the 30th; 31 days of 300 more by the end.
    open(planOf({ openingBalance: 65, bills: [], goals: [], debts: [], incomes: [] }));
    expect(screen.getByText("You end below zero")).toBeInTheDocument();
    expect(screen.getByText(`Below zero from ${day(8, 30)} · lowest €-305.00 on ${day(9, 31)}`)).toBeInTheDocument();
    expect(line("You end with")).toBe("€-305.00"); // 65 − 70 − 300
  });
});

describe("month by month", () => {
  it("in the sheet the months hand on to each other, to the figure at the top", () => {
    open();
    const september = screen.getByRole("region", { name: "September 2026" });
    const october = screen.getByRole("region", { name: "October 2026" });
    // September: 1.000 + 1.450 − 400 − 70; October: + 1.450 + 60,50 − 400 − 100 − 50 − 300.
    expect(september).toHaveTextContent("€1000.00 → €1980.00");
    expect(october).toHaveTextContent("€1980.00 → €2640.50");
  });

  it("as a card of the page, the horizon is chosen on it and the months open bigger", async () => {
    const onHorizon = open(planOf(), { inSheet: undefined });
    await userEvent.click(screen.getByRole("button", { name: "1y" }));
    expect(onHorizon).toHaveBeenCalledExactlyOnceWith(12);
    expect(screen.queryByRole("region", { name: "October 2026" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Where the balance comes from" }));
    expect(within(screen.getByRole("dialog")).getByRole("region", { name: "October 2026" })).toHaveTextContent("€1980.00 → €2640.50");
  });
});
