import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { makeFormats } from "../incomeText";
import { incomeWindow, resolveIncomes, type Income, type IncomeContext } from "../incomesUtils";
import { IncomeCalendar } from "./IncomeCalendar";

// The incomes on a month's days: what each day says when read or pressed, and the lists under it.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10); // Thursday 24 September 2026
const income = (id: string, name: string, amount: number, day: number | undefined, over: Partial<Income> = {}): Income => ({ id, name, kind: "other", amount, frequency: "monthly", day, start: "2026-09", ...over });
const came = (incomeId: string, amount: number, date: Date, due: string) => ({ id: `${incomeId}-${due}`, type: "income", amount, incomeId, incomeDue: due, date }) as unknown as Transaction;

const rent = income("rent", "Rent", 400, 5);
const lessons = income("tut", "Lessons", 320, 20, { variable: true });
const salary = income("sal", "Salary", 1450, 30);
const undated = income("allow", "Allowance", 70, undefined);
const rentCame = came("rent", 400, new Date(2026, 8, 5), "2026-09-05");
const salaryEarly = came("sal", 1450, new Date(2026, 8, 22), "2026-09-30");

let phone = false;
beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: phone, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

function open(incomes: Income[], ctx: Partial<IncomeContext> = {}, bounds = incomeWindow(NOW), convert = (n: number) => n) {
  const window = incomeWindow(NOW);
  const statuses = resolveIncomes(incomes, { transactions: [], now: NOW, ...ctx }, window.from, window.to);
  const does = { onOpen: vi.fn(), onArrive: vi.fn(), onNewOnDay: vi.fn() };
  render(<IncomeCalendar statuses={statuses} incomes={new Map(incomes.map((i) => [i.id, i]))} formatCurrency={(n) => `€${convert(n).toFixed(2)}`} convert={convert} currency="EUR" f={makeFormats("en")} now={NOW} bounds={bounds} {...does} />);
  return does;
}
/** The open month's days by what they say — «5 September · Rent €400.00» — without the weekday. */
const days = (label: RegExp) =>
  within(screen.getByRole("group", { name: label }))
    .getAllByRole("button")
    .filter((day) => !(day as HTMLButtonElement).disabled);
const said = (label = /September 2026/) =>
  days(label)
    .map((day) => day.getAttribute("aria-label")!)
    .filter((name) => name.includes(" · "))
    .map((name) => name.replace(/^\w+,? /, ""));
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const text = () => document.body.textContent!;

describe("the month's days", () => {
  it("in another currency: each day in it, as the total above them", () => {
    open([salary], { transactions: [salaryEarly] }, undefined, (n) => n * 2);
    expect(said()).toEqual(["22 September · Salary €2900.00", "30 September · Salary €2900.00"]);
    expect(screen.getByText("arrived €2900.00 of €2900.00")).toBeInTheDocument();
  });

  it("on a phone the figure is short enough for its cell, and whole when read out", () => {
    phone = true;
    open([rent, lessons, { ...salary, amount: 1720, variable: true }]);
    phone = false;
    const cell = (day: number) => days(/September 2026/)[day - 1];
    expect([5, 20, 30].map((day) => cell(day).textContent)).toEqual(["5Rent€400", "20Lessons≈€320", "30Salary€1.7k"]);
    expect(said()).toContain("30 September · Salary ≈€1720.00");
  });

  it("each income on its day: what came at its real figure, what is owed about", () => {
    open([rent, lessons, salary], { transactions: [{ ...rentCame, amount: 410 }] });
    expect(days(/September 2026/)).toHaveLength(30);
    expect(said()).toEqual(["5 September · Rent €410.00", "20 September · Lessons ≈€320.00", "30 September · Salary €1450.00"]);
    // 410 came; 410 + 320 + 1450 = 2180.
    expect(screen.getByText("arrived €410.00 of ≈€2180.00")).toBeInTheDocument();
  });

  it("came early: on the day it came, and on its own day too, counted once", () => {
    open([salary], { transactions: [salaryEarly] });
    expect(said()).toEqual(["22 September · Salary €1450.00", "30 September · Salary €1450.00"]);
    expect(screen.getByText("arrived €1450.00 of €1450.00")).toBeInTheDocument();
    expect(text()).toContain("expected 30 Sep 2026 · arrived 22 Sep 2026, 8 days early");
  });

  it("October's money that came in September shows on its day, and counts for October", async () => {
    const early = { ...rent, start: "2026-10", day: 1 };
    open([early], { transactions: [came("rent", 400, new Date(2026, 8, 23), "2026-10-01")] });
    expect(said()).toEqual(["23 September · Rent €400.00"]);
    expect(screen.queryByText(/^arrived €/)).not.toBeInTheDocument();
    await press("Next month");
    expect(said(/October 2026/)).toEqual(["1 October · Rent €400.00"]);
    expect(screen.getByText("arrived €400.00 of €400.00")).toBeInTheDocument();
  });

  it("not this time: not on the calendar", () => {
    open([rent], { overrides: { "income:rent:2026-09-05": { state: "skipped" } } });
    expect(said()).toEqual([]);
  });

  it("one with no day sits on none, but is in the list", () => {
    open([undated]);
    expect(said()).toEqual([]);
    expect(text()).toContain("Allowanceno day set€70.00");
  });

  it("one with no day, once it came, is on the day it came and no other", () => {
    open([undated], { transactions: [came("allow", 70, new Date(2026, 8, 10), "2026-09-01")] });
    expect(said()).toEqual(["10 September · Allowance €70.00"]);
  });

  it("three on a day: two shown, «+1», all three read out", () => {
    open([income("a", "One", 1, 28), income("b", "Two", 2, 28), income("c", "Three", 3, 28)]);
    expect(said()).toEqual(["28 September · One €1.00, Two €2.00, Three €3.00"]);
    expect(screen.getByText("+1")).toBeInTheDocument();
  });
});

describe("pressing a day", () => {
  it("an empty one offers a new income on it; pressed again it closes", async () => {
    const { onNewOnDay } = open([rent]);
    await press(/10 September/);
    expect(screen.getByText("Nothing on that day.")).toBeInTheDocument();
    await press("New income on the 10?");
    expect(onNewOnDay).toHaveBeenCalledExactlyOnceWith(10);
    await press(/10 September/);
    expect(screen.queryByText("Nothing on that day.")).not.toBeInTheDocument();
  });

  it("one on its way, within ten days: its details and «Arrived»", async () => {
    const { onOpen, onArrive } = open([salary]);
    await press(/30 September/);
    await press("Details ›");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(salary);
    await press("Arrived");
    expect(onArrive).toHaveBeenCalledExactlyOnceWith(salary, expect.objectContaining({ due: "2026-09-30" }));
  });

  it("the empty place of one that came early: when its day was, and no second «Arrived»", async () => {
    open([salary], { transactions: [salaryEarly] });
    await press(/30 September/);
    expect(text()).toMatch(/✓ 22 Sep 2026 · 8 days early · its day was Wed 30 Sep 2026/);
    expect(screen.queryByRole("button", { name: "Arrived" })).not.toBeInTheDocument();
  });

  it("one with no day has no day of its own to speak of", async () => {
    open([undated], { transactions: [came("allow", 70, new Date(2026, 8, 10), "2026-09-01")] });
    await press(/10 September/);
    expect(text()).toContain("✓ 10 Sep 2026");
    expect(text()).not.toContain("its day was");
    expect(text()).not.toContain("1 Sep 2026"); // nor in the list below
  });
});

describe("what needs you, under the month", () => {
  it("the late one, apart from the rest, with its button", async () => {
    const { onArrive, onOpen } = open([rent, lessons], { transactions: [rentCame] });
    expect(screen.getByText("Needs you · 1")).toBeInTheDocument();
    expect(text()).toContain("Lessons · 4 days latewas due Sun 20 Sep 2026");
    expect(text()).toContain("Rentarrived 5 Sep 2026, on its day€400.00");
    expect(text()).not.toContain("Lessons4 days late"); // not a second time in the list below
    await press("Arrived");
    expect(onArrive).toHaveBeenCalledExactlyOnceWith(lessons, expect.objectContaining({ due: "2026-09-20" }));
    await press(/^Rent/);
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(rent);
  });

  it("nothing late: no such part", () => {
    open([rent], { transactions: [rentCame] });
    expect(screen.queryByText(/Needs you/)).not.toBeInTheDocument();
  });
});

describe("going from month to month", () => {
  it("forward to the last one it knows, back, and the open day closes on the way", async () => {
    open([rent, salary], { transactions: [rentCame] }, { from: new Date(2026, 7, 1), to: new Date(2026, 9, 31) });
    await press(/10 September/);
    await press("Next month");
    expect(screen.queryByText("Nothing on that day.")).not.toBeInTheDocument();
    expect(said(/October 2026/)).toEqual(["5 October · Rent €400.00", "30 October · Salary €1450.00"]);
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
    await press("Previous month");
    await press("Previous month");
    expect(days(/August 2026/)).toHaveLength(31);
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
  });
});
