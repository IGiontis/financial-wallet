import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { PlannerPaydayCard, type PaydaySteps } from "./PlannerPaydayCard";
import { buildPlan, type PlanInput } from "../plannerUtils";
import { payCycles, sliceSteps } from "../payCycles";
import { PAYDAY_HORIZON, paydayOutlook } from "../../overview/overviewTabs";
import { computeBillStatus } from "../../bills/billsUtils";
import { incomeOccurrenceKey } from "../../incomes/incomesUtils";
import { SALARY_ID, monthlySalary } from "../../../test/incomes";
import { formatDayShort, formatWeekdayDay } from "../../../shared/utils/dates";
import type { Bill } from "../../../shared/types/IndexTypes";
import type { ResolvedOccurrence } from "../plannerActuals";

// Do you make it to pay day, on the Planner: the Overview's answer, where its money
// comes from, a figure of your own instead, and the sum behind it.
// Thursday 24 September 2026; pay of 1.450 on the 30th.

vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ displayCurrency: "EUR", baseCurrency: "EUR" }) }));

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const euro = (n: number) => `€${n.toFixed(2)}`;
const phone = computeBillStatus({ id: "phone", userId: "u", name: "Phone", amount: 20.5, categoryId: "c", frequency: "monthly", dueDay: 26, isActive: true, anchorDate: SEP, createdAt: SEP, updatedAt: SEP } as Bill, [], NOW);
const OWN = { id: "own", label: "Mine", amount: 300, kind: "expense" as const };

/** The card's figures the way the page works them out. */
function figures(over: Partial<PlanInput> = {}): { outlook: ReturnType<typeof paydayOutlook>; steps: PaydaySteps } {
  const plan = buildPlan({ bills: [phone], goals: [], lines: [OWN], incomes: [monthlySalary(1450, 30, { start: "2026-09" })], openingBalance: 1000, horizon: PAYDAY_HORIZON, now: NOW, actuals: { transactions: [], debts: [], overrides: {} }, ...over });
  const [first, second] = payCycles(plan);
  return { outlook: paydayOutlook(plan, NOW), steps: { steps: sliceSteps(first), days: first.days, close: { date: first.end, amount: first.close }, nextPay: second?.kind === "pay" ? second.payEvents[0] : undefined } };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

function open(over: Partial<Parameters<typeof PlannerPaydayCard>[0]> = {}, plan: Partial<PlanInput> = {}) {
  const said = { onOpening: vi.fn(), onOpeningSource: vi.fn(), onAnswer: vi.fn(), onOccurrence: vi.fn() };
  render(
    <MemoryRouter>
      <PlannerPaydayCard {...figures(plan)} inSheet fromBanks available={1000} source="readings" banks={1200} inGoals={200} openingInput="" unconfirmed={[]} baseCurrency="EUR" now={NOW} formatCurrency={euro} locale="en" {...said} {...over} />
    </MemoryRouter>,
  );
  return said;
}
const list = () => within(screen.getByRole("group", { name: "How it adds up" }));

describe("the answer", () => {
  it("what you have, where it is from, and what is left on the eve of pay", () => {
    open();
    expect(screen.getByText("Money you have", { selector: "p" }).parentElement!.nextElementSibling).toHaveTextContent("€1000.00");
    expect(screen.getByText("Banks €1200.00 − €200.00 in goals")).toBeInTheDocument();
    expect(screen.getByText("You make it to payday")).toBeInTheDocument();
    // 1.000 − 20,50 − 6 days of 10 = 919,50, over 6 days: 153,25 a day.
    expect(screen.getByText("Left €919.50 · ≈€153.25/day")).toBeInTheDocument();
    expect(screen.getByText(`left on ${formatWeekdayDay(new Date(2026, 8, 29), "en")}, before pay on ${formatWeekdayDay(new Date(2026, 8, 30), "en")}`)).toBeInTheDocument();
  });

  it("no pay day known: to the month's end, with the way to set one", () => {
    open({}, { incomes: [] });
    expect(screen.getByText("You make it to the end of the month")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add your salary on Income for a sharper answer ›" })).toHaveAttribute("href", "/incomes/record");
  });

  it("with a pay day, nothing asks for one", () => {
    open();
    expect(screen.queryByRole("link", { name: /Add your salary/ })).not.toBeInTheDocument();
  });
});

describe("how it adds up", () => {
  it("lists what there was and each thing after it, landing on what is left, then the pay", () => {
    open();
    const amounts = list().getAllByText(/^[+−]?€[\d.]+$/).map((el) => el.textContent!);
    expect(amounts).toEqual(["€1000.00", "−€20.50", "−€60.00", "€919.50", "+€1450.00"]);
    // A second way: the rows as printed.
    const value = (text: string) => (text.startsWith("−") ? -1 : 1) * Number(text.replace(/[^\d.]/g, ""));
    expect(amounts.slice(0, 3).reduce((sum, text) => sum + value(text), 0)).toBe(919.5);
  });

  it("is open in the sheet, and folds", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    expect(screen.queryByRole("group", { name: "How it adds up" })).not.toBeInTheDocument();
  });

  it("starts folded outside the sheet", async () => {
    open({ inSheet: false });
    expect(screen.queryByRole("group", { name: "How it adds up" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "How it adds up" }));
    expect(list().getByText("€919.50")).toBeInTheDocument();
  });

  it("the pay on it opens that time of the salary", async () => {
    const { onOccurrence } = open();
    await userEvent.click(list().getByRole("button", { name: /Salary/ }));
    expect(onOccurrence).toHaveBeenCalledExactlyOnceWith(incomeOccurrenceKey(SALARY_ID, "2026-09-30"));
  });
});

describe("where the money comes from", () => {
  it("the menu goes to a figure of your own", async () => {
    const { onOpeningSource } = open();
    await userEvent.click(screen.getByRole("button", { name: "From my banks" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "My own figure" }));
    expect(onOpeningSource).toHaveBeenCalledExactlyOnceWith("manual");
  });

  it("before the banks are read it is the records", () => {
    open({ source: undefined, banks: undefined });
    expect(screen.getByRole("button", { name: "From my records" })).toBeInTheDocument();
    expect(screen.getByText("Everything you have recorded, netted off")).toBeInTheDocument();
  });
});

describe("a figure of your own", () => {
  const scenario = { fromBanks: false, openingInput: "1500", realLeft: 919.5 };

  it("says it is a scenario, and what the Overview says with the real money", () => {
    open(scenario, { openingBalance: 1500 });
    expect(screen.getByText("Scenario: your own figure")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "If you had" })).toHaveValue("1500");
    expect(screen.getByText("The Overview shows €919.50, with the money you have.")).toBeInTheDocument();
    // The banks' figure is not on the card: only one starting point at a time.
    expect(screen.queryByText("Banks €1200.00 − €200.00 in goals")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "From my banks" })).not.toBeInTheDocument();
    expect(screen.getByText(/^Left €1419\.50/)).toBeInTheDocument(); // 1.500 − 80,50
  });

  it("is typed with a comma, may start below zero, and ✕ goes back to the banks", async () => {
    const { onOpening, onOpeningSource } = open({ ...scenario, openingInput: "" });
    const field = screen.getByRole("textbox", { name: "If you had" });
    await userEvent.click(field);
    await userEvent.paste("-200,50");
    expect(onOpening).toHaveBeenLastCalledWith("-200.50");
    await userEvent.click(screen.getByRole("button", { name: "Back to “From my banks”" }));
    expect(onOpeningSource).toHaveBeenCalledExactlyOnceWith("banks");
  });
});

describe("pay that may be in the bank reading already", () => {
  const salary: ResolvedOccurrence = { key: "k", source: "income", refId: SALARY_ID, label: "Salary", amount: 1450, date: new Date(2026, 8, 30), pay: true, status: "unconfirmed", plannedAmount: 0, overridden: false };
  const day = formatDayShort(salary.date, "en");

  it.each([
    ["It came", true],
    ["Not yet", false],
  ])("«%s» is handed on with the time it is about", async (answer, arrived) => {
    const { onAnswer } = open({ unconfirmed: [salary] });
    expect(screen.getByText("Until you answer, it isn’t counted a second time.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: `Salary · ${day}: ${answer}` }));
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith(salary, arrived);
  });

  it("asks about each one, and about nothing when there is none", () => {
    open({ unconfirmed: [salary, { ...salary, key: "k2", label: "Second job", pay: undefined }] });
    expect(screen.getAllByRole("group", { name: /has it come already\?/ })).toHaveLength(2);
    expect(screen.getByText(`“Second job” of ${day} wasn’t found in your transactions — has it come already?`)).toBeInTheDocument();
  });
});
