import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { checkChanges, checkRows, checkText } from "../../../test/formCheck";
import { monthlyIncome } from "../../../test/incomes";
import type { Category } from "../../../shared/types/IndexTypes";
import type { MoneyAccount } from "../../accounts/accountsUtils";
import { makeFormats } from "../incomeText";
import type { Income } from "../incomesUtils";
import { IncomeCheck } from "./IncomeCheck";

vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));

const categories = [
  { id: "pay", name: "Salary", type: "income", icon: "💼" },
  { id: "side", name: "Freelance", type: "income", icon: "🎨" },
] as unknown as Category[];
const accounts = [{ id: "bank", name: "Eurobank" }] as unknown as MoneyAccount[];
const lessons = monthlyIncome("l", "Lessons", 250, 5, { categoryId: "side", accountId: "bank", start: "2025-10" });

const onGo = vi.fn();
const show = (income: Income, stored?: Income) =>
  render(
    <IncomeCheck
      stored={stored}
      income={income}
      category={categories.find((c) => c.id === income.categoryId)}
      categories={categories}
      accounts={accounts}
      nextDates={[new Date(2026, 0, 5), new Date(2026, 1, 5)]}
      f={makeFormats("en")}
      onGo={onGo}
    />,
  );

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => onGo.mockClear());

describe("an income's check", () => {
  it("says what it is, how much, when and into which card; the rest is one sentence", async () => {
    show(lessons);
    expect(checkText()).toMatch(/^🎨Lessons€250\.00every month on the 5/);
    expect(checkRows()).toEqual([
      ["Every month on the 5", expect.stringMatching(/^From Oct 2025\nNext: 5 Jan 2026 · 5 Feb 2026$/)],
      ["Eurobank", "The same amount every time"],
      ["🎨 Freelance", "Category"],
    ]);
    expect(screen.getByText("Without a pause, an end, or the salary mark.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Eurobank/ }));
    expect(onGo).toHaveBeenCalledWith("amount");
  });

  it("a variable one is an estimate, and its pause, end and salary mark are rows", () => {
    show({ ...lessons, variable: true, pause: { from: "2026-07", to: "2026-08" }, end: "2026-12", isSalary: true });
    expect(checkText()).toContain("≈ €250.00");
    expect(checkRows().slice(3).map(([title]) => title)).toHaveLength(3);
    expect(checkText()).toContain("Jul 2026 – Aug 2026");
    expect(checkText()).toContain("Dec 2026");
    expect(checkText()).not.toContain("Without");
  });

  it("an edit lists exactly the answers that differ", () => {
    show({ ...lessons, amount: 300, day: 10, accountId: undefined }, lessons);
    expect(checkChanges()).toEqual([
      [expect.any(String), "Eurobank", "empty"],
      ["Amount", "€250.00", "€300.00"],
      [expect.any(String), "every month on the 5", "every month on the 10"],
    ]);
  });

  it("nothing changed, no list", () => {
    show({ ...lessons }, lessons);
    expect(checkChanges()).toEqual([]);
  });
});
