import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { BusinessCalendar } from "./BusinessCalendar";
import type { BusinessEntry } from "../../shared/types/IndexTypes";

// The month's closings day by day: what each came to, and what the month
// brought into and took out of the owner's own money.

const screenIs = vi.hoisted(() => ({ phone: false }));
vi.mock("../../shared/hooks/useNarrowScreen", () => ({ useNarrowScreen: () => screenIs.phone }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, displayCurrency: "EUR", baseCurrency: "EUR" }),
}));

const euro = (n: number) => `€${n.toFixed(2)}`;
const closing = (id: string, businessId: string, date: Date, incomes: number[], expenses: number[]): BusinessEntry =>
  ({ id, userId: "u", businessId, date, incomes: incomes.map((amount) => ({ lineId: "in", amount })), expenses: expenses.map((amount) => ({ lineId: "out", amount })), createdAt: date, updatedAt: date }) as BusinessEntry;

// By hand:
//   30 Sep 23:59  café  +999.00                       — September's
//    1 Oct 00:00  café   80.10 − 30.20 =  +49.90
//   12 Oct        café  512.30 − 140.10 = +372.20
//   12 Oct        stall  50.00 − 200.30 = −150.30     — the day: +221.90
//   31 Oct 23:59  stall  20.00 −  45.50 =  −25.50
//    1 Nov 00:00  café  +777.00                       — November's
const SEP30 = closing("sep30", "cafe", new Date(2026, 8, 30, 23, 59), [999], []);
const OCT1 = closing("oct1", "cafe", new Date(2026, 9, 1), [80.1], [30.2]);
const CAFE12 = closing("cafe12", "cafe", new Date(2026, 9, 12, 10), [500, 12.3], [140.1]);
const STALL12 = closing("stall12", "stall", new Date(2026, 9, 12, 9), [50], [200.3]);
const OCT31 = closing("oct31", "stall", new Date(2026, 9, 31, 23, 59), [20], [45.5]);
const NOV1 = closing("nov1", "cafe", new Date(2026, 10, 1), [777], []);
const ALL = [NOV1, OCT31, CAFE12, STALL12, OCT1, SEP30];

const NOW = new Date(2026, 9, 20, 12);
const NAMES: Record<string, string> = { cafe: "Café", stall: "Stall" };

function open({ entries = ALL, named = true, month = new Date(2026, 9, 1) }: { entries?: BusinessEntry[]; named?: boolean; month?: Date } = {}) {
  const onOpen = vi.fn();
  const onMonthChange = vi.fn();
  render(
    <BusinessCalendar entries={entries} month={month} onMonthChange={onMonthChange} first={new Date(2026, 8, 30)} now={NOW} onOpen={onOpen} formatCurrency={euro} businessName={named ? (e) => NAMES[e.businessId] : undefined} />,
  );
  return { onOpen, onMonthChange };
}
const day = (name: RegExp) => screen.getByRole("button", { name });
/** The number after a sign: "−€25.50" is −25.5. */
const money = (words: string) => {
  const [, sign, figure] = words.match(/([+−]?)€([\d.]+)/)!;
  return (sign === "−" ? -1 : 1) * Number(figure);
};
const cents = (n: number) => Math.round(n * 100);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  screenIs.phone = false;
});

describe("the month", () => {
  it("each day with a closing says its profit or loss and how many closings; the neighbours' days are not in it", () => {
    open();
    expect(day(/\b1 October/)).toHaveAccessibleName(/Profit \+€49\.90, 1 closing$/);
    expect(day(/12 October/)).toHaveAccessibleName(/Profit \+€221\.90, 2 closings$/);
    expect(day(/31 October/)).toHaveAccessibleName(/Profit −€25\.50, 1 closing$/);
    expect(screen.queryByRole("button", { name: /999|777/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /closing/ })).toHaveLength(3);
  });

  it("in and out are the profits and the losses apart — and in less out is what the days add up to", () => {
    open();
    const inTile = screen.getByText("Income").parentElement!;
    const outTile = screen.getByText("Expenses").parentElement!;
    // 49.90 + 372.20 came in; 150.30 + 25.50 went out.
    expect(inTile).toHaveTextContent("€422.10");
    expect(inTile).toHaveTextContent("profit from 2 closings");
    expect(outTile).toHaveTextContent("€175.80");
    expect(outTile).toHaveTextContent("loss from 2 closings");
    // The second way: the three days' own figures.
    const days = screen.getAllByRole("button", { name: /closing/ }).map((b) => cents(money(b.getAttribute("aria-label")!)));
    expect(days.reduce((a, b) => a + b, 0)).toBe(cents(422.1 - 175.8));
  });

  it("a month with nothing in it is zero both ways", () => {
    open({ entries: [SEP30, NOV1] });
    expect(screen.getByText("Income").parentElement).toHaveTextContent("€0.00");
    expect(screen.getByText("Expenses").parentElement).toHaveTextContent("€0.00");
    expect(screen.queryByRole("button", { name: /closing/ })).not.toBeInTheDocument();
  });

  it("goes back to the first closing's month and no further, and never past this month", async () => {
    const { onMonthChange } = open();
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(onMonthChange).toHaveBeenCalledExactlyOnceWith(new Date(2026, 8, 1));
  });

  it("stops at the first month", () => {
    open({ month: new Date(2026, 8, 1) });
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
    expect(day(/30 September/)).toHaveAccessibleName(/\+€999\.00/);
  });

  it("the key says what each colour is", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: "What the colours mean" }));
    const key = within(screen.getByRole("dialog"));
    expect(key.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["A day with a profit", "A day with a loss", "Both a profit and a loss on the same day — the total inside", "Today"]);
  });
});

describe("a day tapped, on a wide screen", () => {
  it("lists its closings to read, adding up to the day's total", async () => {
    const { onOpen } = open();
    await userEvent.click(day(/12 October/));
    const dialog = within(screen.getByRole("dialog"));
    const rows = dialog.getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["CaféTurnover €512.30Expenses €140.10+€372.20", "StallTurnover €50.00Expenses €200.30−€150.30"]);
    expect(dialog.getByText("Day's total").parentElement).toHaveTextContent("+€221.90");
    // 372.20 − 150.30, read back off the two rows.
    expect(rows.reduce((sum, r) => sum + cents(money(r.textContent!.slice(-8))), 0)).toBe(22190);
    // Nothing opens over a dialog.
    expect(within(dialog.getByRole("list")).queryByRole("button")).not.toBeInTheDocument();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("one closing needs no total, and an empty day says so", async () => {
    open();
    await userEvent.click(day(/31 October/));
    expect(within(screen.getByRole("dialog")).queryByText("Day's total")).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await userEvent.click(day(/\b5 October/));
    expect(await screen.findByText("No closing on this day.")).toBeInTheDocument();
  });
});

describe("a day tapped, on a phone", () => {
  it("lists the closings under the month, and a tap opens that one", async () => {
    screenIs.phone = true;
    const { onOpen } = open();
    // Today's day first, with nothing on it.
    expect(screen.getByText("No closing on this day.")).toBeInTheDocument();
    await userEvent.click(day(/12 October/));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stall · Day's closing: Profit −€150.30" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(STALL12);
  });

  it("with one business on show, its name is not repeated on every row", async () => {
    screenIs.phone = true;
    open({ entries: [OCT1], named: false });
    await userEvent.click(day(/\b1 October/));
    expect(screen.getByRole("button", { name: "Day's closing: Profit +€49.90" })).toBeInTheDocument();
    expect(screen.queryByText("Café")).not.toBeInTheDocument();
  });
});
