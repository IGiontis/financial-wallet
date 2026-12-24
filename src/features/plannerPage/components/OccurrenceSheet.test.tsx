import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import OccurrenceSheet from "./OccurrenceSheet";
import { createResolver, occurrenceKey, type OccurrenceOverride, type PlannedOccurrence, type ResolvedOccurrence } from "../plannerActuals";
import { buildPlan } from "../plannerUtils";
import { dateFormat, formatDayShort } from "../../../shared/utils/dates";
import { SALARY_ID, monthlySalary } from "../../../test/incomes";
import { incomeOccurrenceKey } from "../../incomes/incomesUtils";

// One time of a salary, an extra income or an instalment, and what the plan is told of it.
// Thursday 24 September 2026.

vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ displayCurrency: "EUR", baseCurrency: "EUR" }) }));
vi.mock("../../../shared/components/DateField", () => ({
  DateField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <input aria-label="day" value={value} onChange={(e) => onChange(e.target.value)} />,
}));

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const euro = (n: number) => `€${n.toFixed(2)}`;
const planned = (amount: number, date: Date, source: "oneoff" | "loan"): PlannedOccurrence => ({ key: occurrenceKey(source, "x", date), source, refId: "x", label: "x", amount, date });
const bonus = planned(1450, new Date(2026, 8, 30), "oneoff");
const instalment = planned(-198.01, new Date(2026, 8, 28), "loan");

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

const onSave = vi.fn();
beforeEach(() => onSave.mockClear());

/** The time as the plan's own resolver has it, with `said` said about it. */
function open(time: PlannedOccurrence, said?: OccurrenceOverride, over: Partial<ResolvedOccurrence> = {}) {
  const occurrence = { ...createResolver({ transactions: [], debts: [], overrides: said ? { [time.key]: said } : {} }, NOW)(time), ...over };
  render(<OccurrenceSheet occurrence={occurrence} label="Bonus" override={said} baseCurrency="EUR" formatCurrency={euro} dateFmt={dateFormat("dayShort", "en")} onSave={onSave} onClose={vi.fn()} />);
  return occurrence;
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const save = () => screen.getByRole("button", { name: "Save" });
const OTHER_AMOUNT = "A different amount this time";

describe("money coming in", () => {
  it("says what is expected and when, and that only this time is spoken of", () => {
    open(bonus);
    expect(screen.getByText(`Expected ${formatDayShort(bonus.date, "en")} · €1450.00`)).toBeInTheDocument();
    expect(screen.getByText("Only this time. The ones after it stay as they are.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Undo what I said/ })).not.toBeInTheDocument();
  });

  it("it came: today, for what was expected", async () => {
    open(bonus);
    await press(/^It came already/);
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ state: "received", date: "2026-09-24", amount: 1450 });
  });

  it("it came, after a different amount was said: for that amount", async () => {
    open(bonus, { amount: 1500.5 });
    expect(screen.getByText("Today, €1500.50")).toBeInTheDocument();
    await press(/^It came already/);
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ state: "received", date: "2026-09-24", amount: 1500.5 });
  });

  it("not coming this time", async () => {
    open(bonus);
    await press("Not coming this time");
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ state: "skipped" });
  });
});

describe("another day", () => {
  it("the day it has is nothing to save, an empty one is refused, a new one is kept", async () => {
    open(bonus);
    await press("Coming on another day");
    const day = screen.getByLabelText("day");
    expect(day).toHaveValue("2026-09-30");
    expect(save()).toBeDisabled();
    expect(screen.getByText("Nothing has changed")).toBeInTheDocument();

    await userEvent.clear(day);
    expect(screen.queryByText("Date is required")).not.toBeInTheDocument();
    await userEvent.click(save());
    expect(screen.getByText("Date is required")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    await userEvent.type(day, "2026-10-05");
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ date: "2026-10-05" });
  });

  it("keeps the amount already said", async () => {
    open(bonus, { amount: 1500 });
    await press("Coming on another day");
    await userEvent.clear(screen.getByLabelText("day"));
    await userEvent.type(screen.getByLabelText("day"), "2026-10-05");
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ date: "2026-10-05", amount: 1500 });
  });

  it("one moved already opens on the day it was moved to", async () => {
    open(bonus, { date: "2026-10-05" });
    await press("Coming on another day");
    expect(screen.getByLabelText("day")).toHaveValue("2026-10-05");
  });

  it("one moved already goes back to its own day, and nothing is left said about it", async () => {
    open(bonus, { date: "2026-10-05" });
    await press("Coming on another day");
    await userEvent.clear(screen.getByLabelText("day"));
    await userEvent.type(screen.getByLabelText("day"), "2026-09-30");
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("back on its own day, the amount said stays", async () => {
    open(bonus, { date: "2026-10-05", amount: 1500 });
    await press("Coming on another day");
    expect(save()).toBeDisabled(); // on the day it was moved to
    await userEvent.clear(screen.getByLabelText("day"));
    await userEvent.type(screen.getByLabelText("day"), "2026-09-30");
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ amount: 1500 });
  });
});

describe("another amount", () => {
  it.each([
    ["", "Amount is required"],
    ["0", "Must be greater than 0"],
    ["abc", "Must be greater than 0"],
  ])("«%s» is refused, and the field says why", async (typed, why) => {
    open(bonus);
    await press(OTHER_AMOUNT);
    const field = screen.getByRole("textbox", { name: OTHER_AMOUNT });
    if (typed) await userEvent.type(field, typed);
    expect(field).not.toHaveClass("is-invalid");
    await userEvent.click(save());
    expect(field).toHaveClass("is-invalid");
    expect(screen.getByText(why)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("the amount expected is nothing to save; 1.500,50 is kept, with the day already said", async () => {
    open(bonus, { date: "2026-10-05" });
    await press(OTHER_AMOUNT);
    const field = screen.getByRole("textbox", { name: OTHER_AMOUNT });
    expect(field).toHaveAttribute("placeholder", "1450");
    await userEvent.type(field, "1450");
    expect(save()).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, "1.500,50");
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ date: "2026-10-05", amount: 1500.5 });
  });

  it("one said to be 1.500 goes back to its usual 1.450", async () => {
    open(bonus, { amount: 1500 });
    await press(OTHER_AMOUNT);
    await userEvent.type(screen.getByRole("textbox", { name: OTHER_AMOUNT }), "1450");
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("the amount already said for this time is nothing to save", async () => {
    open(bonus, { amount: 1500 });
    await press(OTHER_AMOUNT);
    await userEvent.type(screen.getByRole("textbox", { name: OTHER_AMOUNT }), "1500");
    expect(save()).toBeDisabled();
  });
});

describe("money going out speaks of paying", () => {
  it("paid: the amount without its sign", async () => {
    open(instalment);
    expect(screen.getByText(`Expected ${formatDayShort(instalment.date, "en")} · €198.01`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paying on another day" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not paying this time" })).toBeInTheDocument();
    await press(/^Paid already/);
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ state: "received", date: "2026-09-24", amount: 198.01 });
  });
});

describe("what already became of it", () => {
  it("late: by how many days, and everything can still be said", () => {
    // Due on the 20th, still waited for on the 24th.
    open(planned(90, new Date(2026, 8, 20), "oneoff"), { state: "waiting" });
    expect(screen.getByText("4 days late — counted from today until it comes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^It came already/ })).toBeInTheDocument();
  });

  it("not coming: only taking it back is offered, and it is taken back whole", async () => {
    open(bonus, { state: "skipped" });
    expect(screen.getByText("Not coming this time.")).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((b) => b.textContent).filter(Boolean)).toEqual(["Undo what I said"]);
    await press("Undo what I said");
    expect(onSave).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it("marked as arrived: when and for how much, and no «that wasn't it»", () => {
    open(bonus, { state: "received", date: "2026-09-22", amount: 1440 });
    expect(screen.getByText(`✓ You marked it as arrived on ${formatDayShort(new Date(2026, 8, 22), "en")}, €1440.00.`)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /That wasn’t it/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^It came already/ })).not.toBeInTheDocument();
  });

  it("matched with a repayment that was not it: back to waiting", async () => {
    open(instalment, undefined, { status: "received", plannedAmount: 0, matched: { date: new Date(2026, 8, 21), amount: -198.01, label: "Car loan", manual: false } });
    expect(screen.getByText(`✓ Matched with “Car loan” on ${formatDayShort(new Date(2026, 8, 21), "en")}, €198.01.`)).toBeInTheDocument();
    await press("That wasn’t it — keep waiting");
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ state: "waiting" });
  });

  it("settled by a record of «Arrived»: undone on Income, so not from here", () => {
    open(bonus, undefined, { status: "received", plannedAmount: 0, matched: { date: new Date(2026, 8, 21), amount: 1450, label: "Bonus", manual: false, recorded: true } });
    expect(screen.queryByRole("button", { name: /That wasn’t it/ })).not.toBeInTheDocument();
  });
});

it("what is said here is what the plan then counts", async () => {
  const salary = monthlySalary(1450, 30, { start: "2026-09" });
  const key = incomeOccurrenceKey(SALARY_ID, "2026-09-30");
  const planWith = (overrides: Record<string, OccurrenceOverride>) => buildPlan({ bills: [], goals: [], incomes: [salary], openingBalance: 1000, horizon: 1, now: NOW, actuals: { transactions: [], debts: [], overrides } });
  const time = planWith({}).occurrences.find((o) => o.key === key)!;
  render(<OccurrenceSheet occurrence={time} label="Salary" baseCurrency="EUR" formatCurrency={euro} dateFmt={dateFormat("dayShort", "en")} onSave={onSave} onClose={vi.fn()} />);
  await press(OTHER_AMOUNT);
  await userEvent.type(screen.getByRole("textbox", { name: OTHER_AMOUNT }), "1500");
  await userEvent.click(save());
  const plan = planWith({ [key]: onSave.mock.lastCall![0] });
  // By hand: 1.000 + September's 1.500 + October's 1.450.
  expect(plan.endingBalance).toBe(3950);
});
