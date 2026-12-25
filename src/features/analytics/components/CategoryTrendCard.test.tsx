import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { CategoryTrendCard } from "./CategoryTrendCard";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";

// «How a category went», read on 5 January 2027.
//
//   Groceries   33,00 Feb 2025 · 500,00 on 31 Jul · 12,25 in Aug · 40,10 on 31 Dec · 60,00 on 1 Jan   = 645,35
//   Trips       80,00 in Nov (a goal paid it: still spending) · 20,00 in Dec                          = 100,00

vi.mock("./CategoryTrendChart", () => ({ default: ({ bars }: { bars: boolean }) => <p>{bars ? "bars" : "lines"}</p> }));

const NAMES: Record<string, string> = { food: "Groceries", trips: "Trips" };
const CATEGORIES = Object.entries(NAMES).map(([id, name]) => ({ id, name, type: "expense", icon: "•", isDefault: false, userId: "u" }) as unknown as Category);

let n = 0;
const tx = (categoryId: string, amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", categoryId, amount, date, description: "", createdAt: date, updatedAt: date, ...over }) as Transaction;
const OLD = tx("food", 33, new Date(2025, 1, 10));
const RECORDS = [
  OLD,
  tx("food", 500, new Date(2026, 6, 31, 23)),
  tx("food", 12.25, new Date(2026, 7, 1)),
  tx("food", 40.1, new Date(2026, 11, 31, 23, 30)),
  tx("food", 60, new Date(2027, 0, 1)),
  tx("trips", 80, new Date(2026, 10, 2), { fromGoalId: "g", fromGoalAmount: 80 }),
  tx("trips", 20, new Date(2026, 11, 10)),
  // Filed under groceries, but not spent: a transfer, money into a goal, a loan paid back.
  tx("food", 90, new Date(2026, 11, 2), { transferId: "x", transferPart: "out" }),
  tx("food", 70, new Date(2026, 11, 3), { isGoalTransaction: true, contributionType: "deposit" }),
  tx("food", 65, new Date(2026, 11, 4), { debtId: "d", debtPart: "principal" }),
];

const open = (transactions = RECORDS) =>
  render(<CategoryTrendCard transactions={transactions} categories={CATEGORIES} now={new Date(2027, 0, 5, 9)} nameFor={(id) => NAMES[id] ?? id} formatCurrency={(v) => `€${v.toFixed(2)}`} noData="Nothing spent" />);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const headline = () => document.querySelector("[class*=_cardValue_]")?.textContent;
const table = async () => {
  await press("How a category went: details");
  const [, ...rows] = within(screen.getByRole("table")).getAllByRole("row");
  return rows.map((row) => [...row.children].map((cell) => cell.textContent));
};
const chooser = () => within(screen.getByRole("dialog"));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => localStorage.clear());

describe("one category over time", () => {
  it("opens on the biggest, six months to now, and the months add up to the figure", async () => {
    open();
    expect(screen.getByText("Aug 2026 – Jan 2027")).toBeInTheDocument();
    // 12,25 + 40,10 + 60.
    expect(headline()).toBe("€112.35");
    expect(await table()).toEqual([
      ["Jan 27", "€60.00"],
      ["Dec 26", "€40.10"],
      ["Nov 26", "€0.00"],
      ["Oct 26", "€0.00"],
      ["Sept 26", "€0.00"],
      ["Aug 26", "€12.25"],
      ["Total", "€112.35"],
    ]);
  });

  it("a month back brings July's in and leaves January out; there is nothing after now", async () => {
    open();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await press("Prev");
    expect(screen.getByText("Jul 2026 – Dec 2026")).toBeInTheDocument();
    // 112,35 − 60 + 500.
    expect(headline()).toBe("€552.35");
    await press("Next");
    expect(headline()).toBe("€112.35");
  });

  it("three months, and remembered", async () => {
    const { unmount } = open();
    await press("3 months");
    // 40,10 + 60.
    expect(headline()).toBe("€100.10");
    unmount();
    open();
    expect(headline()).toBe("€100.10");
  });

  it("year by year holds everything ever spent on it", async () => {
    open();
    await press("Years");
    expect(screen.getByText("2024–2028")).toBeInTheDocument();
    expect(await table()).toEqual([
      ["2028", "€0.00"],
      ["2027", "€60.00"],
      ["2026", "€552.35"],
      ["2025", "€33.00"],
      ["2024", "€0.00"],
      ["Total", "€645.35"],
    ]);
    expect(33 + 500 + 12.25 + 40.1 + 60).toBeCloseTo(645.35, 10);
  });
});

describe("choosing categories", () => {
  it("lists them biggest first with what each cost in all, and two add up", async () => {
    open();
    await press("Categories (1)");
    expect(chooser().getAllByRole("checkbox").map((box) => box.closest("label")!.textContent)).toEqual(["• Groceries€645.35", "• Trips€100.00"]);
    await userEvent.click(chooser().getByRole("checkbox", { name: /Trips/ }));
    await press("Show 2");
    // 112,35 + 80 + 20.
    expect(headline()).toBe("€212.35");
    expect(screen.getByText("lines")).toBeInTheDocument();
    const rows = await table();
    expect(rows[1]).toEqual(["Dec 26", "€40.10", "€20.00", "€60.10"]);
    expect(rows.at(-1)).toEqual(["Total", "€112.35", "€100.00", "€212.35"]);
  });

  it("one of two is taken off with its ✕; the last one has none", async () => {
    localStorage.setItem("analytics-trend-categories", JSON.stringify(["food", "trips", "gone"]));
    open();
    expect(headline()).toBe("€212.35");
    await press("Remove • Groceries");
    expect(headline()).toBe("€100.00");
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("closed with «Cancel» nothing changes; with none ticked there is nothing to show", async () => {
    open();
    await press("Categories (1)");
    await userEvent.click(chooser().getByRole("checkbox", { name: /Groceries/ }));
    expect(chooser().getByRole("button", { name: "Show 0" })).toBeDisabled();
    await press("Cancel");
    expect(headline()).toBe("€112.35");
  });

  it("the search narrows the list and says when nothing matches", async () => {
    open();
    await press("Categories (1)");
    const search = chooser().getByPlaceholderText("Search categories");
    await userEvent.type(search, "tri");
    expect(chooser().getAllByRole("checkbox")).toHaveLength(1);
    await userEvent.type(search, "zzz");
    expect(chooser().getByText("No category by that name.")).toBeInTheDocument();
  });

  it("eight at most: the ninth cannot be ticked", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => `c${i}`);
    localStorage.setItem("analytics-trend-categories", JSON.stringify(nine.slice(0, 8)));
    open(nine.map((id, i) => tx(id, 100 - i, new Date(2027, 0, 2))));
    await press("Categories (8)");
    const boxes = chooser().getAllByRole("checkbox");
    expect(boxes[8]).toBeDisabled();
    await userEvent.click(boxes[0]);
    expect(boxes[8]).toBeEnabled();
  });
});

describe("nothing to draw", () => {
  it("nothing spent at all: says so, with nothing to choose", () => {
    open([]);
    expect(screen.getByText("Nothing spent")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Categories (0)" })).toBeDisabled();
  });

  it("nothing in these months: says so, and the years still find it", async () => {
    open([OLD]);
    expect(screen.getByText("Nothing spent")).toBeInTheDocument();
    expect(headline()).toBeUndefined();
    await press("Years");
    expect(headline()).toBe("€33.00");
  });
});
