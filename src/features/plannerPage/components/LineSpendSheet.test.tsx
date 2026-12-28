import { beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { LineSpendSheet } from "./LineSpendSheet";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";

// A limit, opened: what its month took, category by category, and the records behind each.
// Thursday 24 September 2026; «Food», 300 a month, over groceries, dining and coffee.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const euro = (n: number) => `€${n.toFixed(2)}`;
const FOOD = { id: "food", label: "Food", amount: 300, kind: "expense" as const, categoryIds: ["groceries", "dining", "coffee"] };
const CATEGORIES = [
  { id: "groceries", name: "Groceries", icon: "🛒" },
  { id: "dining", name: "Dining", icon: "🍽" },
  { id: "coffee", name: "Coffee", icon: "☕" },
] as Category[];

let made = 0;
const spent = (categoryId: string, amount: number, date: Date, over: Partial<Transaction> = {}) =>
  ({ id: `t${made++}`, userId: "u", type: "expense", amount, categoryId, description: "", date, createdAt: date, updatedAt: date, ...over }) as Transaction;
const sep = (day: number) => new Date(2026, 8, day, 9);

function open(transactions: Transaction[], over: Partial<Parameters<typeof LineSpendSheet>[0]> = {}) {
  const said = { onEdit: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() };
  render(<LineSpendSheet line={FOOD} categories={CATEGORIES} transactions={transactions} now={NOW} formatCurrency={euro} locale="en" {...said} {...over} />);
  return said;
}
const categories = () => within(screen.getByRole("list", { name: "By category" })).getAllByRole("button");
const records = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((li) => li.textContent);
const step = (name: "Previous month" | "Next month") => screen.getByRole("button", { name });
const amountOf = (text: string) => Number(text.match(/€([\d.]+)/)![1]);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("what the month took", () => {
  it("each category with its figure and share, biggest first, adding up to what was spent", () => {
    open([spent("dining", 40, sep(20)), spent("groceries", 100.5, sep(3)), spent("groceries", 19.5, sep(10))]);
    expect(screen.getByText("You spent €160.00 of €300.00")).toBeInTheDocument();
    expect(screen.getByText("€140.00 left for the rest of the month")).toBeInTheDocument();
    expect(categories().map((b) => b.textContent)).toEqual(["🛒 Groceries (2)€120.00 · 75%", "🍽 Dining (1)€40.00 · 25%", "☕ Coffee (0)€0.00 · 0%"]);
    // The second way: the rows against the figure above them, and the limit less them.
    const rows = categories().reduce((sum, b) => sum + amountOf(b.textContent!), 0);
    expect(rows).toBe(160);
    expect(300 - rows).toBe(140);
  });

  it("counts neither another category, nor a goal's deposit, nor what a goal's money paid", () => {
    open([
      spent("groceries", 50, sep(3)),
      spent("fuel", 70, sep(3)),
      spent("groceries", 200, sep(4), { isGoalTransaction: true, contributionType: "deposit" }),
      // 90 of which 60 came out of a goal: 30 of the limit.
      spent("dining", 90, sep(5), { fromGoalAmount: 60 }),
    ]);
    expect(screen.getByText("You spent €80.00 of €300.00")).toBeInTheDocument(); // 50 + 30
    expect(categories().map((b) => b.textContent)).toEqual(["🛒 Groceries (1)€50.00 · 63%", "🍽 Dining (1)€30.00 · 38%", "☕ Coffee (0)€0.00 · 0%"]);
  });

  it("over the limit says by how much", () => {
    open([spent("groceries", 312.4, sep(3))]);
    expect(screen.getByText("Over the limit by €12.40")).toBeInTheDocument();
    expect(screen.queryByText(/left for the rest/)).not.toBeInTheDocument();
  });

  it("spent to the cent, it has nothing left and is not over", () => {
    open([spent("groceries", 299.99, sep(3)), spent("dining", 0.01, sep(4))]);
    expect(screen.getByText("€0.00 left for the rest of the month")).toBeInTheDocument();
    expect(screen.queryByText(/Over the limit/)).not.toBeInTheDocument();
  });

  it("a month with nothing spent: every category at zero, none to open, no share of nothing", () => {
    open([]);
    expect(screen.getByText("You spent €0.00 of €300.00")).toBeInTheDocument();
    expect(categories()).toHaveLength(3);
    for (const category of categories()) {
      expect(category).toBeDisabled();
      expect(category).not.toHaveTextContent("%");
    }
  });
});

describe("the records behind a category", () => {
  it("open on a tap, newest first, adding up to its figure, and shut on another", async () => {
    open([spent("groceries", 100.5, sep(3), { description: "Market" }), spent("groceries", 19.5, sep(10)), spent("dining", 40, sep(20))]);
    const [groceries] = categories();
    expect(groceries).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(groceries);
    expect(groceries).toHaveAttribute("aria-expanded", "true");
    // One without a description goes by its category's name.
    const rows = records("Groceries");
    expect(rows).toEqual([expect.stringMatching(/^Groceries10 Sep€19\.50$/), expect.stringMatching(/^Market3 Sep€100\.50$/)]);
    expect(rows.reduce((sum, row) => sum + amountOf(row!), 0)).toBe(120);
    await userEvent.click(groceries);
    expect(screen.queryByRole("list", { name: "Groceries" })).not.toBeInTheDocument();
  });

  it("eight at a time, the button saying how many come next", async () => {
    // 19 shops of 5: 95.
    open(Array.from({ length: 19 }, (_, i) => spent("groceries", 5, sep(i + 1))));
    await userEvent.click(categories()[0]);
    expect(records("Groceries")).toHaveLength(8);
    await userEvent.click(screen.getByRole("button", { name: "Show 8 more" }));
    expect(records("Groceries")).toHaveLength(16);
    await userEvent.click(screen.getByRole("button", { name: "Show 3 more" }));
    expect(records("Groceries")).toHaveLength(19);
    expect(screen.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
    expect(records("Groceries").reduce((sum, row) => sum + amountOf(row!), 0)).toBe(95);
    expect(screen.getByText("You spent €95.00 of €300.00")).toBeInTheDocument();
  });

  it("another month starts shut again", async () => {
    open([spent("groceries", 10, sep(3)), spent("groceries", 90, new Date(2026, 7, 31, 23, 30))]);
    await userEvent.click(categories()[0]);
    expect(records("Groceries")).toHaveLength(1);
    await userEvent.click(step("Previous month"));
    expect(categories()[0]).toHaveAttribute("aria-expanded", "false");
    expect(categories()[0]).toHaveTextContent("€90.00");
  });
});

describe("the month it shows", () => {
  it("steps back, says what was left then, and goes no further on than this one", async () => {
    open([spent("groceries", 10, sep(1)), spent("groceries", 90, new Date(2026, 7, 31, 23, 30))]);
    expect(screen.getByText("September 2026")).toBeInTheDocument();
    expect(step("Next month")).toBeDisabled();
    await userEvent.click(step("Previous month"));
    expect(screen.getByText("August 2026")).toBeInTheDocument();
    expect(screen.getByText("You spent €90.00 of €300.00")).toBeInTheDocument();
    expect(screen.getByText("€210.00 of the limit was left")).toBeInTheDocument();
    await userEvent.click(step("Next month"));
    expect(screen.getByText("September 2026")).toBeInTheDocument();
  });

  it("goes back two years and stops", async () => {
    open([]);
    for (let i = 0; i < 24; i++) await userEvent.click(step("Previous month"));
    expect(screen.getByText("September 2024")).toBeInTheDocument();
    expect(step("Previous month")).toBeDisabled();
  });

  it("opened on a month to come: nothing spent, the whole limit there, and back to this one", async () => {
    open([spent("groceries", 10, sep(1))], { initialMonth: new Date(2026, 10, 1) });
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    expect(screen.getByText("€300.00 left for the rest of the month")).toBeInTheDocument();
    expect(step("Next month")).toBeDisabled();
    await userEvent.click(step("Previous month"));
    await userEvent.click(step("Previous month"));
    expect(screen.getByText("You spent €10.00 of €300.00")).toBeInTheDocument();
  });

  it("says what the Planner still keeps of what is left, and what it has let go — adding up to it, for this month only", async () => {
    const daysToCome = 30 - NOW.getDate() + 1;
    // Of the 300 left, 65 wait for bills: 100 kept and 135 let go.
    open([], { kept: 100, billsInside: () => 65 });
    expect(screen.getByText("The Planner still keeps €100.00, the share of the " + daysToCome + " days left this month. The other €135.00 is let go.")).toBeInTheDocument();
    await userEvent.click(step("Previous month"));
    expect(screen.queryByText(/The Planner/)).toBeNull();
  });

  it("says all of it is kept while none is let go, and nothing where no plan is read", () => {
    open([], { kept: 300 });
    expect(screen.getByText(/The Planner keeps all of it/)).toBeInTheDocument();
    cleanup();
    open([]);
    expect(screen.queryByText(/The Planner/)).toBeNull();
  });

  it("says the bills still waiting inside the limit — of this month, never of one gone", async () => {
    const billsInside = vi.fn((month: Date) => (month.getMonth() === 8 ? 65 : 999));
    open([], { billsInside });
    expect(screen.getByText("The limit also covers bills waiting to be paid: €65.00")).toBeInTheDocument();
    await userEvent.click(step("Previous month"));
    expect(screen.queryByText(/The limit also covers/)).not.toBeInTheDocument();
  });
});

it("goes on to change the limit", async () => {
  const { onEdit, onClose } = open([]);
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(onEdit).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

it("deletes the limit once confirmed, naming it", async () => {
  const { onDelete } = open([]);
  await userEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(onDelete).not.toHaveBeenCalled();
  const question = screen.getByText("Delete?").closest(".modal-content") as HTMLElement;
  expect(question).toHaveTextContent("“Food” will be deleted for good.");
  await userEvent.click(within(question).getByRole("button", { name: "Delete" }));
  expect(onDelete).toHaveBeenCalledOnce();
});
