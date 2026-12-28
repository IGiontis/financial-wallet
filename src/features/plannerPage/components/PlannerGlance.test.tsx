import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { PlannerGlance } from "./PlannerGlance";
import { buildPlan } from "../plannerUtils";
import { horizonForMonth, monthRange, planMonth } from "../planMonthView";
import { PAYDAY_HORIZON, paydayOutlook } from "../../overview/overviewTabs";
import { monthlySalary } from "../../../test/incomes";

// The phone's top: two figures, the lowest, and the whole of it one tap away.
// Thursday 24 September 2026: 1.000 in hand, pay of 1.450 on the 30th, 300 a month of one's own.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const NOV = new Date(2026, 10, 1);
const planOf = (horizon: number, openingBalance = 1000) =>
  buildPlan({ bills: [], goals: [], lines: [{ id: "own", label: "Mine", amount: 300, kind: "expense" }], incomes: [monthlySalary(1450, 30, { start: "2026-09" })], openingBalance, horizon, now: NOW });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

function open(over: Partial<Parameters<typeof PlannerGlance>[0]> = {}, balance = 1000) {
  const said = { onHorizon: vi.fn(), onOpen: vi.fn(), onView: vi.fn(), onMonth: vi.fn() };
  const month = over.month ?? SEP;
  render(
    <PlannerGlance
      plan={planOf(1, balance)}
      outlook={paydayOutlook(planOf(PAYDAY_HORIZON, balance), NOW)}
      horizon={1}
      scenario={false}
      questions={0}
      now={NOW}
      formatCurrency={(n) => `€${n.toFixed(2)}`}
      locale="en"
      view="range"
      month={month}
      months={monthRange(NOW)}
      monthData={planMonth(planOf(horizonForMonth(month, NOW)!, balance), month)}
      {...said}
      {...over}
    />,
  );
  return said;
}
const figure = (label: string) => screen.getByText(label).nextElementSibling;

describe("the phone's top", () => {
  it("of the period: what there is, what it ends with, the lowest in between", () => {
    open();
    expect(figure("You have")).toHaveTextContent("€1000.00");
    expect(figure("You end with")).toHaveTextContent("€3530.00");
    expect(1000 + 2 * 1450 - 7 * 10 - 300).toBe(3530);
    // Six days of 10 before the pay.
    expect(screen.getByText("Lowest: €940.00")).toBeInTheDocument();
    expect(screen.queryByText("Until payday")).not.toBeInTheDocument();
  });

  it("of one month: its start and its end, with the months either side", async () => {
    const { onMonth } = open({ view: "month", month: NOV });
    // October ends on 3.530; November adds 1.450 − 300.
    expect(figure("Month starts with")).toHaveTextContent("€3530.00");
    expect(figure("Month ends with")).toHaveTextContent("€4680.00");
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(onMonth).toHaveBeenCalledExactlyOnceWith(new Date(2026, 11, 1));
  });

  it("another length is asked for without opening anything", async () => {
    const { onHorizon } = open();
    await userEvent.click(screen.getByRole("button", { name: "6m" }));
    expect(onHorizon).toHaveBeenCalledExactlyOnceWith(6);
  });

  it("a figure of your own says so, and a line under zero is red", () => {
    open({ scenario: true }, 20);
    expect(figure("If you had")).toHaveTextContent("€20.00");
    const lowest = screen.getByText("Lowest: €-40.00");
    expect(lowest).toHaveStyle({ color: "var(--color-expense-text)" });
    expect(document.querySelector("polyline")).toHaveAttribute("stroke", "var(--color-expense)");
  });

  it("the pay waiting for an answer is one tap away", async () => {
    const { onOpen } = open({ questions: 1 });
    await userEvent.click(screen.getByRole("button", { name: "1 income needs an answer" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("questions");
  });

  it("«Bigger» opens the four figures, the chart and «Month», and closes again", async () => {
    const { onOpen, onView } = open();
    await userEvent.click(screen.getByRole("button", { name: "Bigger" }));
    const big = within(screen.getByRole("dialog"));
    expect(big.getByRole("img", { name: "What is left, day by day" })).toBeInTheDocument();
    await userEvent.click(big.getByRole("button", { name: "Until payday: €940.00, details" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("payday");
    await userEvent.click(big.getByRole("button", { name: "Month" }));
    expect(onView).toHaveBeenCalledExactlyOnceWith("month");
  });
});
