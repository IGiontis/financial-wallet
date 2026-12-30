import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { useState } from "react";
import i18n from "../../../i18n";
import { MonthCalendar, type MonthCalendarProps, type MonthDay } from "./MonthCalendar";
import { formatDayMonthWeekday } from "../../../shared/utils/dates";

// The month every calendar draws: its header, in and out, the days with their figures, and the chosen day's list, under it
// on a phone, in a dialog elsewhere. Friday 20 November 2026; the calendar goes from May 2026 to May 2027.

const money = vi.hoisted(() => ({ rate: 1 }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ displayCurrency: money.rate === 1 ? "EUR" : "USD", convert: (n: number) => n * money.rate, format: (n: number) => new Intl.NumberFormat("en", { style: "currency", currency: money.rate === 1 ? "EUR" : "USD" }).format(n * money.rate) }),
}));

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 10, 20, 12);
const NOV = new Date(2026, 10, 1);
const title = (date: Date) => formatDayMonthWeekday(date, "en");
const nov = (day: number) => new Date(2026, 10, day);

let phone = false;
beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: phone, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  phone = false;
  money.rate = 1;
});

const DAYS: Record<number, MonthDay> = {
  3: { look: { out: "todo" }, net: -500.4, spoken: "Rent −€500.40" },
  9: { look: { in: "todo", out: "todo" }, net: 0, spoken: "Even" },
  25: { look: { in: "todo" }, net: 1450.6, spoken: "Salary +€1,450.60" },
};

function open(over: Partial<MonthCalendarProps> = {}) {
  const onMonthChange = vi.fn();
  const renderDay = vi.fn((date: Date, inDialog: boolean) => (DAYS[date.getDate()] ? <p>{`list of the ${date.getDate()}, ${inDialog ? "to read" : "to open"}`}</p> : null));
  function Page() {
    const [month, setMonth] = useState(over.month ?? NOV);
    return (
      <MonthCalendar
        now={NOW}
        first={new Date(2026, 4, 1)}
        last={new Date(2027, 4, 1)}
        totals={{ in: 1450.6, out: 500.4 }}
        dayOf={(date) => (date.getMonth() === 10 ? DAYS[date.getDate()] : undefined)}
        renderDay={renderDay}
        emptyDay="Nothing on this day."
        {...over}
        month={month}
        onMonthChange={(next) => {
          onMonthChange(next);
          setMonth(next);
        }}
      />
    );
  }
  render(<Page />);
  return { onMonthChange, renderDay };
}
const grid = (month = "November 2026") => within(screen.getByRole("group", { name: month }));
const dayButton = (date: Date) => screen.getByRole("button", { name: new RegExp(`^${title(date)}`) });
const figure = (day: number, kind: "withCurrency" | "plain") => dayButton(nov(day)).querySelector(`[class*=_${kind}_]`)!.textContent;

describe("the month", () => {
  it("has every day of it and no other's, starting on a Monday", () => {
    open();
    const days = grid().getAllByRole("button");
    expect(days.map((b) => b.getAttribute("aria-label")!.split(" · ")[0])).toEqual(Array.from({ length: 30 }, (_, i) => title(nov(i + 1))));
    // The 1st is a Sunday: six empty squares before it, and the last row filled to forty-two.
    const squares = [...screen.getByRole("group", { name: "November 2026" }).children];
    expect(squares.findIndex((el) => el.tagName === "BUTTON")).toBe(6);
    expect(squares).toHaveLength(42);
  });

  it("a month that starts on a Monday has nothing before it", () => {
    open({ month: new Date(2027, 1, 1) });
    const squares = [...screen.getByRole("group", { name: "February 2027" }).children];
    expect(squares).toHaveLength(28);
    expect(squares.every((el) => el.tagName === "BUTTON")).toBe(true);
  });

  it("says what came in and what went out, to the cent", () => {
    open({ totals: { in: 1450.6, out: 500.4, inSub: "€200.00 came", outSub: "€0.00 paid" } });
    expect(screen.getByText("Income").parentElement).toHaveTextContent("Income€1,450.60€200.00 came");
    expect(screen.getByText("Expenses").parentElement).toHaveTextContent("Expenses€500.40€0.00 paid");
  });
});

describe("a day's square", () => {
  it("whole money, signed; an even day a plain zero, one with nothing on it no figure", () => {
    open();
    expect(dayButton(nov(3))).toHaveTextContent("−");
    expect(figure(3, "withCurrency")).toBe("€500");
    expect(dayButton(nov(25))).toHaveTextContent("+");
    expect(figure(25, "withCurrency")).toBe("€1,451");
    expect(dayButton(nov(9))).not.toHaveTextContent(/[+−]/);
    expect(dayButton(nov(4))).toHaveTextContent(/^4$/);
  });

  it("on a phone without the currency, thousands short", () => {
    open();
    expect(figure(3, "plain")).toBe("€500");
    expect(figure(25, "plain")).toBe("€1.5k");
  });

  it("is said aloud with what is on it", () => {
    open();
    expect(dayButton(nov(25))).toHaveAccessibleName(`${title(nov(25))} · Salary +€1,450.60`);
    expect(dayButton(nov(4))).toHaveAccessibleName(title(nov(4)));
  });

  it("read in dollars, the figure is in dollars", () => {
    money.rate = 2;
    open();
    expect(figure(3, "withCurrency")).toBe("$1,000"); // 500 × 2
  });

  it("on a phone too", () => {
    money.rate = 2;
    open();
    expect(figure(3, "plain")).toBe("$1k");
  });

  it("on a phone never more than three digits, or the last falls off the square", () => {
    money.rate = 8.5;
    open();
    expect(figure(3, "plain")).toBe("$4.3k"); // 4,250
    expect(figure(25, "plain")).toBe("$12k"); // 12,330.10
    cleanup();
    money.rate = 100;
    open();
    expect(figure(25, "plain")).toBe("$145k"); // 145,060
  });
});

describe("to another month", () => {
  it("a step either way, by its first day", async () => {
    const { onMonthChange } = open();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(onMonthChange.mock.calls).toEqual([[new Date(2026, 11, 1)], [new Date(2027, 0, 1)]]);
  });

  it("stops at the first", () => {
    open({ month: new Date(2026, 4, 1) });
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next month" })).toBeEnabled();
  });

  it("stops at the last", () => {
    open({ month: new Date(2027, 4, 1) });
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
  });

  it("«Today» is offered away from this month, and comes back to it", async () => {
    const { onMonthChange } = open({ month: new Date(2027, 0, 1) });
    await userEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(onMonthChange).toHaveBeenCalledExactlyOnceWith(NOV);
    expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
  });

  it("the title opens the months to pick from", async () => {
    const { onMonthChange } = open();
    await userEvent.click(screen.getByRole("button", { name: "November 2026 · Choose month and year" }));
    await userEvent.click(await screen.findByRole("option", { name: /September 2026/i }));
    expect(onMonthChange).toHaveBeenCalledExactlyOnceWith(new Date(2026, 8, 1));
  });
});

describe("the chosen day, on a wider screen", () => {
  it("none until one is tapped; then a dialog with its list, only to read", async () => {
    open();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(dayButton(nov(25)));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(title(nov(25)))).toBeInTheDocument();
    expect(dialog.getByText("list of the 25, to read")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("an empty day says so", async () => {
    open();
    await userEvent.click(dayButton(nov(4)));
    expect(within(screen.getByRole("dialog")).getByText("Nothing on this day.")).toBeInTheDocument();
  });
});

describe("the chosen day, on a phone", () => {
  beforeEach(() => {
    phone = true;
  });

  it("is today's until another is tapped, under the month", async () => {
    open();
    expect(screen.getByText(title(NOW), { selector: "div" })).toBeInTheDocument();
    expect(screen.getByText("Nothing on this day.")).toBeInTheDocument();
    expect(dayButton(NOW)).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(dayButton(nov(3)));
    expect(screen.getByText("list of the 3, to open")).toBeInTheDocument();
    expect(dayButton(nov(3))).toHaveAttribute("aria-pressed", "true");
    expect(dayButton(NOW)).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("another month forgets it and asks for a day", async () => {
    open();
    await userEvent.click(dayButton(nov(3)));
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("Tap a day to see what is on it.")).toBeInTheDocument();
    expect(screen.queryByText(/^list of/)).not.toBeInTheDocument();
  });

  it("kept by the page, it is the page's to change", async () => {
    const onPick = vi.fn();
    open({ picked: nov(25), onPick });
    expect(screen.getByText("list of the 25, to open")).toBeInTheDocument();
    await userEvent.click(dayButton(nov(3)));
    expect(onPick).toHaveBeenLastCalledWith(nov(3));
    expect(screen.getByText("list of the 25, to open")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(onPick).toHaveBeenLastCalledWith(null);
  });
});
