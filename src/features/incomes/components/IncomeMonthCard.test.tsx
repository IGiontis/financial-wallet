import { describe, it, expect, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import i18n from "../../../i18n";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { makeFormats } from "../incomeText";
import { incomeYear, monthSummary, resolveIncomes, type Income, type IncomeContext } from "../incomesUtils";
import { IncomeMonthCard, IncomeTiles } from "./IncomeMonthCard";
import { tileFigure } from "../../../test/moneyTile";

// «Has everything come?»: the figure, the bar, and the sum written out under it.

const NOW = new Date(2026, 8, 24, 10); // Thursday 24 September 2026
const euro = (n: number) => `€${n.toFixed(2)}`;
const income = (id: string, name: string, amount: number, day: number, over: Partial<Income> = {}): Income => ({ id, name, kind: "other", amount, frequency: "monthly", day, start: "2026-09", ...over });
const came = (incomeId: string, amount: number, day: number, dueDay = day) =>
  ({ id: `${incomeId}-${amount}`, type: "income", amount, incomeId, incomeDue: `2026-09-${String(dueDay).padStart(2, "0")}`, date: new Date(2026, 8, day) }) as unknown as Transaction;

const rent = income("rent", "Rent", 400, 5);
const allowance = income("allow", "Allowance", 70, 20);
const lessons = income("tut", "Lessons", 320, 18, { variable: true });
const salary = income("sal", "Salary", 1450, 30, { isSalary: true });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function card(incomes: Income[], ctx: Partial<IncomeContext>) {
  const statuses = resolveIncomes(incomes, { transactions: [], now: NOW, ...ctx }, new Date(2026, 8, 1), new Date(2026, 8, 30));
  render(<IncomeMonthCard summary={monthSummary(statuses, "2026-09")} incomes={new Map(incomes.map((i) => [i.id, i]))} formatCurrency={euro} f={makeFormats("en")} monthDate={new Date(2026, 8, 1)} />);
  return screen.getByRole("region", { name: "September · arrived" });
}
const sumOf = (region: HTMLElement) => within(region).getByLabelText("The month, added up").textContent;

describe("the month's card", () => {
  it("two came, the lessons are late and the salary waits for an answer: every part adds up", () => {
    // Came 400 + 70.50 = 470.50; asked about 1450; owed ≈320. All of it 2240.50; 470.50 of it is 21%.
    const region = card([rent, allowance, lessons, salary], { transactions: [came("rent", 400, 5), came("allow", 70.5, 21, 20)], lastReadingAt: new Date(2026, 8, 22) });
    expect(within(region).getByText("€470.50")).toBeInTheDocument();
    expect(within(region).getByText("of ≈€2240.50")).toBeInTheDocument();
    expect(within(region).getByText("2 of 4 · 21%")).toBeInTheDocument();
    expect(sumOf(region)).toBe("€400.00+€70.50=€470.50 arrived+€1450.00 ?+≈€320.00 missing=≈€2240.50");
    expect(within(region).getByRole("img", { name: "Arrived €470.50 of €2240.50" })).toBeInTheDocument();
    for (const line of ["Rent €400.00 ✓", "Allowance €70.50 ✓", "Salary €1450.00 ;", "Lessons ≈€320.00"]) expect(within(region).getByText(line)).toBeInTheDocument();
  });

  it("everything came, one with more than expected: the real figures, all in", () => {
    const region = card([rent, allowance], { transactions: [came("rent", 450, 5), came("allow", 70, 20)] });
    expect(within(region).getByText("of €520.00")).toBeInTheDocument();
    expect(within(region).getByText("2 of 2 · 100%")).toBeInTheDocument();
    expect(within(region).getByText("all in")).toBeInTheDocument();
    expect(sumOf(region)).toBe("€450.00+€70.00=€520.00 arrived");
  });

  it("only the bank question left: neither «missing» nor «all in»", () => {
    const region = card([rent, salary], { transactions: [came("rent", 400, 5)], lastReadingAt: new Date(2026, 8, 22) });
    expect(sumOf(region)).toBe("€400.00 arrived+€1450.00 ?=€1850.00");
    expect(within(region).queryByText(/all in|^€.* missing$/)).not.toBeInTheDocument();
  });

  it("one that won't come this time is counted nowhere", () => {
    const region = card([rent, allowance], { transactions: [came("rent", 400, 5)], overrides: { "income:allow:2026-09-20": { state: "skipped" } } });
    expect(within(region).getByText("1 of 1 · 100%")).toBeInTheDocument();
    expect(within(region).queryByText(/Allowance/)).not.toBeInTheDocument();
  });

  it("nothing has come yet: zero of the lot, and no division by nothing", () => {
    const region = card([salary], {});
    expect(within(region).getByText("€0.00")).toBeInTheDocument();
    expect(within(region).getByText("0 of 1 · 0%")).toBeInTheDocument();
    expect(sumOf(region)).toBe("€0.00 arrived+€1450.00 missing=€1450.00");
  });

  it("a month with nothing expected says so, with no figures", () => {
    const region = card([], {});
    expect(within(region).getByText("Nothing expected this month.")).toBeInTheDocument();
    expect(within(region).queryByText(/€/)).not.toBeInTheDocument();
  });
});

describe("the two tiles", () => {
  const tiles = (incomes: Income[]) => render(<IncomeTiles year={incomeYear(incomes, [], NOW)} incomes={incomes} formatCurrency={euro} now={NOW} />);

  it("a month across the year: the salary's twelve and one bonus, over twelve", () => {
    // (12 × 1200 + 600) / 12 = 1250. The archived one brings nothing and is not counted.
    tiles([income("sal", "Salary", 1200, 30), income("bonus", "Bonus", 600, 20, { frequency: "yearly", month: 11 }), income("old", "Old job", 900, 1, { active: false })]);
    expect(screen.getByText("€1250.00")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("all running")).toBeInTheDocument();
  });

  it("two months' break costs two months, wears ≈ for a variable one, and is said", () => {
    // Lessons 300, off July and August: 10 × 300 / 12 = 250.
    tiles([income("tut", "Lessons", 300, 28, { variable: true, pause: { from: "2026-07", to: "2026-08", yearly: true } })]);
    expect(screen.getByText("≈€250.00")).toBeInTheDocument();
    expect(screen.getByText("1 with a pause")).toBeInTheDocument();
  });

  it("one that has stopped is not among the active, and is said", () => {
    tiles([rent, income("gone", "Gone", 100, 1, { pause: { from: "2026-08" } })]);
    expect(screen.queryByText("all running")).not.toBeInTheDocument();
    expect(tileFigure("Active")).toBe("1");
    expect(screen.getByText("1 has stopped")).toBeInTheDocument();
  });
});
