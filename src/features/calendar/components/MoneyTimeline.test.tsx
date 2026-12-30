import { describe, it, expect, beforeAll, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { MoneyTimeline } from "./MoneyTimeline";
import { resolveIncomes } from "../../incomes/incomesUtils";
import { monthlySalary } from "../../../test/incomes";
import type { CalendarSources } from "../calendarDays";
import type { BillWithStatus } from "../../../shared/types/IndexTypes";

// Monday 26 October 2026: the salary of 1.450 on the 30th, the phone bill of 25 on the 28th and the rent of 400 on 1
// November.

const NOW = new Date(2026, 9, 26, 12);
const bill = (name: string, amount: number, dueDay: number) =>
  ({ id: name, userId: "u", name, amount, categoryId: "c", frequency: "monthly", dueDay, isActive: true, createdAt: new Date(2026, 0, 1), anchorDate: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), currentPeriodKey: "2026-10", isPaidThisPeriod: false, payments: [], monthlyEquivalent: amount }) as unknown as BillWithStatus;
const SALARY = monthlySalary(1450, 30);
const sources: CalendarSources = {
  now: NOW,
  bills: [bill("Phone", 25, 28), bill("Rent", 400, 1)],
  statuses: resolveIncomes([SALARY], { transactions: [], overrides: {}, now: NOW }, new Date(2026, 8, 1), new Date(2026, 11, 31)),
  incomeName: () => "Salary",
  oneOffs: [],
  debts: [],
  goalEvents: [],
  debtEvents: [],
};
const money = (n: number) => `€${n.toFixed(2)}`;
const tree = (side: "in" | "out" | "all") =>
  render(<MoneyTimeline side={side} sources={sources} first={new Date(2025, 9, 1)} last={new Date(2027, 9, 1)} formatCurrency={money} locale="en" />);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("money as a tree", () => {
  it("grows money in to the left of the trunk and money out to the right, this month first", () => {
    const { container } = tree("all");
    expect(screen.getByText("October 2026")).toBeInTheDocument();
    const left = [...container.querySelectorAll("[class*=_left_] li")].map((li) => li.textContent);
    const right = [...container.querySelectorAll("[class*=_right_] li")].map((li) => li.textContent);
    expect(left).toEqual([expect.stringMatching(/Salary.*\+€1450\.00/)]);
    // The last day on top: the phone of the 28th, then the rent of the 1st.
    expect(right).toEqual([expect.stringMatching(/Phone.*−€25\.00/), expect.stringMatching(/Rent.*−€400\.00/)]);
    // A second way: the totals over the trunk are the leaves added up.
    expect(screen.getByText("+€1450.00", { selector: "b" })).toBeInTheDocument();
    expect(screen.getByText(`−${money(25 + 400)}`, { selector: "b" })).toBeInTheDocument();
  });

  it("marks today on the trunk, though nothing lands on it", () => {
    tree("all");
    expect(screen.getByText("Today")).toBeInTheDocument();
  });

  it("runs from the month's last day down to its first, the coming days above today, on every side", async () => {
    const dates = () => [...document.querySelectorAll("[class*=_nodeDate_]")].map((n) => Number(n.textContent!.match(/\d+/)![0]));
    for (const [side, days] of [["all", [30, 28, 26, 1]], ["in", [30, 26]], ["out", [28, 26, 1]]] as const) {
      const { unmount } = tree(side);
      expect(dates()).toEqual(days);
      unmount();
    }
    // A month still to come, too: November's pay of the 30th over its phone and its rent.
    tree("all");
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(dates()).toEqual([30, 28, 1]);
  });

  it("draws today from the start in a month with many days to come, and leaves the first days for later", async () => {
    // 2 October, a bill on each of its 31 days: thirty stand from the 31st down to today, one waits.
    const now = new Date(2026, 9, 2, 12);
    const daily = Array.from({ length: 31 }, (_, i) => bill(`Bill ${i + 1}`, i + 1, i + 1));
    render(<MoneyTimeline side="out" sources={{ ...sources, now, bills: daily }} first={new Date(2025, 9, 1)} last={new Date(2027, 9, 1)} formatCurrency={money} locale="en" />);
    const names = () => screen.getAllByText(/^Bill \d+$/).map((n) => n.textContent);
    const down = (to: number) => Array.from({ length: 32 - to }, (_, i) => `Bill ${31 - i}`);
    expect(names()).toEqual(down(2));
    expect(screen.getByText("Today")).toBeInTheDocument();
    // The month's total is the whole month's, drawn or not: 1 + 2 + … + 31.
    expect(screen.getByText(`−${money((31 * 32) / 2)}`, { selector: "b" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show 1 more day" }));
    expect(names()).toEqual(down(1));
    expect(screen.queryByRole("button", { name: /more day/ })).toBeNull();
  });

  it("goes down to today only when asked, from this month and from another", async () => {
    const went = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      went(this.textContent);
    };
    tree("all");
    expect(went).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Back to today" }));
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(went).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Back to today" }));
    expect(went.mock.calls).toEqual([[expect.stringMatching(/^Today/)], [expect.stringMatching(/^Today/)]]);
  });

  it("offers no way to today when it is the first day on top", () => {
    render(<MoneyTimeline side="out" sources={{ ...sources, now: new Date(2026, 9, 29, 12) }} first={new Date(2025, 9, 1)} last={new Date(2027, 9, 1)} formatCurrency={money} locale="en" />);
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back to today" })).toBeNull();
  });

  it("shows only money in on «Έσοδα», and only money out on «Πάγια»", () => {
    const { container, unmount } = tree("in");
    expect(container.textContent).toContain("Salary");
    expect(container.textContent).not.toContain("Rent");
    unmount();
    const out = tree("out");
    expect(out.container.textContent).toContain("Rent");
    expect(out.container.textContent).not.toContain("Salary");
  });

  it("keeps one side for each way, whichever kind it holds: in all left, out all right", () => {
    const incomes = tree("in");
    expect(incomes.container.querySelectorAll("[class*=_right_] li")).toHaveLength(0);
    expect(incomes.container.querySelectorAll("[class*=_left_] li").length).toBeGreaterThan(0);
    incomes.unmount();
    const bills = tree("out");
    expect(bills.container.querySelectorAll("[class*=_left_] li")).toHaveLength(0);
    expect(bills.container.querySelectorAll("[class*=_right_] li")).toHaveLength(2);
  });

  it("shows one month, and the figures that month adds up to", async () => {
    tree("out");
    // October alone: the 400 rent of the 1st and the 25 phone of the 28th —
    // worked out a second way, 425 against the sum of the two leaves below.
    expect(screen.getByText("October 2026")).toBeInTheDocument();
    expect(screen.getByText(`−${money(425)}`, { selector: "b" })).toBeInTheDocument();
    expect(screen.getByText("Rent")).toBeInTheDocument();
    expect(screen.getByText("Phone")).toBeInTheDocument();
  });

  it("offers no period to choose — one month, stepped with the arrows (owner, 2026-11-24)", async () => {
    tree("all");
    expect(screen.queryByRole("group", { name: "Period" })).toBeNull();
    expect(screen.queryByRole("button", { name: /3 months|6 months|^Year/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to today" }));
    // The whole of October: the rent of the 1st, unpaid and so late; the phone; the salary.
    expect(screen.getByText("October 2026")).toBeInTheDocument();
    const rent = screen.getByText("Rent").closest("li")!;
    expect(rent).toHaveTextContent("to pay");
    expect(screen.getByText("Phone")).toBeInTheDocument();
    expect(screen.getByText(`−${money(400 + 25)}`, { selector: "b" })).toBeInTheDocument();
  });

  it("goes no further than the sources reach, either way", async () => {
    render(<MoneyTimeline side="all" sources={sources} first={new Date(2026, 9, 1)} last={new Date(2026, 10, 1)} formatCurrency={money} locale="en" />);
    // October is the first month: no way back. November is the last: one step on, then none.
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
  });

  it("weighs each leaf by what it wants: to pay, to come, or done", async () => {
    tree("out");
    // The phone bill on the 28th, two days off: to come, and how soon.
    const phone = screen.getByText("Phone").closest("li")!;
    expect(phone.className).toMatch(/_upcoming_/);
    expect(phone.className).not.toMatch(/_late_/);
    expect(phone).toHaveTextContent("to come · in 2 days");
    // The rent of the 1st, unpaid: late, and filled so.
    const rent = screen.getByText("Rent").closest("li")!;
    expect(rent.className).toMatch(/_late_/);
    expect(rent).toHaveTextContent("to pay");
  });

  it("says a goal's money for today is to put in, not to pay", () => {
    const withGoal = { ...sources, goalEvents: [{ kind: "goal" as const, label: "Trip", goalId: "trip", amount: -100, date: new Date(2026, 9, 26) }] };
    render(<MoneyTimeline side="out" sources={withGoal} first={new Date(2025, 9, 1)} last={new Date(2027, 9, 1)} formatCurrency={money} locale="en" />);
    expect(screen.getByText("Trip").closest("li")).toHaveTextContent("to put in today");
  });

  it("holds the bills alone on «Πάγια», under their own name", () => {
    const withGoal = { ...sources, goalEvents: [{ kind: "goal" as const, label: "Trip", goalId: "trip", amount: -100, date: new Date(2026, 9, 27) }] };
    render(<MoneyTimeline side="out" kinds={["bill"]} sources={withGoal} first={new Date(2025, 9, 1)} last={new Date(2027, 9, 1)} formatCurrency={money} locale="en" />);
    expect(screen.getByText("Bills timeline")).toBeInTheDocument();
    expect(screen.getByText("Phone")).toBeInTheDocument();
    expect(screen.queryByText("Trip")).toBeNull();
  });
});
