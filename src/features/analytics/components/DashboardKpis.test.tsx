import { describe, it, expect, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import { DashboardKpis } from "./DashboardKpis";
import { periodTotals } from "../dashboardUtils";
import { monthlyFlows } from "../analyticsUtils";
import type { Transaction } from "../../../shared/types/IndexTypes";

// The four figures at the top of «Statistics», from the records up: November and
// December 2026 against the same months a year before.

let n = 0;
const tx = (type: "income" | "expense", amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u", type, categoryId: "c", amount, description: "", date, createdAt: date, updatedAt: date, ...over }) as Transaction;

const THIS_YEAR = [
  tx("income", 1000, new Date(2026, 10, 1)),
  tx("expense", 400.1, new Date(2026, 10, 30, 23)),
  tx("income", 1000, new Date(2026, 11, 1)),
  // A laptop, 500 of its 700 out of a goal.
  tx("expense", 700.2, new Date(2026, 11, 31, 23), { fromGoalId: "g", fromGoalAmount: 500 }),
  // None of these came in or was spent: a transfer's halves, a loan, money into and out of a goal.
  tx("expense", 90, new Date(2026, 11, 2), { transferId: "x", transferPart: "out" }),
  tx("income", 90, new Date(2026, 11, 2), { transferId: "x", transferPart: "in" }),
  tx("income", 300, new Date(2026, 11, 3), { debtId: "d", debtPart: "loan" }),
  tx("expense", 50, new Date(2026, 11, 4), { isGoalTransaction: true, contributionType: "deposit" }),
  tx("income", 500, new Date(2026, 11, 31), { isGoalTransaction: true, contributionType: "withdrawal" }),
];
const LAST_YEAR = [tx("income", 1600, new Date(2025, 10, 1)), tx("expense", 1000, new Date(2025, 11, 5))];
const flows = (records: Transaction[], year: number) => monthlyFlows(records, new Date(year, 10, 1), new Date(year, 11, 31, 23, 59));

function open(over: Partial<Parameters<typeof DashboardKpis>[0]> = {}) {
  const now = flows(THIS_YEAR, 2026);
  render(
    <DashboardKpis
      current={periodTotals(now)}
      lastYear={periodTotals(flows(LAST_YEAR, 2025))}
      months={now.map((f) => ({ income: f.income, expenses: f.expenses, net: f.net, rate: null }))}
      rangeLabel="2 months"
      formatCurrency={(v) => `€${v.toFixed(2)}`}
      locale="en"
      {...over}
    />,
  );
}
const tile = (name: string) => screen.getByRole("region", { name: `${name} · 2 months` });
/** Good news, bad news or neither: the colour of the comparison. */
const tone = (name: string) => tile(name).querySelector("[class*=_kpiDelta_]")!.className.match(/_kpi(Good|Bad|Quiet)_/)?.[1];

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the four figures against last year", () => {
  it("income: 1.000 + 1.000, a quarter over last year's 1.600", () => {
    open();
    expect(tile("Income")).toHaveTextContent("€2000.00");
    expect(tile("Income")).toHaveTextContent("▲ 25.0% vs last year");
    expect(tone("Income")).toBe("Good");
  });

  it("spending: up is the bad way, and what goals paid of it is said", () => {
    open();
    // 400,10 + 700,20 = 1.100,30, against 1.000.
    expect(tile("Expenses")).toHaveTextContent("€1100.30");
    expect(tile("Expenses")).toHaveTextContent("▲ 10.0% vs last year");
    expect(tile("Expenses")).toHaveTextContent("€500.00 paid by goals");
    expect(tone("Expenses")).toBe("Bad");
  });

  it("net: what the goal paid is not a loss; the change is in money", () => {
    open();
    // Month by month: 1.000 − 400,10 = 599,90 and 1.000 − 700,20 + 500 = 799,80. All at once: 2.000 − 1.100,30 + 500.
    expect(599.9 + 799.8).toBeCloseTo(2000 - 1100.3 + 500, 10);
    expect(tile("Net")).toHaveTextContent("+€1399.70");
    // Last year kept 600.
    expect(tile("Net")).toHaveTextContent("▲ €799.70 vs last year");
    expect(tone("Net")).toBe("Good");
  });

  it("saved: the 50 set aside for a goal is not; the change is in points", () => {
    open();
    // (1.399,70 − 50) / 2.000 = 67,5%, against 600 / 1.600 = 37,5%.
    expect(((1399.7 - 50) / 2000) * 100).toBeCloseTo(67.485, 6);
    expect(tile("Saved")).toHaveTextContent("67.5%");
    expect(tile("Saved")).toHaveTextContent("▲ 30.0 pts vs last year");
  });

  it("a worse year than the last: the other way round, a loss with its minus", () => {
    open({ current: { income: 1200, expenses: 1500.5, fromGoals: 0, net: -300.5, rate: -25.04 } });
    expect(tile("Income")).toHaveTextContent("▼ 25.0%");
    expect(tone("Income")).toBe("Bad");
    expect(tile("Net")).toHaveTextContent("−€300.50");
    // From +600 to −300,50.
    expect(tile("Net")).toHaveTextContent("▼ €900.50 vs last year");
    expect(tone("Net")).toBe("Bad");
    expect(tile("Expenses")).not.toHaveTextContent("paid by goals");
  });

  it("the same as last year is neither good nor bad", () => {
    open({ current: periodTotals(flows(LAST_YEAR, 2025)) });
    for (const name of ["Income", "Expenses", "Net", "Saved"]) {
      expect(tile(name)).toHaveTextContent("•");
      expect(tone(name)).toBe("Quiet");
    }
  });
});

describe("nothing to compare", () => {
  it("no year before: every figure says so", () => {
    open({ lastYear: undefined });
    expect(screen.getAllByText("no last year to compare")).toHaveLength(4);
    expect(tile("Net")).toHaveTextContent("+€1399.70");
  });

  it("no income then: no percentage out of nothing, no rate — the net still compares", () => {
    open({ lastYear: { income: 0, expenses: 200, fromGoals: 0, net: -200, rate: undefined } });
    expect(tile("Income")).toHaveTextContent("no last year to compare");
    expect(tile("Saved")).toHaveTextContent("no last year to compare");
    // 1.399,70 − (−200).
    expect(tile("Net")).toHaveTextContent("▲ €1599.70");
  });

  it("no income now: a dash, not 0%", () => {
    open({ current: { income: 0, expenses: 10, fromGoals: 0, net: -10, rate: undefined } });
    expect(tile("Saved")).toHaveTextContent("—");
    expect(tile("Saved")).not.toHaveTextContent("%·");
  });
});

it("the small line breaks at a month with no figure, and takes two to be a line", () => {
  open({ months: [10, 30, null, 20, 20].map((rate, i) => ({ income: i === 0 ? 5 : NaN, expenses: 1, net: 1, rate })) });
  // Four figures in two strokes: 10→30, a gap, 20→20.
  expect(tile("Saved").querySelector("path")!.getAttribute("d")!.replace(/[^ML]/g, "")).toBe("MLML");
  expect(tile("Income").querySelector("path")).toBeNull();
});
