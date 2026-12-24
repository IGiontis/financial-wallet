import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import MonthBreakdownModal from "./MonthBreakdownModal";
import { arrears, computeBillStatus, monthForecast } from "./billsUtils";
import type { Bill, BillPayment, Category } from "../../shared/types/IndexTypes";

// The lines behind a month's figure: what is certain, what is a guess, what is
// paid already, and — outside the total — what is late.

const NOW = new Date(2026, 9, 5, 10); // 5 October 2026; the month asked about is November
const euro = (n: number) => `€${n.toFixed(2)}`;
const make = (id: string, name: string, amount: number, dueDay: number, over: Partial<Bill> = {}, payments: BillPayment[] = []) =>
  computeBillStatus({ id, userId: "u", name, amount, dueDay, categoryId: `cat-${id}`, frequency: "monthly", isActive: true, anchorDate: new Date(2026, 9, 1), createdAt: new Date(2026, 9, 1), updatedAt: new Date(2026, 9, 1), ...over } as Bill, payments, NOW);

// Rent since September, never paid: two months late. Insurance for November paid on 3 October, 2.10 under its 120.40.
const since = new Date(2026, 8, 1);
const rent = make("rent", "Rent", 500, 1, { anchorDate: since, createdAt: since });
const netflix = make("netflix", "Netflix", 13.99, 22, { graceDays: 3 });
const power = make("power", "Power", 85.5, 20, { isVariableAmount: true, graceDays: 25 });
const water = make("water", "Water", 40.25, 12, { isVariableAmount: true, graceDays: 10 });
const insurance = make("ins", "Insurance", 120.4, 5, {}, [{ id: "p1", userId: "u", billId: "ins", periodKey: "2026-11", amount: 118.3, paidDate: new Date(2026, 9, 3), createdAt: NOW } as BillPayment]);
const ALL = [rent, netflix, power, water, insurance];

function open(bills = ALL, late = arrears(bills, NOW)) {
  const onClose = vi.fn();
  render(
    <MonthBreakdownModal title="Next month" forecast={monthForecast(bills, NOW, 1)} arrears={late} categoryFor={(id) => (id === "cat-rent" ? ({ id, name: "Rent", icon: "🏠" } as Category) : undefined)} formatCurrency={euro} emptyText="Nothing due next month" onClose={onClose} />,
  );
  return { onClose, dialog: screen.getByRole("dialog") };
}
/** The line a bill's name is on, whole; the padlock's hint left out. */
const lines = (name: string) => screen.getAllByText(name).map((el) => el.parentElement!.parentElement!.textContent!.replace("Must be paid on the day — no grace period", ""));
/** What stands beside a label, in cents. */
const beside = (label: HTMLElement) => Math.round(Number(label.parentElement!.lastElementChild!.textContent!.replace(/[^\d.]/g, "")) * 100);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("next month, line by line", () => {
  it("names the month, and each bill with its day and its figure", () => {
    const { dialog } = open();
    expect(dialog).toHaveTextContent("Next monthNovember 2026");
    // Late twice, then November's own.
    expect(lines("Rent")).toEqual(["🏠Rent1 Sept 2026 · never paid€500.00", "🏠Rent1 Oct 2026 · never paid€500.00", "🏠Rent1 Nov€500.00"]);
    expect(lines("Netflix")).toEqual(["🧾Netflix22 Nov€13.99"]);
    expect(lines("Power")).toEqual(["🧾Power20 Nov · estimated≈ €85.50"]);
    // Paid ahead: the day the money went and what was paid, not what was asked.
    expect(lines("Insurance")).toEqual(["🧾Insurance3 Oct · already paid€118.30"]);
  });

  it("the total is the certain and the estimated — late and paid ones named beside it, not in it", () => {
    const { dialog } = open();
    // 500 + 13.99 = 513.99; 85.50 + 40.25 = 125.75; together 639.74.
    const total = beside(within(dialog).getByText("Roughly"));
    expect(total).toBe(63974);
    // The second way: November's unpaid lines, added up here.
    const own = [lines("Rent")[2], ...lines("Netflix"), ...lines("Power"), ...lines("Water")];
    expect(own.reduce((sum, l) => sum + Math.round(Number(l.split("€")[1]) * 100), 0)).toBe(total);
    expect(dialog).toHaveTextContent("€1000.00 overdue from earlier (2 payments)");
    expect(dialog).toHaveTextContent("€118.30 already paid ahead (1 bill)");
  });

  it("each group's own figure is its lines'", () => {
    open();
    const group = (heading: string) => screen.getAllByText(heading).at(-1)!.parentElement!.textContent;
    expect(group("Fixed")).toBe("Fixed2 bills€513.99");
    expect(group("Variable (est.)")).toBe("Variable (est.)2 bills≈ €125.75");
    expect(group("Already paid")).toBe("Already paid1 bill€118.30");
    expect(screen.getByText("Overdue").parentElement).toHaveTextContent("€1000.00");
  });

  it("with something paid ahead: the whole month less that is what is left, the same total", () => {
    open();
    const left = within(screen.getByRole("group", { name: "Left to pay" }));
    // 639.74 + 118.30.
    expect(beside(left.getByText("The whole month"))).toBe(75804);
    expect(beside(left.getByText(/Paid ahead/))).toBe(11830);
    expect(beside(left.getByText("Left to pay"))).toBe(75804 - 11830);
    expect(left.getByText("Left to pay").parentElement).toHaveTextContent("≈");
  });

  it("marks the ones with no grace, a paid one no more", () => {
    open([rent, netflix, insurance], []);
    // Insurance has none either, but its money has gone.
    const marks = screen.getAllByTitle(/no grace period/);
    expect(marks).toHaveLength(1);
    expect(screen.getByText("Rent")).toContainElement(marks[0]);
  });

  it("one bill two months late is 2 payments, in the heading as in the note", () => {
    const { dialog } = open();
    expect(screen.getByText("Overdue").parentElement).toHaveTextContent("Overdue2 payments€1000.00");
    expect(dialog).toHaveTextContent("overdue from earlier (2 payments)");
  });
});

describe("a simpler month", () => {
  it("nothing estimated: no «about» on what is left, and no word on estimates", () => {
    const { dialog } = open([netflix, insurance], []);
    expect(within(screen.getByRole("group", { name: "Left to pay" })).getByText("Left to pay").parentElement).toHaveTextContent(/^Left to pay€13\.99$/);
    expect(dialog).not.toHaveTextContent("estimated from your recent payments");
    expect(dialog).not.toHaveTextContent("Overdue");
  });

  it("nothing paid ahead: the figure is not said twice", () => {
    open([netflix, power], []);
    expect(screen.queryByRole("group", { name: "Left to pay" })).not.toBeInTheDocument();
    expect(screen.queryByText(/paid ahead/)).not.toBeInTheDocument();
    expect(screen.getByText("Variable bills are estimated from your recent payments.")).toBeInTheDocument();
  });

  it("nothing at all says so, in the words of the month asked about", async () => {
    const { dialog, onClose } = open([], []);
    expect(dialog).toHaveTextContent("Nothing due next month");
    expect(dialog).not.toHaveTextContent("Roughly");
    await userEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("nothing due but something late: only that, and no total of zero", () => {
    const { dialog } = open([], arrears([rent], NOW));
    expect(dialog).not.toHaveTextContent("Nothing due next month");
    expect(dialog).not.toHaveTextContent("Roughly");
    expect(lines("Rent")).toHaveLength(2);
  });
});
