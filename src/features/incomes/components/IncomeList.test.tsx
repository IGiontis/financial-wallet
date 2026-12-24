import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { makeFormats } from "../incomeText";
import { incomeRows, incomeWindow, isActiveIncome, monthSummary, resolveIncomes, type Income, type IncomeContext } from "../incomesUtils";
import { IncomeList } from "./IncomeList";

// The list of incomes: what is awaited, what came, what is not this month's — and what each row lets you do.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10); // Thursday 24 September 2026
const { from, to } = incomeWindow(NOW);
const income = (id: string, name: string, amount: number, over: Partial<Income> = {}): Income => ({ id, name, kind: "other", amount, frequency: "monthly", start: "2026-09", ...over });
/** An «Arrived» record of `day`/`month`, for the same day unless told otherwise. */
const came = (incomeId: string, amount: number, month: number, day: number, due = day) =>
  ({ id: `${incomeId}${month}${day}`, type: "income", amount, incomeId, incomeDue: `2026-${String(month).padStart(2, "0")}-${String(due).padStart(2, "0")}`, date: new Date(2026, month - 1, day) }) as unknown as Transaction;

const rent = income("rent", "Rent", 400, { day: 5, accountId: "rev" });
const lessons = income("tut", "Lessons", 300, { day: 20, variable: true });
const salary = income("sal", "Salary", 1450, { day: 30, isSalary: true });
const undated = income("allow", "Allowance", 70);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function open(incomes: Income[], ctx: Partial<IncomeContext> = {}, canUndo = false) {
  const statuses = resolveIncomes(incomes, { transactions: [], now: NOW, ...ctx }, from, to);
  const does = { onOpen: vi.fn(), onArrive: vi.fn(), onBankAnswer: vi.fn(), onSetDay: vi.fn(), onEdit: vi.fn(), onRestore: vi.fn(), onDelete: vi.fn(), onThisTime: vi.fn(), onUndoArrival: vi.fn() };
  render(
    <IncomeList
      rows={incomeRows(incomes, statuses, NOW)}
      archived={incomes.filter((i) => !isActiveIncome(i))}
      nextMonth={monthSummary(statuses, "2026-10")}
      nextMonthDate={new Date(2026, 9, 1)}
      incomes={new Map(incomes.map((i) => [i.id, i]))}
      formatCurrency={(n) => `€${n.toFixed(2)}`}
      accountName={(id) => (id === "rev" ? "Revolut" : undefined)}
      lastReadingAt={ctx.lastReadingAt}
      f={makeFormats("en")}
      now={NOW}
      canUndoArrival={() => canUndo}
      {...does}
    />,
  );
  return does;
}
/** A section's own text, September written one way whatever the machine's calendar calls it. */
const section = (name: string) => screen.getByRole("region", { name }).textContent!.replace(/Sept\b/g, "Sep");
const menuOf = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: `${name}: actions` }));
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
};
const choose = (name: string) => userEvent.click(screen.getByRole("menuitem", { name }));

describe("the sections", () => {
  it("awaited, came and later, each with what it adds up to", () => {
    open([rent, lessons, salary, undated, income("bonus", "Bonus", 800, { frequency: "yearly", month: 11, day: 20 })], { transactions: [came("rent", 410.5, 9, 5)] });
    // Awaited: 300 + 1450 + 70 = 1820, about — the lessons vary. Came: what really came, 410.50.
    expect(section("Expecting")).toContain("Expecting · 3≈€1820.00");
    expect(section("Arrived")).toContain("Arrived · 1€410.50");
    expect(section("Not this month")).toContain("Not this month · 1");
    expect(section("Not this month")).toContain("€800.00");
  });

  it("a section with nothing in it is not there", () => {
    open([salary]);
    expect(screen.queryByRole("region", { name: "Arrived" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Archived" })).not.toBeInTheDocument();
  });
});

describe("what a row says", () => {
  it("came: the day it came, how early, the next, and the card it lands on", () => {
    open([rent], { transactions: [came("rent", 400, 9, 2, 5)] });
    const text = section("Arrived");
    for (const words of ["✓ 2 Sep 2026 · 3 days early", "on the 5", "next 5 Oct 2026", "Revolut", "€400.00"]) expect(text).toContain(words);
  });

  it("late: by how long and when it was due; a variable one its usual figure too", () => {
    open([lessons]);
    for (const words of ["4 days late", "was due 20 Sep 2026", "variable · avg €300.00", "≈€300.00"]) expect(section("Expecting")).toContain(words);
  });

  it("August's still open behind September's: both are in the sum, one row, «+1 more»", () => {
    open([{ ...salary, isSalary: false, start: "2026-08" }]);
    expect(section("Expecting")).toContain("Expecting · 1€2900.00"); // 2 × 1450
    expect(section("Expecting")).toContain("25 days late");
    expect(section("Expecting")).toContain("+1 more");
  });

  it("stopped, on a break, not begun, ending, not this time", () => {
    open(
      [
        income("a", "Stopped", 1, { day: 1, start: "2026-01", pause: { from: "2026-08" } }),
        income("b", "On a break", 1, { day: 1, start: "2026-01", pause: { from: "2026-09", to: "2026-10" } }),
        income("c", "Not begun", 1, { day: 1, start: "2027-03" }),
        income("d", "Ending", 1, { day: 28, end: "2026-11" }),
        income("e", "Skipped", 1, { day: 28 }),
      ],
      { overrides: { "income:e:2026-09-28": { state: "skipped" } } },
    );
    const row = (name: string) => screen.getByRole("button", { name: `${name}: details` }).textContent;
    expect(row("Stopped")).toContain("has stopped");
    expect(row("On a break")).toContain("paused until Oct 2026");
    expect(row("Not begun")).toContain("Starts 1 Mar 2027 · in 6 months");
    expect(row("Ending")).toContain("Ends Nov 2026");
    expect(row("Skipped")).toContain("not this time");
  });

  // Bug: moved to the 20th and 4 days late, the row says «was due 5 Sep» — its card says the 20th.
  it.fails("a time moved to another day was due on that day", () => {
    open([rent], { overrides: { "income:rent:2026-09-05": { date: "2026-09-20" } } });
    expect(section("Expecting")).toContain("4 days late");
    expect(section("Expecting")).toContain("was due 20 Sep 2026");
  });

  // Bug: with no day set, a record of the 10th reads «9 days later» — counted from the 1st, a day nobody gave.
  it.fails("one with no day is never early or late", () => {
    open([undated], { transactions: [came("allow", 70, 9, 10, 1)] });
    expect(section("Arrived")).toContain("✓ 10 Sep 2026");
    expect(section("Arrived")).not.toContain("later");
  });
});

describe("next month, in one line", () => {
  it("its total, how many, and the first one", () => {
    // 300 + 400 + 1450 = 2150, about.
    open([lessons, rent, salary]);
    const box = screen.getByText("October").parentElement!.parentElement!;
    expect(box).toHaveTextContent("October≈€2150.00");
    expect(box).toHaveTextContent(/3 incomes · first: Rent, Mon,? 5 Oct 2026/);
  });
});

describe("«Arrived» and the bank question", () => {
  it("records the time the row is about", async () => {
    const { onArrive } = open([lessons]);
    await userEvent.click(screen.getByRole("button", { name: "Arrived: Lessons" }));
    expect(onArrive).toHaveBeenCalledExactlyOnceWith(lessons, expect.objectContaining({ due: "2026-09-20" }));
  });

  it("is not offered three weeks before the day, nor once it came", () => {
    open([rent, income("far", "Far", 10, { day: 5, start: "2026-10" })], { transactions: [came("rent", 400, 9, 5)] });
    expect(screen.queryByRole("button", { name: /^Arrived:/ })).not.toBeInTheDocument();
  });

  it("a salary a bank update may already hold: the question, with the update's day, instead of the button", async () => {
    const { onBankAnswer } = open([salary], { lastReadingAt: new Date(2026, 8, 22, 9) });
    const ask = within(screen.getByRole("group", { name: "Salary: was it already in the bank?" }));
    expect(ask.getByText(/the bank update of Tue,? 22 Sept? 2026 may already include it/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Arrived: Salary" })).not.toBeInTheDocument();
    // Its day, the 30th, is still to come: «due», not «was due».
    expect(section("Expecting")).toContain("due 30 Sep 2026");
    expect(section("Expecting")).not.toContain("was due");

    await userEvent.click(ask.getByRole("button", { name: "Yes, it was in" }));
    expect(onBankAnswer).toHaveBeenLastCalledWith(salary, expect.objectContaining({ due: "2026-09-30" }), true);
    await userEvent.click(ask.getByRole("button", { name: "Not yet" }));
    expect(onBankAnswer).toHaveBeenLastCalledWith(salary, expect.objectContaining({ due: "2026-09-30" }), false);
  });

  it("one with no day asks for one", async () => {
    const { onSetDay } = open([undated]);
    expect(section("Expecting")).toContain("no day set");
    await userEvent.click(screen.getByRole("button", { name: /Set a day/ }));
    expect(onSetDay).toHaveBeenCalledExactlyOnceWith(undated);
  });
});

describe("a row's ⋮", () => {
  it("awaited: arrived, details, edit, this time, delete — each for that income", async () => {
    const does = open([lessons]);
    expect(await menuOf("Lessons")).toEqual(["Arrived", "Details", "Edit", "This time…", "Delete"]);
    await choose("This time…");
    expect(does.onThisTime).toHaveBeenCalledExactlyOnceWith(lessons, expect.objectContaining({ due: "2026-09-20" }));
    await menuOf("Lessons");
    await choose("Edit");
    expect(does.onEdit).toHaveBeenCalledExactlyOnceWith(lessons);
    await menuOf("Lessons");
    await choose("Delete");
    expect(does.onDelete).toHaveBeenCalledExactlyOnceWith(lessons);
  });

  it("came: it can be undone, and «this time» speaks about the next one", async () => {
    const does = open([rent], { transactions: [came("rent", 400, 9, 5)] }, true);
    expect(await menuOf("Rent")).toEqual(["Details", "Edit", "This time…", "Undo «Arrived»", "Delete"]);
    await choose("Undo «Arrived»");
    expect(does.onUndoArrival).toHaveBeenCalledExactlyOnceWith(rent);
    await menuOf("Rent");
    await choose("This time…");
    expect(does.onThisTime).toHaveBeenCalledExactlyOnceWith(rent, expect.objectContaining({ due: "2026-10-05" }));
  });

  it("not this time: the word about THIS time can still be taken back", async () => {
    const does = open([salary], { overrides: { "income:sal:2026-09-30": { state: "skipped" } } });
    await menuOf("Salary");
    await choose("This time…");
    expect(does.onThisTime).toHaveBeenCalledExactlyOnceWith(salary, expect.objectContaining({ due: "2026-09-30", state: "skipped" }));
  });

  it("archived: apart, only to see, restore or delete", async () => {
    const old = income("old", "Old job", 900, { day: 1, active: false });
    const does = open([rent, old]);
    expect(section("Archived")).toContain("Archived · 1");
    expect(section("Expecting")).not.toContain("Old job");
    expect(await menuOf("Old job")).toEqual(["Details", "Restore", "Delete"]);
    await choose("Restore");
    expect(does.onRestore).toHaveBeenCalledExactlyOnceWith(old);
  });
});
