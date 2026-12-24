import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { PlannerTiles } from "./PlannerTiles";
import { buildPlan, type PlanInput } from "../plannerUtils";
import { horizonForMonth, monthRange, planMonth } from "../planMonthView";
import { PAYDAY_HORIZON, paydayOutlook } from "../../overview/overviewTabs";
import { computeBillStatus } from "../../bills/billsUtils";
import { incomeOccurrenceKey } from "../../incomes/incomesUtils";
import { SALARY_ID, monthlySalary } from "../../../test/incomes";
import { formatDayShort, formatWeekdayDay } from "../../../shared/utils/dates";
import type { Bill } from "../../../shared/types/IndexTypes";

// The Planner at a glance: four figures of the period, or of one month, and the line under them.
// Thursday 24 September 2026: 1.000 in hand, pay of 1.450 on the 30th, rent of 400 on the 28th, 300 a month of one's own.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const euro = (n: number) => `€${n.toFixed(2)}`;
const day = (month: number, date: number) => formatWeekdayDay(new Date(2026, month, date), "en");
const rent = computeBillStatus({ id: "rent", userId: "u", name: "Rent", amount: 400, categoryId: "c", frequency: "monthly", dueDay: 28, isActive: true, anchorDate: SEP, createdAt: SEP, updatedAt: SEP } as Bill, [], NOW);
const planOf = (over: Partial<PlanInput> = {}) =>
  buildPlan({ bills: [rent], goals: [], lines: [{ id: "own", label: "Mine", amount: 300, kind: "expense" }], incomes: [monthlySalary(1450, 30, { start: "2026-09" })], openingBalance: 1000, horizon: 1, now: NOW, actuals: { transactions: [], debts: [], overrides: {} }, ...over });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

function open(over: Partial<Parameters<typeof PlannerTiles>[0]> = {}, input: Partial<PlanInput> = {}) {
  const said = { onHorizon: vi.fn(), onOpen: vi.fn(), onView: vi.fn(), onMonth: vi.fn() };
  const month = over.month ?? SEP;
  const monthPlan = planOf({ ...input, horizon: horizonForMonth(month, NOW)! });
  render(
    <PlannerTiles
      plan={planOf(input)}
      outlook={paydayOutlook(planOf({ ...input, horizon: PAYDAY_HORIZON }), NOW)}
      horizon={1}
      scenario={false}
      questions={0}
      now={NOW}
      formatCurrency={euro}
      locale="en"
      view="range"
      month={month}
      months={monthRange(NOW)}
      monthData={planMonth(monthPlan, month)}
      {...said}
      {...over}
    />,
  );
  return said;
}
/** A tile: its figure, and the line under it when it has one. */
const tile = (label: string) => {
  const box = screen.getByText(label).closest("[class*=_tile_]")!;
  return [...box.children].slice(1).map((el) => el.textContent);
};
const NOV = new Date(2026, 10, 1);

describe("the period's four figures", () => {
  it("each on the day it is true", () => {
    open();
    expect(tile("You have")).toEqual(["€1000.00", "banks and cash"]);
    // 1.000 − 400 − 6 × 10 on the eve of pay, which is the lowest too.
    expect(tile("Until payday")).toEqual(["€540.00", day(8, 29)]);
    expect(tile("Lowest point")).toEqual(["€540.00", day(8, 29)]);
    // 1.000 + 2 × 1.450 − 2 × 400 − 70 − 300.
    expect(tile("You end with")).toEqual(["€2730.00", day(9, 31)]);
    expect(1000 + 2900 - 800 - 370).toBe(2730);
  });

  it("no pay day known: to the end of the month, dated that day", () => {
    open({}, { incomes: [] });
    expect(tile("Until the month ends")).toEqual(["€530.00", day(8, 30)]); // 1.000 − 400 − 70
    expect(screen.queryByText("Until payday")).not.toBeInTheDocument();
  });

  it("pay that is late has no evening before it: today, with what there is", () => {
    // September's 20th gone, still waited for: held on today.
    const key = incomeOccurrenceKey(SALARY_ID, "2026-09-20");
    open({}, { incomes: [monthlySalary(1450, 20, { start: "2026-09" })], actuals: { transactions: [], debts: [], overrides: { [key]: { state: "waiting" } } } });
    expect(tile("Until payday")).toEqual(["€1000.00", day(8, 24)]);
  });

  it("from a figure of your own, the first tile says so", () => {
    open({ scenario: true }, { openingBalance: 1500 });
    expect(tile("If you had")).toEqual(["€1500.00", "your own figure"]);
    expect(screen.queryByText("You have")).not.toBeInTheDocument();
  });

  it("the pay day and the end each open their own working; the others are only read", async () => {
    const { onOpen } = open();
    const eyes = screen.getAllByRole("button", { name: /, details$/ });
    expect(eyes.map((b) => b.getAttribute("aria-label"))).toEqual(["Until payday: €540.00, details", "You end with: €2730.00, details"]);
    for (const eye of eyes) await userEvent.click(eye);
    expect(onOpen.mock.calls).toEqual([["payday"], ["period"]]);
  });

  it("another length is asked for from the pills", async () => {
    const { onHorizon } = open();
    await userEvent.click(screen.getByRole("button", { name: "6m" }));
    expect(onHorizon).toHaveBeenCalledExactlyOnceWith(6);
  });
});

describe("pay waiting for an answer", () => {
  it("one line says how many and opens them", async () => {
    const { onOpen } = open({ questions: 2 });
    await userEvent.click(screen.getByRole("button", { name: "2 incomes need an answer" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("questions");
  });

  it("none waiting, no line", () => {
    open();
    expect(screen.queryByText(/needs? an answer/)).not.toBeInTheDocument();
  });
});

describe("one month", () => {
  it("is asked for by name", async () => {
    const { onView } = open();
    await userEvent.click(screen.getByRole("button", { name: "Month" }));
    expect(onView).toHaveBeenCalledExactlyOnceWith("month");
  });

  it("November: what it starts with, plus what comes, less what goes, is what it ends with", () => {
    open({ view: "month", month: NOV });
    const [start] = tile("Month starts with");
    const [coming] = tile("Coming in");
    const [going] = tile("Going out");
    const [end] = tile("Month ends with");
    // October closed on 2.730; November: + 1.450 − 400 − 300.
    expect([start, coming, going, end]).toEqual(["€2730.00", "+€1450.00", "−€700.00", "€3480.00"]);
    expect(2730 + 1450 - 700).toBe(3480);
    // 2.730 − 28 × 10 − 400 − 10 on the 29th, the evening before pay.
    expect(screen.getByText(`Lowest in the month: €2040.00 on ${day(10, 29)}`)).toBeInTheDocument();
    expect(screen.queryByText("You end with")).not.toBeInTheDocument();
  });

  it("this month starts from today", () => {
    open({ view: "month" });
    expect(tile("From today")).toEqual(["€1000.00"]);
    expect(tile("Month ends with")).toEqual(["€1980.00"]); // 1.000 + 1.450 − 400 − 70
  });

  it("steps either way, not before this month nor past the farthest", async () => {
    const { onMonth } = open({ view: "month", month: NOV });
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(onMonth.mock.calls).toEqual([[new Date(2026, 9, 1)], [new Date(2026, 11, 1)]]);
  });

  it("this month has nothing before it", () => {
    open({ view: "month" });
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next month" })).toBeEnabled();
  });

  it("ten years on there is nothing after it", () => {
    open({ view: "month", month: monthRange(NOW).last });
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
  });

  it("picked by name, a month already gone becomes this one", async () => {
    const { onMonth } = open({ view: "month", month: NOV });
    await userEvent.click(screen.getByRole("button", { name: "November 2026 — pick another month" }));
    await userEvent.click(screen.getByRole("combobox", { name: "Month" }));
    await userEvent.click(screen.getByRole("option", { name: "March" }));
    expect(onMonth).toHaveBeenLastCalledWith(SEP);
    await userEvent.click(screen.getByRole("combobox", { name: "Year" }));
    await userEvent.click(screen.getByRole("option", { name: "2028" }));
    expect(onMonth).toHaveBeenLastCalledWith(new Date(2028, 10, 1));
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: "November 2026 — pick another month" })).toBeInTheDocument();
  });

  it("what comes in opens as the list it is made of", async () => {
    open({ view: "month", month: NOV });
    await userEvent.click(screen.getByRole("button", { name: "Going out: −€700.00, details" }));
    const rows = within(screen.getByRole("dialog")).getAllByTestId("flow-item").map((r) => Number(r.lastElementChild!.textContent!.replace(/[^\d.]/g, "")));
    expect(rows.sort((a, b) => b - a)).toEqual([400, 300]);
  });
});

describe("the line under the figures", () => {
  it("runs from today to the period's last day, and opens as a list of its days", async () => {
    open();
    expect(screen.getByText("today")).toBeInTheDocument();
    expect(screen.getByText(formatDayShort(new Date(2026, 9, 31), "en"))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Day by day" }));
    expect(within(screen.getByRole("dialog")).getAllByText("Rent")).toHaveLength(2);
  });

  it("of one month is that month's: to its last day, and only its own days in the list", async () => {
    open({ view: "month", month: NOV });
    expect(screen.getByText(formatDayShort(new Date(2026, 10, 30), "en"))).toBeInTheDocument();
    expect(screen.queryByText(formatDayShort(new Date(2026, 9, 31), "en"))).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Day by day" }));
    expect(within(screen.getByRole("dialog")).getAllByText("Rent")).toHaveLength(1);
  });

  it("a month to come starts on its first day, not «today»", () => {
    open({ view: "month", month: NOV });
    expect(screen.queryByText("today")).not.toBeInTheDocument();
    expect(screen.getByText(formatDayShort(new Date(2026, 10, 1), "en"))).toBeInTheDocument();
  });
});
