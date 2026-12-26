import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { TransactionInsights } from "./TransactionInsights";

// The month's spending taken apart. September 2026, worked by hand:
//   Rent 400 (2nd) · Market 60 (5th) and 40 (12th) · Fuel 50 (12th) · Doctor 30 (18th) · Cinema 12 (20th) · Vet 8 (20th)
//   = 600 in seven payments, over thirty days 20 a day; in order 8 12 30 40 50 60 400, the middle one 40.
//   Not spending: the pay, a deposit in a goal, a move between cards.
//   August: 480 — September is 120 more, 25%.

const money = (n: number) => `€${n.toFixed(2)}`;
const FROM = new Date(2026, 8, 1);
const TO = new Date(2026, 8, 30);

const categories = [
  { id: "home", name: "Home sweet", icon: "🏠" },
  { id: "food", name: "Groceries shop", icon: "🛒" },
  { id: "car", name: "My car", icon: "🚗" },
  { id: "health", name: "Doctors", icon: "🩺" },
  { id: "fun", name: "Nights out", icon: "🎬" },
  { id: "pet", name: "The cat", icon: "🐈" },
].map((c) => ({ ...c, type: "expense" })) as Category[];

const tx = (description: string, amount: number, month: number, day: number, categoryId: string, over: Partial<Transaction> = {}) => {
  const date = new Date(2026, month - 1, day);
  return { id: `${description}-${month}-${day}`, userId: "u", type: "expense", amount, categoryId, description, date, createdAt: date, updatedAt: date, ...over } as Transaction;
};
const SPENT = [
  tx("Rent", 400, 9, 2, "home"),
  tx("Market", 60, 9, 5, "food"),
  tx("market ", 40, 9, 12, "food"),
  tx("Fuel", 50, 9, 12, "car"),
  tx("Doctor", 30, 9, 18, "health"),
  tx("Cinema", 12, 9, 20, "fun"),
  tx("Vet", 8, 9, 20, "pet"),
];
const MOVED = [
  tx("Pay", 1700, 9, 1, "pay", { type: "income" }),
  tx("Trip", 300, 9, 3, "", { type: "investment", isGoalTransaction: true, contributionType: "deposit" }),
  tx("To savings", 500, 9, 4, "", { transferId: "m", transferPart: "out" }),
];
const AUGUST = [tx("Rent", 400, 8, 5, "home"), tx("Market", 80, 8, 20, "food")];

const show = (props: Partial<Parameters<typeof TransactionInsights>[0]> = {}) => {
  const transactions = [...SPENT, ...MOVED];
  return render(<TransactionInsights transactions={transactions} allTransactions={[...transactions, ...AUGUST]} categories={categories} formatCurrency={money} fromDate={FROM} toDate={TO} {...props} />);
};
/** A box of the summary: its figure and the line under it. */
const box = (label: string) => [...screen.getByText(label).parentElement!.children].slice(1).map((el) => el.textContent);
const slices = (root: HTMLElement = document.body) => within(root).getAllByTitle(/^Show what is in/).map((b) => b.textContent);
const euros = (text: string | null) => Number(text?.match(/€(-?\d+\.\d{2})/)?.[1]);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => localStorage.clear());

describe("the summary", () => {
  it("a day, the largest, the middle one, and against the month before", () => {
    show();
    expect(box("Per day")).toEqual(["€20.00", "on average"]);
    expect(box("Largest")).toEqual(["€400.00", "Rent · 2 Sep"]);
    expect(box("Typical")).toEqual(["€40.00", "median payment"]);
    expect(box("vs previous")).toEqual(["+25%", "€120.00 more"]);
  });

  it("less than before is good news, in green", () => {
    show({ transactions: [SPENT[0]] });
    // 400 against 480.
    expect(box("vs previous")).toEqual([expect.stringMatching(/^[-−]17%$/), "€80.00 less"]);
    expect(screen.getByText(/^[-−]17%$/)).toHaveStyle({ color: "var(--color-income)" });
  });

  it("nothing before it, or no beginning: no comparison", () => {
    show({ allTransactions: SPENT });
    expect(box("vs previous")).toEqual(["—", "no earlier data"]);
  });

  it("from the beginning of the records there is no «before»", () => {
    show({ fromDate: null });
    expect(box("vs previous")).toEqual(["—", "no earlier data"]);
  });
});

describe("where it went", () => {
  it("five categories and the rest, coming to the total", () => {
    show();
    expect(screen.getByText("€600.00")).toBeInTheDocument();
    expect(screen.getByText("7 transactions")).toBeInTheDocument();
    // 400, 100, 50, 30, 12 and 8 of 600.
    expect(slices()).toEqual(["🏠 Home sweet€400.0067%", "🛒 Groceries shop€100.0017%", "🚗 My car€50.008%", "🩺 Doctors€30.005%", "🎬 Nights out€12.002%", "Other · 1 more€8.001%"]);
    expect(slices().reduce((sum, slice) => sum + euros(slice), 0)).toBe(600);
    expect(screen.getByText("top share").previousElementSibling).toHaveTextContent("67%");
  });

  it("the ring closes: each arc begins where the one before it ended", () => {
    show();
    const circles = [...screen.getByRole("img", { name: "Split by category" }).querySelectorAll("circle[stroke-dasharray]")];
    // The last is the cover that draws back when the card is first seen: at rest it is wound off the ring.
    const cover = circles.pop()!;
    expect([cover.getAttribute("stroke-dasharray"), cover.getAttribute("stroke-dashoffset")]).toEqual(["100 100", "-100"]);
    const arcs = circles.map((c) => ({
      share: parseFloat(c.getAttribute("stroke-dasharray")!),
      start: -parseFloat(c.getAttribute("stroke-dashoffset")!),
    }));
    expect(arcs).toHaveLength(6);
    let end = 0;
    for (const arc of arcs) {
      expect(arc.start).toBeCloseTo(end, 6);
      end += arc.share;
    }
    expect(end).toBeCloseTo(100, 6);
  });

  it("a slice opens on its own rows, which come to its figure", async () => {
    show();
    await userEvent.click(screen.getByTitle("Show what is in 🛒 Groceries shop"));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("2 transactions€100.00");
    expect(within(dialog).getAllByRole("button", { expanded: false }).map((b) => euros(b.textContent))).toEqual([40, 60]);
  });

  it("the rest says what it is made of", async () => {
    show({ transactions: [...SPENT, tx("Old thing", 5, 9, 25, "deleted")] });
    await userEvent.click(screen.getByTitle("Show what is in Other · 2 more"));
    const inside = screen.getByText("What is inside").parentElement!;
    expect([...inside.children].slice(1).map((r) => r.textContent)).toEqual(["🐈 The cat€8.00", "🧾 Uncategorised€5.00"]);
  });
});

describe("over time", () => {
  const openTime = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Over time: details" }));
    return screen.getByRole("dialog");
  };
  const table = (dialog: HTMLElement) => within(dialog).getAllByRole("row").slice(1).map((row) => [...row.children].map((cell) => cell.textContent));

  it("a month by its days, the latest first, coming to the total", async () => {
    show();
    const rows = table(await openTime());
    expect(rows).toEqual([
      ["20 Sep", "€20.00", "3%"],
      ["18 Sep", "€30.00", "5%"],
      ["12 Sep", "€90.00", "15%"],
      ["5 Sep", "€60.00", "10%"],
      ["2 Sep", "€400.00", "67%"],
      ["Total", "€600.00", ""],
    ]);
    expect(rows.slice(0, -1).reduce((sum, [, amount]) => sum + euros(amount), 0)).toBe(600);
  });

  it("a longer stretch by its weeks, from the Monday", async () => {
    show({ fromDate: new Date(2026, 7, 1), transactions: [...SPENT, ...AUGUST] });
    const dialog = await openTime();
    expect(within(dialog).getByText("By week", { selector: "p" })).toBeInTheDocument();
    // The 2nd is in the week of Monday 31 August; the 12th in the 7th's; the 18th and the 20th in the 14th's.
    expect(table(dialog).map(([week, amount]) => [week, amount])).toEqual([
      ["14 Sep", "€50.00"],
      ["7 Sep", "€90.00"],
      ["31 Aug", "€460.00"],
      ["17 Aug", "€80.00"],
      ["3 Aug", "€400.00"],
      ["Total", "€1080.00"],
    ]);
  });

  it("a year by its months", async () => {
    show({ fromDate: new Date(2026, 0, 1), transactions: [...SPENT, ...AUGUST] });
    const rows = table(await openTime());
    expect(rows.map(([month, amount]) => [month, amount])).toEqual([
      ["Sep", "€600.00"],
      ["Aug", "€480.00"],
      ["Total", "€1080.00"],
    ]);
  });

  it("a tapped bar says its day and figure, and lets go on a second tap", async () => {
    show();
    const dialog = await openTime();
    const hint = "Tap a bar to see the period and the total";
    expect(within(dialog).getByText(hint)).toBeInTheDocument();
    const bar = within(dialog).getByRole("button", { name: "12 Sep · €90.00" });
    await userEvent.click(bar);
    expect(bar).toHaveAttribute("aria-pressed", "true");
    expect(dialog.querySelector("[aria-live=polite]")).toHaveTextContent("12 Sep€90.00");
    await userEvent.click(bar);
    expect(within(dialog).getByText(hint)).toBeInTheDocument();
  });
});

it("who is paid most: one name however it was typed, with how many times", () => {
  show();
  const names = [...screen.getByText("Who you pay most").nextElementSibling!.children].map((row) => row.textContent);
  expect(names).toEqual(["Rent€400.00 · 1×", "Market€100.00 · 2×", "Fuel€50.00 · 1×", "Doctor€30.00 · 1×", "Cinema€12.00 · 1×"]);
});

it("money that only moved is not spending: with nothing else, there is nothing to show", () => {
  show({ transactions: MOVED });
  expect(screen.getByText("No transactions found")).toBeInTheDocument();
  expect(screen.queryByText("Per day")).toBeNull();
});

it("folded, it stays folded the next time", async () => {
  const { unmount } = show();
  const fold = () => document.querySelector(".collapse, .collapsing");
  expect(fold()).toHaveClass("show");
  await userEvent.click(screen.getByRole("button", { name: "Insights" }));
  unmount();
  show();
  expect(fold()).not.toHaveClass("show");
});
