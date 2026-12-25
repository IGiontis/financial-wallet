import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { IncomesBillsCard } from "./IncomesBillsCard";
import { computeBillStatus } from "../../bills/billsUtils";
import { monthlySalary } from "../../../test/incomes";
import type { Bill, BillPayment, Transaction } from "../../../shared/types/IndexTypes";

// «Incomes and bills, month by month», read on 31 December 2026: a salary of
// 1.500 on the 28th since November, a phone of 60 on the 5th since October.
//
//   Oct   nothing came, the phone was not paid     0,00 −  0,00
//   Nov   the salary came short, the phone dearer  1.480,10 − 62,30 = 1.417,80
//   Dec   (this month) both still expected         1.500,00 − 60,00 = 1.440,00

const page = vi.hoisted(() => ({ incomes: [] as unknown[], bills: [] as unknown[] }));
vi.mock("../../incomes/useIncomes", () => ({ useIncomeList: () => ({ incomes: page.incomes }) }));
vi.mock("../../bills/useBills", () => ({ useBills: () => ({ data: page.bills }) }));
vi.mock("../../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceSetting: (_key: string, initial: unknown) => [initial, vi.fn()] }));
vi.mock("./IncomesBillsChart", () => ({ default: () => <p>the chart</p> }));

const NOW = new Date(2026, 11, 31, 9);
const DAY = new Date(2026, 10, 28);
const RECORDS = [
  { id: "s", userId: "u", type: "income", amount: 1480.1, categoryId: "c", description: "", date: DAY, createdAt: DAY, updatedAt: DAY, incomeId: "salary", incomeDue: "2026-11-28" },
  // A gift is no regular income.
  { id: "g", userId: "u", type: "income", amount: 50, categoryId: "c", description: "", date: DAY, createdAt: DAY, updatedAt: DAY },
] as Transaction[];
const PHONE = computeBillStatus(
  { id: "phone", userId: "u", name: "Phone", amount: 60, categoryId: "c", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: new Date(2026, 9, 1), createdAt: new Date(2026, 9, 1), updatedAt: new Date(2026, 9, 1) } as Bill,
  [{ id: "p", userId: "u", billId: "phone", periodKey: "2026-11", amount: 62.3, paidDate: new Date(2026, 10, 5), createdAt: new Date(2026, 10, 5) } as BillPayment],
  NOW,
);

const open = () => render(<IncomesBillsCard transactions={RECORDS} now={NOW} formatCurrency={(n) => `€${n.toFixed(2)}`} />);
/** The card's own figure, beside its title. */
const headline = () => document.querySelector("[class*=_cardValue_]")?.textContent;
const step = (way: "Prev" | "Next") => screen.getByRole("button", { name: way });
const figures = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Incomes and bills, month by month: details" }));
  const [, ...rows] = within(screen.getByRole("table")).getAllByRole("row");
  return rows.map((row) => [...row.children].map((cell) => cell.textContent?.trim()));
};
const euros = (cell: string | undefined) => Number(cell!.replace("−", "-").replace(/[+€]/g, ""));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  page.incomes = [monthlySalary(1500, 28, { start: "2026-11" })];
  page.bills = [PHONE];
});

describe("a year of incomes against bills", () => {
  it("the figure is what the year leaves, and its months add up to it", async () => {
    open();
    // 1.417,80 + 1.440.
    expect(headline()).toBe("+€2857.80");
    const rows = await figures();
    expect(rows).toHaveLength(13);
    expect(rows[9]).toEqual(["Oct", "€0.00", "€0.00", "€0.00"]);
    expect(rows[10]).toEqual(["Nov", "€1480.10", "€62.30", "+€1417.80"]);
    expect(rows[11]).toEqual(["Dec sched.", "€1500.00", "€60.00", "+€1440.00"]);
    expect(rows[12]).toEqual(["2026", "€2980.10", "€122.30", "+€2857.80"]);
    for (const column of [1, 2, 3]) expect(rows.slice(0, 12).reduce((sum, row) => sum + euros(row[column]), 0)).toBeCloseTo(euros(rows[12][column]), 8);
    expect(1480.1 + 1500 - 122.3).toBeCloseTo(2857.8, 10);
  });

  it("next year is all scheduled, and the last one offered", async () => {
    open();
    await userEvent.click(step("Next"));
    expect(screen.getByText("2027")).toBeInTheDocument();
    // Twelve times 1.500 − 60.
    expect(headline()).toBe("+€17280.00");
    expect(step("Next")).toBeDisabled();
    expect(screen.getByText("Striped: scheduled")).toBeInTheDocument();
    expect(screen.queryByText(/^Solid/)).toBeNull();
    expect((await figures()).filter((row) => row[0]?.endsWith("sched."))).toHaveLength(12);
  });

  it("a year with nothing says so, with the way back still there", async () => {
    open();
    await userEvent.click(step("Prev"));
    expect(screen.getByText("No incomes or bills in this year.")).toBeInTheDocument();
    expect(headline()).toBeUndefined();
    expect(screen.queryByText("the chart")).toBeNull();
    await userEvent.click(step("Prev"));
    // 2024, the first offered.
    expect(step("Prev")).toBeDisabled();
    await userEvent.click(step("Next"));
    await userEvent.click(step("Next"));
    expect(headline()).toBe("+€2857.80");
  });

  it("bills with no income fall short: a minus", () => {
    page.incomes = [];
    open();
    // 62,30 paid in November, 60 owed in December.
    expect(headline()).toBe("−€122.30");
  });
});
