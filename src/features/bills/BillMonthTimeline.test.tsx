import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../i18n";
import BillMonthTimeline from "./BillMonthTimeline";
import { monthTimeline } from "./monthTimeline";
import { computeBillStatus } from "./billsUtils";
import type { Bill } from "../../shared/types/IndexTypes";

// The month's line on Bills and the Overview: the last day on top, today in its place, and the sum before the pay as it was.

const JAN = new Date(2026, 0, 1);
const bill = (name: string, amount: number, dueDay: number, now: Date) =>
  computeBillStatus({ id: name, userId: "u1", name, amount, categoryId: "c1", frequency: "monthly", dueDay, isActive: true, anchorDate: JAN, createdAt: JAN, updatedAt: JAN } as Bill, [], now);

/** The rows from top to bottom, today's mark among them. */
const rowsOn = (day: number, dues: [string, number, number][]) => {
  const now = new Date(2026, 9, day);
  const timeline = monthTimeline(dues.map(([name, amount, due]) => bill(name, amount, due, now)), now, { amount: 1700, dayOfMonth: 28, label: "Salary" });
  render(<BillMonthTimeline timeline={timeline} now={now} formatCurrency={(n) => `€${n.toFixed(2)}`} locale="en" onOpenBill={vi.fn()} />);
  const marks = [...screen.getAllByRole("button"), ...screen.queryAllByText("today").map((label) => label.parentElement!)];
  return marks.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map((row) => row.textContent);
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the month's line", () => {
  it("has the last day on top and today between what comes and what has passed", () => {
    expect(rowsOn(15, [["Rent", 420, 1], ["Water", 68, 12], ["Phone", 25, 20]])).toEqual(["28Salary+€1700.00", "20Phone−€25.00", "15today", "12Water−€68.00", "1Rent−€420.00"]);
    // Rent, water and phone leave before the pay: 420 + 68 + 25.
    expect(screen.getByText(/€513\.00/, { selector: "p" })).toBeInTheDocument();
  });

  it("has today at the foot before anything, and on top once all has passed", () => {
    expect(rowsOn(2, [["Water", 68, 12]]).at(-1)).toBe("2today");
    document.body.innerHTML = "";
    expect(rowsOn(30, [["Water", 68, 12]])[0]).toBe("30today");
  });

  it("needs no mark on a day that has a row, and keeps what leaves on the pay day under the pay", () => {
    expect(rowsOn(12, [["Water", 68, 12], ["Loan", 90, 28]])).toEqual(["28Salary+€1700.00", "28Loan−€90.00", "12Water−€68.00"]);
  });
});
