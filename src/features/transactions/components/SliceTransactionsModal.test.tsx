import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { Transaction } from "../../../shared/types/IndexTypes";
import SliceTransactionsModal from "./SliceTransactionsModal";

// The rows behind a slice: what is in it, how it breaks down, and one row's own details.

const money = (n: number) => `€${n.toFixed(2)}`;
const tx = (id: string, amount: number, day: number, categoryId: string, over: Partial<Transaction> = {}) =>
  ({ id, userId: "u", type: "expense", amount, categoryId, description: id, date: new Date(2026, 8, day), createdAt: new Date(2026, 8, day), updatedAt: new Date(2026, 8, day), ...over }) as Transaction;
const NAMES: Record<string, { icon: string; name: string }> = { pet: { icon: "🐾", name: "Pets" }, fun: { icon: "🎮", name: "Fun" } };
const categoryFor = (t: Transaction) => NAMES[t.categoryId];

// Pets 12.50 + 30 = 42.50, Fun 60 (stored with a minus, as old records are): 102.50.
const ROWS = [tx("Vet", 30, 20, "pet", { notes: "Yearly check" }), tx("Cinema", -60, 12, "fun"), tx("Food bowl", 12.5, 3, "pet")];

const onClose = vi.fn();
const open = (props: Partial<Parameters<typeof SliceTransactionsModal>[0]> = {}) =>
  render(<SliceTransactionsModal title="Other · 3 more" transactions={ROWS} total={102.5} categoryFor={categoryFor} formatCurrency={money} locale="en" onClose={onClose} {...props} />);
const rows = () => screen.getAllByRole("button", { expanded: false });
const inside = () => screen.getByText("What is inside").parentElement!;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("what is in the slice", () => {
  it("how many, how much, and every row with its day and category", () => {
    open();
    expect(screen.getByText("3 transactions").parentElement).toHaveTextContent("3 transactions€102.50");
    expect(rows().map((r) => r.textContent)).toEqual(["Vet20 Sep 2026 · 🐾 Pets€30.00", "Cinema12 Sep 2026 · 🎮 Fun€60.00", "Food bowl3 Sep 2026 · 🐾 Pets€12.50"]);
  });

  it("the categories inside, dearest first, come to the slice's total", () => {
    open();
    const parts = [...inside().children].slice(1).map((row) => row.textContent);
    expect(parts).toEqual(["🎮 Fun€60.00", "🐾 Pets€42.50"]);
    expect(parts.reduce((sum, part) => sum + Number(part?.split("€")[1]), 0)).toBe(102.5);
  });

  it("one category alone is not broken down: it is the title already", () => {
    open({ title: "🐾 Pets", transactions: [ROWS[0], ROWS[2]], total: 42.5 });
    expect(screen.queryByText("What is inside")).toBeNull();
  });

  it("with no categories to name, the rows stand without them", () => {
    open({ categoryFor: undefined });
    expect(rows()[0]).toHaveTextContent(/^Vet20 Sep 2026€30\.00$/);
    expect(screen.queryByText("What is inside")).toBeNull();
  });
});

describe("one row", () => {
  it("opens in place, one at a time, and folds again", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: /^Vet/ }));
    const details = screen.getByText("Payee").closest("dl")!;
    expect(within(details).getAllByRole("definition").map((dd) => dd.textContent)).toEqual(["🐾 Pets", "20 Sep 2026", "Vet", "€30.00", "Yearly check"]);

    await userEvent.click(screen.getByRole("button", { name: /^Cinema/ }));
    expect(screen.queryByText("Yearly check")).toBeNull();
    // Nothing was noted on it, so there is no empty line for it.
    expect(screen.queryByText("Notes")).toBeNull();
    expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: /^Cinema/ }));
    expect(screen.queryByText("Payee")).toBeNull();
  });
});

it("without a title it is closed", () => {
  open({ title: null });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("the × closes it", async () => {
  open();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});
