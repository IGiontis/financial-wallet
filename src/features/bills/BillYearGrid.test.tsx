import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { BillYearGrid } from "./BillYearGrid";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// «Pay by month»: a square for every month the bill covers — what state it is
// in, what it costs, and where a press on it leads.

const euro = (n: number) => `€${n.toFixed(2)}`;
const bill = (over: Partial<Bill>): Bill => ({ id: "b", userId: "u", name: "Bill", amount: 10, categoryId: "c", frequency: "monthly", isActive: true, anchorDate: over.createdAt, createdAt: new Date(2026, 5, 1), updatedAt: new Date(2026, 5, 1), ...over }) as Bill;
const paid = (periodKey: string, amount: number, paidDate: Date, installmentIndex?: number): BillPayment => ({ id: `${periodKey}#${installmentIndex ?? 0}`, userId: "u", billId: "b", periodKey, amount, paidDate, createdAt: paidDate, ...(installmentIndex !== undefined ? { installmentIndex } : {}) }) as BillPayment;

function open(b: Bill, payments: BillPayment[], now: Date) {
  const said = { onPay: vi.fn(), onOpenPayment: vi.fn() };
  render(<BillYearGrid bill={computeBillStatus(b, payments, now)} now={now} formatCurrency={euro} {...said} />);
  return said;
}
/** Past this year's payments: every month the bill covers. */
const everyYear = () => userEvent.click(screen.getByRole("button", { name: "All years" }));
const month = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name} — `) });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("a bill paid every month", () => {
  // 13.99 on the 10th, since June; June paid late and dearer, July on the day; August and September never.
  const NOW = new Date(2026, 9, 5, 10);
  const netflix = bill({ amount: 13.99, dueDay: 10, pause: { from: "2026-12", to: "2026-12" } });
  const JUNE = paid("2026-06", 14.5, new Date(2026, 5, 12));
  const PAID = [paid("2026-07", 13.99, new Date(2026, 6, 10)), JUNE];

  it("says each month's state and figure — a paid one at what was paid, on the day it was", () => {
    open(netflix, PAID, NOW);
    expect(month("Jun 2026")).toHaveAccessibleName("Jun 2026 — paid — €14.50");
    expect(month("Jun 2026")).toHaveAttribute("title", "Jun 2026 · 12 Jun 2026 · €14.50");
    expect(month("Aug 2026")).toHaveAccessibleName("Aug 2026 — overdue — €13.99");
    expect(month("Aug 2026")).toHaveAttribute("title", "Aug 2026 · 10 Aug 2026 · €13.99");
    expect(month("Oct 2026")).toHaveAccessibleName("Oct 2026 — due now — €13.99");
    expect(month("Nov 2026")).toHaveAccessibleName("Nov 2026 — not yet due — €13.99");
    // Off: nothing is charged.
    expect(month("Dec 2026")).toHaveAccessibleName("Dec 2026 — paused — €0.00");
  });

  it("the months before the bill are there to see, not to press", async () => {
    open(netflix, PAID, NOW);
    await everyYear();
    expect(screen.queryByRole("button", { name: /^May 2026/ })).not.toBeInTheDocument();
    // June to December 2026, and the whole of 2027.
    expect(screen.getAllByRole("button", { name: / — / })).toHaveLength(7 + 12);
    for (const year of ["2024", "2025", "2026", "2027"]) expect(screen.getByText(year)).toBeInTheDocument();
  });

  it("an unpaid month opens the payment of that month, a paid one the payment made", async () => {
    const { onPay, onOpenPayment } = open(netflix, PAID, NOW);
    await userEvent.click(month("Aug 2026"));
    expect(onPay).toHaveBeenCalledTimes(1);
    expect(onPay.mock.calls[0][0]).toMatchObject({ periodKey: "2026-08", year: 2026, month: 7 });
    expect(onOpenPayment).not.toHaveBeenCalled();

    await userEvent.click(month("Jun 2026"));
    expect(onOpenPayment).toHaveBeenCalledTimes(1);
    expect(onOpenPayment.mock.calls[0][0].payment).toEqual(JUNE);
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it("the key says what each colour is", async () => {
    open(netflix, PAID, NOW);
    await everyYear();
    await userEvent.click(screen.getByRole("button", { name: "What the colours mean" }));
    const key = within(screen.getByRole("dialog"));
    expect(key.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["due now", "overdue", "paid", "not yet due", "paused"]);
    expect(key.getByText("a bold square is the month it is paid in")).toBeInTheDocument();
  });
});

describe("a bill paid once a year", () => {
  it("every month the payment bought is paid, and any of them opens it", async () => {
    const PAYMENT = paid("2025", 80, new Date(2025, 9, 5));
    const { onOpenPayment } = open(bill({ amount: 90, frequency: "yearly", dueMonth: 9, dueDay: 5, createdAt: new Date(2025, 0, 1) }), [PAYMENT], new Date(2026, 8, 1));
    await everyYear();
    // October 2025 to September 2026.
    expect(screen.getAllByRole("button", { name: / — paid — €80\.00$/ })).toHaveLength(12);
    expect(month("Oct 2026")).toHaveAccessibleName("Oct 2026 — not yet due — €90.00");
    await userEvent.click(month("Mar 2026"));
    expect(onOpenPayment.mock.calls[0][0].payment).toEqual(PAYMENT);
  });
});

describe("a bill every two months", () => {
  // 25.50 on the 15th, since August: August and October settled, December asked on the 15th with a month's grace.
  const water = bill({ amount: 25.5, intervalCount: 2, dueDay: 15, graceDays: 30, createdAt: new Date(2026, 7, 1) });
  const PAID = [paid("2026-08", 57.57, new Date(2026, 11, 10)), paid("2026-10", 20, new Date(2026, 11, 10))];
  const NOW = new Date(2026, 11, 30);
  const squares = () => screen.getAllByRole("button", { name: / — / }).map((b) => b.getAttribute("aria-label"));

  it("shows both months of each, the last one's into the next year", async () => {
    const { onPay } = open(water, PAID, NOW);
    expect(squares()).toEqual([
      "Aug 2026 — paid — €57.57",
      "Sep 2026 — paid — €57.57",
      "Oct 2026 — paid — €20.00",
      "Nov 2026 — paid — €20.00",
      "Dec 2026 — due now — €25.50",
      "Jan 2027 — due now — €25.50",
    ]);
    expect(month("Jan 2027")).toHaveTextContent("Jan ’27");
    // Either of the two pays the one bill.
    await userEvent.click(month("Jan 2027"));
    expect(onPay.mock.calls[0][0]).toMatchObject({ periodKey: "2026-12" });
  });

  it("the next year with a row of its own has its January there, once", () => {
    // In March 2027 with December never paid: 2026 still owes.
    open(water, PAID, new Date(2027, 2, 20));
    expect(squares().filter((name) => name?.startsWith("Jan 2027"))).toHaveLength(1);
    expect(month("Jan 2027")).toHaveTextContent(/^Jan$/);
  });
});

it("a yearly bill shows the twelve months it covers", () => {
  open(bill({ amount: 90, frequency: "yearly", dueMonth: 9, dueDay: 5, createdAt: new Date(2026, 8, 1) }), [], new Date(2026, 9, 1));
  expect(screen.getAllByRole("button", { name: / — due now — €90\.00$/ })).toHaveLength(12);
  expect(month("Sep 2027")).toHaveTextContent("Sep ’27");
});

it("told nothing to do with a press, its months are only to look at", () => {
  render(<BillYearGrid bill={computeBillStatus(bill({}), [], new Date(2026, 9, 5))} now={new Date(2026, 9, 5)} formatCurrency={euro} />);
  expect(screen.getAllByRole("img", { name: / — / }).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: / — / })).toBeNull();
});

it("a weekly bill has no months to show", () => {
  open(bill({ frequency: "weekly", dueDay: 1 }), [], new Date(2026, 9, 5));
  expect(screen.queryByText("Pay by month")).not.toBeInTheDocument();
});

describe("a year paid in three", () => {
  // 360 in October, November and December; the first two paid, October's 10 over.
  const NOW = new Date(2026, 10, 15);
  const gym = bill({ amount: 360, frequency: "yearly", dueMonth: 9, dueDay: 5, installmentCount: 3, createdAt: new Date(2026, 0, 1) });
  const OCT = paid("2026", 130, new Date(2026, 9, 7), 0);
  const NOV = paid("2026", 120, new Date(2026, 10, 4), 1);

  it("numbers the months money changes hands in, each its own share", async () => {
    open(gym, [NOV, OCT], NOW);
    await everyYear();
    expect(month("Nov 2026")).toHaveAccessibleName(/instalment 2 of 3 — .* — €120\.00$/);
    expect(month("Dec 2026")).toHaveAccessibleName(/instalment 3 of 3 — .* — €110\.00$/); // 360 − 130 − 120
    expect(month("Dec 2026")).toHaveTextContent("3/3");
    expect(month("Jan 2027")).not.toHaveAccessibleName(/instalment \d/);
  });

  it("the part still owed goes to be paid, the paid ones do not", async () => {
    const { onPay, onOpenPayment } = open(gym, [NOV, OCT], NOW);
    await userEvent.click(month("Dec 2026"));
    expect(onPay.mock.calls[0][0].installment).toMatchObject({ index: 2, amount: 110, status: "future" });
    await userEvent.click(month("Oct 2026"));
    expect(onOpenPayment).toHaveBeenCalledTimes(1);
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it.each([["newest first", [NOV, OCT]], ["oldest first", [OCT, NOV]]])("each paid part opens its own payment, listed %s", async (_, payments) => {
    const { onOpenPayment } = open(gym, payments, NOW);
    await userEvent.click(month("Oct 2026"));
    await userEvent.click(month("Nov 2026"));
    expect(onOpenPayment.mock.calls.map(([cell]) => cell.payment.id)).toEqual([OCT.id, NOV.id]);
  });

  it("a paid part says what was paid for it, and the day it was", () => {
    open(gym, [NOV, OCT], NOW);
    expect(month("Oct 2026")).toHaveAccessibleName("Oct 2026 — instalment 1 of 3 — paid — €130.00");
    expect(month("Oct 2026")).toHaveAttribute("title", "Oct 2026 · 7 Oct 2026 · €130.00");
  });

  it("each part says its own state, not the year's", () => {
    // On 15 November: October paid, November forgotten since the 5th, December still ahead.
    open(gym, [OCT], NOW);
    expect(month("Oct 2026")).toHaveAccessibleName(/ — paid — /);
    expect(month("Nov 2026")).toHaveAccessibleName(/ — overdue — €120\.00$/);
    expect(month("Dec 2026")).toHaveAccessibleName(/ — not yet due — €110\.00$/);
  });

  it("a part owed this month is due until its deadline has passed", () => {
    open({ ...gym, graceDays: 12 }, [OCT], NOW); // 5 November + 12 days
    expect(month("Nov 2026")).toHaveAccessibleName(/ — due now — /);
  });

  it("a paid-up year: the months after the last part say the whole of it, and open the last payment", async () => {
    const DEC = paid("2026", 115, new Date(2026, 11, 3), 2);
    const { onOpenPayment } = open(gym, [DEC, OCT, NOV], new Date(2027, 1, 1));
    await everyYear();
    // 130 + 120 + 115
    expect(month("Mar 2027")).toHaveAccessibleName("Mar 2027 — paid — €365.00");
    await userEvent.click(month("Mar 2027"));
    expect(onOpenPayment.mock.calls[0][0].payment.id).toBe(DEC.id);
  });

  it("a year paused asks for no part of it", () => {
    open({ ...gym, pause: { from: "2026-10" } } as Bill, [], NOW);
    expect(month("Nov 2026")).toHaveAccessibleName(/ — paused — €0\.00$/);
  });

  it("a payment of a part the plan no longer has counts on the last one", async () => {
    // Paid as part 4 of 4, now split in three.
    const old = paid("2026", 90, new Date(2026, 9, 7), 3);
    const { onOpenPayment } = open(gym, [old], NOW);
    expect(month("Dec 2026")).toHaveAccessibleName(/ — paid — €90\.00$/);
    await userEvent.click(month("Dec 2026"));
    expect(onOpenPayment.mock.calls[0][0].payment.id).toBe(old.id);
  });
});
