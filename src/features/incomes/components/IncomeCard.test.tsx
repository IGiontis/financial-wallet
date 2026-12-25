import { describe, it, expect, vi, beforeAll } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { makeFormats } from "../incomeText";
import { expectedAmount, incomeWindow, resolveIncomes, undoableArrivals, type Income, type IncomeContext } from "../incomesUtils";
import IncomeCard, { type IncomeCardProps } from "./IncomeCard";

// An income's own card: what it is, when it comes next, how the last six went.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10); // Thursday 24 September 2026
const { from, to } = incomeWindow(NOW);
const base: Income = { id: "x", name: "Rent", kind: "rent", amount: 400, frequency: "monthly", day: 5, start: "2025-01" };
const pad = (n: number) => String(n).padStart(2, "0");
/** An «Arrived» record: came on `day`/`month`, for `dueDay` of the same month. */
const came = (month: number, day: number, amount = 400, dueDay = 5) =>
  ({ id: `t${month}-${day}`, type: "income", amount, incomeId: "x", incomeDue: `2026-${pad(month)}-${pad(dueDay)}`, date: new Date(2026, month - 1, day) }) as unknown as Transaction;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function open(over: Partial<Income> = {}, transactions: Transaction[] = [], ctx: Partial<IncomeContext> = {}, props: Partial<IncomeCardProps> = {}) {
  const income = { ...base, ...over };
  const statuses = resolveIncomes([income], { transactions, now: NOW, ...ctx }, from, to);
  const arrivals = undoableArrivals(income, statuses, transactions);
  const does = { onClose: vi.fn(), onEdit: vi.fn(), onArrive: vi.fn(), onRestore: vi.fn(), onDelete: vi.fn(), onUndoArrival: vi.fn() };
  render(<IncomeCard income={income} statuses={statuses} expected={expectedAmount(income, transactions)} arrivals={arrivals} formatCurrency={(n) => `€${n.toFixed(2)}`} f={makeFormats("en")} now={NOW} {...does} {...props} />);
  return { income, statuses, arrivals, ...does };
}
/** What a fact's row says, after its label. */
const fact = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
const button = (name: string | RegExp) => screen.queryByRole("button", { name });

describe("how much it brings", () => {
  it("the same every time", () => {
    open({}, [], {}, { accountName: "Revolut" });
    expect(fact("How often")).toBe("every month on the 5");
    expect(fact("How much")).toBe("€400.00the same amount every time");
    expect(fact("Lands in")).toBe("Revolut");
  });

  it("a variable one: the mean of its last three, written out", () => {
    // (330 + 300 + 360) / 3 = 330; May's 900 is a fourth and counts no more.
    open({ variable: true }, [came(5, 5, 900), came(6, 5, 360), came(7, 5, 300), came(8, 5, 330)]);
    expect(fact("How much")).toBe("≈ €330.00avg of the last 3: (€330.00 + €300.00 + €360.00) / 3 = €330.00");
  });

  it("a variable one that came once: still the figure typed for it", () => {
    open({ variable: true }, [came(8, 5, 900)]);
    expect(fact("How much")).toBe("≈ €400.00An estimate until it has arrived 3 times · so far 1.");
  });

  it("no card said: it says so", () => {
    open();
    expect(fact("Lands in")).toBe("You haven’t said which account");
  });
});

describe("where it stands", () => {
  it("late: when it was due and by how much, and «Arrived» for that very time", async () => {
    const { onArrive, income } = open({ day: 20 }, [came(8, 20, 400, 20)]);
    expect(fact("Was due")).toMatch(/20 Sept? 20264 days late$/);
    await userEvent.click(button("Arrived")!);
    expect(onArrive).toHaveBeenCalledExactlyOnceWith(income, expect.objectContaining({ due: "2026-09-20", state: "late" }));
  });

  it("this month's already in: «Next» is October's, and «Arrived» takes it early", async () => {
    const { onArrive, income } = open({}, [came(9, 5)]);
    expect(fact("Next")).toMatch(/5 Oct 2026in 11 days/);
    await userEvent.click(button("Arrived")!);
    expect(onArrive).toHaveBeenCalledExactlyOnceWith(income, expect.objectContaining({ due: "2026-10-05" }));
  });

  it("not started yet: the day it starts", () => {
    open({ start: "2027-03" });
    expect(screen.getByText("Starts 5 Mar 2027 · in 6 months")).toBeInTheDocument();
  });

  it("without a day it cannot be late, and says so", () => {
    open({ day: undefined });
    expect(screen.getByText("It has no day, so I can't tell when it is late.")).toBeInTheDocument();
  });

  it("archived: only to restore or delete", async () => {
    const { onRestore, income } = open({ active: false });
    expect(screen.getByText("Archived: it counts nowhere, its history stays.")).toBeInTheDocument();
    expect(button("Edit")).not.toBeInTheDocument();
    expect(button("Arrived")).not.toBeInTheDocument();
    expect(screen.queryByText("Next")).not.toBeInTheDocument();
    await userEvent.click(button("Restore")!);
    expect(onRestore).toHaveBeenCalledExactlyOnceWith(income);
  });
});

describe("its pause", () => {
  it.each<[Income["pause"], string]>([
    [{ from: "2026-07", to: "2026-08", yearly: true }, "paused Jul–Aug every year"],
    [{ from: "2026-10", to: "2026-12" }, "paused Oct 2026–Dec 2026"],
    [{ from: "2026-01", yearly: true, months: [0, 6] }, "paused Jan, Jul every year"],
    [{ from: "2026-11" }, "stops from Nov 2026"],
  ])("%j → %s", (pause, says) => {
    open({ pause });
    expect(fact("Pause")).toBe(says);
  });
});

describe("the last six months", () => {
  /** Each month's label and what stands on it. */
  const chips = () => [...document.querySelectorAll("[title] > span:first-child")].filter((label) => label.nextElementSibling && label.parentElement?.tagName === "DIV").map((label) => `${label.textContent} ${label.nextElementSibling?.textContent}`.trim());

  it("the day it came, not come, on a break, not this time, late — each in its month", () => {
    // Apr before it began · May came the 7th · Jun nothing · Jul off · Aug skipped · Sep due the 20th.
    open({ day: 20, start: "2026-05", pause: { from: "2026-07", to: "2026-07" } }, [came(5, 7, 400, 20)], { overrides: { "income:x:2026-08-20": { state: "skipped" } } });
    expect(screen.getByText("When it arrived, the last 6 months")).toBeInTheDocument();
    expect(chips()).toEqual(["Apr", "May 7", "Jun no", "Jul paused", "Aug off", expect.stringMatching(/^Sept? late$/)]);
  });

  it("a variable one shows how much, not when", () => {
    open({ variable: true }, [came(8, 5, 330), came(9, 5, 1210)]);
    expect(screen.getByText("How much arrived, the last 6 months")).toBeInTheDocument();
    expect(chips().slice(-2)).toEqual(["Aug 330", expect.stringMatching(/^Sept? 1,210$/)]);
  });

  it("a weekly one shows its last six times", () => {
    // Every Friday: the last before Thursday 24 September is the 18th.
    open({ frequency: "weekly", day: 5, start: "2026-06-05" });
    expect(screen.getByText("The last times")).toBeInTheDocument();
    expect(chips().map((chip) => chip.replace("Sept", "Sep").replace(/ (late|no)$/, ""))).toEqual(["14 Aug", "21 Aug", "28 Aug", "4 Sep", "11 Sep", "18 Sep"]);
  });
});

describe("its «Arrived» records", () => {
  it("lists the newest six, and undoes the one pressed", async () => {
    const all = [3, 4, 5, 6, 7, 8, 9].map((month) => came(month, 5, 400 + month));
    const { onUndoArrival, income, arrivals } = open({}, all);
    const undo = screen.getAllByRole("button", { name: /^Undo «Arrived» of/ });
    expect(undo).toHaveLength(6);
    expect(screen.queryByText("€403.00")).not.toBeInTheDocument(); // March, the seventh
    await userEvent.click(undo[1]);
    expect(onUndoArrival).toHaveBeenCalledExactlyOnceWith(income, arrivals[1]);
    expect(arrivals[1]).toMatchObject({ amount: 408, transactionIds: ["t8-5"] });
  });

  it("says which was marked with no transaction behind it", () => {
    open({}, [came(8, 5)], { overrides: { "income:x:2026-09-05": { state: "received", date: "2026-09-06" } } });
    expect(screen.getByText(/^for Sept? 2026 · no transaction$/)).toBeInTheDocument();
    expect(screen.getByText("for Aug 2026")).toBeInTheDocument();
  });

  it("none: no list", () => {
    open();
    expect(screen.queryByText("«Arrived» records")).not.toBeInTheDocument();
  });
});

describe("its buttons", () => {
  it("edit and delete hand the income over, and nothing goes by itself", async () => {
    const { onEdit, onDelete, income } = open();
    await userEvent.click(button("Edit")!);
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(income);
    await userEvent.click(button("Delete")!);
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(income);
  });

  it("a time to mark: «Arrived» alone in the foot, the rest rows; none to mark: delete and edit in the foot", () => {
    open();
    const foot = () => [...document.querySelectorAll(".modal-footer button")].map((b) => b.textContent?.trim());
    expect(foot()).toEqual(["Arrived"]);
    expect(within(screen.getByRole("group", { name: "Actions" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["EditAmount, day, card", "Delete"]);
    cleanup();
    open({ active: false });
    expect(foot()).toEqual(["Delete", "Restore"]);
    expect(screen.queryByRole("group", { name: "Actions" })).not.toBeInTheDocument();
  });

  it("opened from another page: its own words on the edit, no delete, no undo", () => {
    open({}, [came(9, 5)], {}, { editLabel: "Change on Income", onDelete: undefined, onUndoArrival: undefined });
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("button", { name: "Change on Income" })).toBeInTheDocument();
    expect(button("Delete")).not.toBeInTheDocument();
    expect(button(/^Undo/)).not.toBeInTheDocument();
    expect(dialog.getByText("«Arrived» records")).toBeInTheDocument();
  });
});
