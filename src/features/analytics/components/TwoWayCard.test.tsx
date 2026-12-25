import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { TwoWayCard } from "./TwoWayCard";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { offered, pickFrom } from "../../../test/selectField";

// One category, in and out, over a new year (today: 5 January 2027).
//
// Betting: 10 + 20,10 in November and 50 on 31 December out; 24,37 in December
// and 100 on 1 January back, filed under «Other income» with the bookmaker's name.

vi.mock("./TwoWayChart", () => ({ default: ({ running }: { running: boolean }) => <p>{running ? "running chart" : "period chart"}</p> }));
vi.mock("../../../shared/hooks/useNarrowScreen", () => ({ useNarrowScreen: () => false }));

const category = (id: string, name: string, type: "income" | "expense") => ({ id, name, type, icon: "•", isDefault: false, userId: "u" }) as unknown as Category;
const CATEGORIES = [category("bet", "Betting", "expense"), category("other", "Other income", "income"), category("sell", "Resale", "expense"), category("sold", "resale", "income"), category("food", "Groceries", "expense")];

let n = 0;
const tx = (type: "income" | "expense", categoryId: string, amount: number, date: Date, description: string, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u", type, categoryId, amount, date, description, createdAt: date, updatedAt: date, ...over }) as Transaction;
const RECORDS = [
  tx("expense", "bet", 999, new Date(2026, 9, 31, 23), "Stoiximan"),
  tx("expense", "bet", 10, new Date(2026, 10, 1), "Stoiximan"),
  tx("expense", "bet", 20.1, new Date(2026, 10, 10), "Novibet"),
  tx("income", "other", 24.37, new Date(2026, 11, 12), "Stoiximan"),
  tx("expense", "bet", 50, new Date(2026, 11, 31, 23), "Stoiximan"),
  tx("income", "other", 100, new Date(2027, 0, 1), "stoiximan "),
  // Neither in nor out, whatever they are filed under: a transfer, a loan, money into a goal.
  tx("income", "other", 200, new Date(2026, 11, 2), "Stoiximan", { transferId: "x", transferPart: "in" }),
  tx("income", "other", 70, new Date(2026, 11, 3), "Stoiximan", { debtId: "d", debtPart: "loan" }),
  tx("expense", "bet", 60, new Date(2026, 11, 4), "Stoiximan", { isGoalTransaction: true, contributionType: "deposit" }),
  // Bought for 5 and 7,50, sold for 45,50: the same name on both sides.
  tx("expense", "sell", 5, new Date(2026, 11, 3), "Lamp"),
  tx("expense", "sell", 7.5, new Date(2026, 11, 4), "Frame"),
  tx("income", "sold", 45.5, new Date(2026, 11, 9), "Maria"),
  tx("expense", "food", 30, new Date(2026, 11, 9), "Market"),
];

const open = (over: Partial<Parameters<typeof TwoWayCard>[0]> = {}) =>
  render(
    <TwoWayCard
      transactions={RECORDS}
      categories={CATEGORIES}
      from={new Date(2026, 10, 1)}
      now={new Date(2027, 0, 5, 9)}
      range="3m"
      nameFor={(id) => CATEGORIES.find((c) => c.id === id)?.name ?? id}
      formatCurrency={(v) => `€${v.toFixed(2)}`}
      {...over}
    />,
  );
const headline = () => document.querySelector("[class*=_cardValue_]")?.textContent;
/** The three boxes under the chart: in, out, net. */
const boxes = () => [...document.querySelectorAll(".col-4")].map((box) => box.textContent);
const picker = () => screen.getByRole("combobox", { name: "Pick a category" });
const table = async () => {
  await userEvent.click(screen.getByRole("button", { name: "In and out, one category: details" }));
  return within(screen.getByRole("table"))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => localStorage.clear());

describe("one category, in and out", () => {
  it("how many times and how much each way, and what that leaves", () => {
    open();
    // Out 10 + 20,10 + 50 = 80,10; in 24,37 + 100 = 124,37; 124,37 / 80,10 = 1,55.
    expect(boxes()).toEqual(["In€124.37" + "2 times", "Out€80.10" + "3 times", "Net+€44.27" + "155% back"]);
    expect(10 + 20.1 + 50).toBeCloseTo(80.1, 10);
    expect(124.37 - 80.1).toBeCloseTo(44.27, 10);
    expect(headline()).toBe("+€44.27");
    expect(screen.getByText("Biggest in: €100.00 (1 Jan 2027) · Biggest out: €50.00 (31 Dec 2026)")).toBeInTheDocument();
  });

  it("month by month, newest first, adding up to the same", async () => {
    open();
    const [, ...rows] = await table();
    expect(rows).toEqual([
      ["Jan 27", "1", "€100.00", "—", "—", "+€100.00"],
      ["Dec 26", "1", "€24.37", "1", "€50.00", "−€25.63"],
      ["Nov 26", "—", "—", "2", "€30.10", "−€30.10"],
      ["Total", "2", "€124.37", "3", "€80.10", "+€44.27"],
    ]);
    expect(100 - 25.63 - 30.1).toBeCloseTo(44.27, 10);
  });

  it("the wins found by name can be left out: only the stakes are left", async () => {
    open();
    await userEvent.click(screen.getByLabelText("Including income under the same names: Stoiximan (2)"));
    expect(boxes()).toEqual(["In€0.00" + "0 times", "Out€80.10" + "3 times", "Net−€80.10—"]);
    expect(headline()).toBe("−€80.10");
    // Still there to be turned on again.
    await userEvent.click(screen.getByLabelText(/^Including income/));
    expect(headline()).toBe("+€44.27");
  });
});

describe("picking the category", () => {
  it("offers only what has money both ways, and a pair of one name once", async () => {
    open();
    // With how many records each has; never the groceries, nor the transfer, the loan and the goal's money.
    expect(await offered(picker())).toEqual(["•Betting4", "•Resale3", "•Other income2"]);
  });

  it("the pair counts together, and is remembered", async () => {
    const { unmount } = open();
    await pickFrom(picker(), /resale/i);
    // 45,50 − 5 − 7,50.
    expect(headline()).toBe("+€33.00");
    expect(screen.getByText("Together with the other side's category: resale")).toBeInTheDocument();
    unmount();
    open();
    expect(headline()).toBe("+€33.00");
  });

  it("«Running total» draws the other chart", async () => {
    open();
    expect(screen.getByText("period chart")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Running total" }));
    expect(screen.getByText("running chart")).toBeInTheDocument();
    expect(headline()).toBe("+€44.27");
  });
});

describe("other stretches", () => {
  const month = { from: new Date(2027, 0, 1), range: "1m" } as const;

  it("one month goes by weeks, the one the new year fell in too", async () => {
    open(month);
    expect(screen.getByRole("button", { name: "Per week" })).toBeInTheDocument();
    const [head, ...rows] = await table();
    expect(head[0]).toBe("Week");
    expect(rows).toEqual([
      ["4 Jan", "—", "—", "—", "—", "—"],
      ["28 Dec", "1", "€100.00", "—", "—", "+€100.00"],
      ["Total", "1", "€100.00", "0", "€0.00", "+€100.00"],
    ]);
  });

  it("nothing in the stretch: says so, with the picker still there", async () => {
    open(month);
    await pickFrom(picker(), /resale/i);
    expect(screen.getByText("Nothing in this category in this period.")).toBeInTheDocument();
    expect(headline()).toBeUndefined();
    expect(picker()).toBeInTheDocument();
  });

  it("no category with money both ways: says so", () => {
    open({ transactions: RECORDS.filter((r) => r.type === "expense") });
    expect(screen.getByText(/No category has money going both ways yet/)).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
