import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import i18n from "../../../i18n";
import { BalanceSheet } from "./BalanceSheet";
import { buildPlan } from "../plannerUtils";
import { computeBillStatus } from "../../bills/billsUtils";
import { monthlySalary } from "../../../test/incomes";
import { formatWeekdayDay } from "../../../shared/utils/dates";
import type { Bill } from "../../../shared/types/IndexTypes";

// The line opened: a box a day. Thursday 24 September 2026: 300 in hand, rent of 400 on the 28th, pay of 1.450 on the 30th,
// 300 a month of one's own.

const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const euro = (n: number) => `€${n.toFixed(2)}`;
const day = (date: number) => formatWeekdayDay(new Date(2026, 8, date), "en");
const rent = computeBillStatus({ id: "rent", userId: "u", name: "Rent", amount: 400, categoryId: "c", frequency: "monthly", dueDay: 28, isActive: true, anchorDate: SEP, createdAt: SEP, updatedAt: SEP } as Bill, [], NOW);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

const open = () => {
  const plan = buildPlan({ bills: [rent], goals: [], lines: [{ id: "own", label: "Mine", amount: 300, kind: "expense" }], incomes: [monthlySalary(1450, 30, { start: "2026-09" })], openingBalance: 300, horizon: 1, now: NOW, actuals: { transactions: [], debts: [], overrides: {} } });
  render(<BalanceSheet plan={plan} formatCurrency={euro} locale="en" onClose={() => {}} />);
  return within(screen.getByRole("list", { name: "Day by day" })).getAllByRole("listitem").map((box) => box.textContent!);
};

describe("the days under the line", () => {
  it("what lands on each, and what is left after it, with a true minus", () => {
    const boxes = open();
    expect(boxes[0]).toBe("You start with€300.00");
    // 300 − 5 × 10 − 400 = −150 on the 28th; the 29th is the lowest, with its 10; then the pay.
    expect(boxes.find((box) => box.startsWith(day(28)))).toBe(`${day(28)}left −€150.00Rent−€400.00Yours, day by day−€50.00`);
    expect(boxes.find((box) => box.startsWith(day(30)))).toBe(`${day(30)}left €1280.00Salary+€1450.00Yours, day by day−€10.00`);
    expect(300 - 50 - 400).toBe(-150);
    expect(-150 - 2 * 10 + 1450).toBe(1280);
  });

  it("nothing in a box is cut short, and every box is as tall as the fullest one", () => {
    open();
    expect(document.querySelector(".modal .text-truncate")).toBeNull();
    const css = readFileSync("src/features/plannerPage/css/PlannerPage.module.css", "utf8");
    const wide = css.slice(css.indexOf("From a laptop up a day is a box"));
    expect(wide.slice(0, wide.indexOf(".dayItem"))).toMatch(/grid-auto-rows: 1fr/);
  });
});
