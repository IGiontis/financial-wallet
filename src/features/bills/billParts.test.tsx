import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { deadlineFact } from "./billDeadline";
import { billSections } from "./billSections";
import { computeBillStatus, monthForecast } from "./billsUtils";
import { BillSubtitle, StatusChip } from "./components/BillFacts";
import { BillStrip } from "./components/BillStrip";
import { NextMonthCard, PeriodSummary } from "./components/PeriodCards";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// The parts of the bills page, each on its own: which section a bill falls in, and what each part says of it. Every figure
// by hand from the four bills below.

const NOW = new Date(2026, 10, 15, 10, 0); // 15 November 2026
const money = (n: number) => `£${n.toFixed(2)}`;

const make = (bill: Partial<Bill>, payments: BillPayment[] = []) =>
  computeBillStatus({ userId: "u1", categoryId: "c1", frequency: "monthly", isActive: true, anchorDate: new Date(2026, 9, 1), createdAt: new Date(2026, 9, 1), updatedAt: new Date(2026, 9, 1), ...bill } as Bill, payments, NOW);
const paid = (billId: string, month: number, amount: number) =>
  ({ id: `${billId}-${month}`, userId: "u1", billId, periodKey: `2026-${month}`, amount, paidDate: new Date(2026, month - 1, 10), createdAt: new Date(2026, month - 1, 10) }) as BillPayment;

const rent = make({ id: "rent", name: "Rent", amount: 400, dueDay: 10 }, [paid("rent", 10, 390), paid("rent", 11, 395)]);
const net = make({ id: "net", name: "Internet", amount: 30, dueDay: 25 }, [paid("net", 10, 30)]);
/** Two months unpaid: October, and November since the 5th. */
const phone = make({ id: "phone", name: "Phone", amount: 20, dueDay: 5 });
const gym = make({ id: "gym", name: "Gym", amount: 25, dueDay: 1, isActive: false });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());

describe("the sections of the list", () => {
  it("puts each bill in one section, the most pressing first, and leaves the empty ones out", () => {
    const sections = billSections([rent, gym, net, phone], NOW, i18n.t);
    expect(sections.map((s) => [s.key, s.bills.map((b) => b.id)])).toEqual([
      ["outstanding", ["phone", "net"]],
      ["settled", ["rent"]],
      ["inactive", ["gym"]],
    ]);
  });

  it("totals this period only, and gives a section that owes nothing a note instead", () => {
    const [toPay, settled, off] = billSections([rent, gym, net, phone], NOW, i18n.t);
    // November's 30 and 20; October's 20 belongs to the late tile.
    expect(toPay.total).toBe(50);
    expect(settled.total).toBe(395);
    expect([off.total, !!off.note]).toEqual([undefined, true]);
  });
});

describe("what a row says of its bill", () => {
  it("dates it by the oldest day it was owed, by its next day once paid", () => {
    expect(deadlineFact(phone, i18n.t, "en", NOW)).toMatchObject({ label: i18n.t("bills.labelPayBy"), value: "5 Oct", color: "var(--expense-text)" });
    expect(deadlineFact(net, i18n.t, "en", NOW)).toEqual({ label: i18n.t("bills.labelPayBy"), value: "25 Nov" });
    expect(deadlineFact(rent, i18n.t, "en", NOW)).toEqual({ label: i18n.t("bills.labelNextDue"), value: "10 Dec" });
  });

  it("says how much is late, how many days are left, what was paid", () => {
    const chip = (bill: typeof rent) => render(<StatusChip bill={bill} formatCurrency={money} now={NOW} />).container.textContent;
    expect(chip(phone)).toBe(i18n.t("bills.chipOverdue", { count: 2, amount: "£40.00" }));
    expect(chip(net)).toBe(i18n.t("bills.dueInDays", { count: 10 }));
    expect(chip(rent)).toBe("✓ £395.00");
    expect(render(<BillSubtitle bill={rent} formatCurrency={money} />).container.textContent).toBe(i18n.t("bills.fixedAmount"));
  });

  it("opens the bill that was pressed", async () => {
    const open = vi.fn();
    render(<BillStrip bills={[net, phone]} section="outstanding" density="simple" formatCurrency={money} categoryFor={() => undefined} onOpenDetails={open} now={NOW} flash={() => ""} />);
    await userEvent.click(screen.getByText("Internet"));
    expect(open.mock.calls.map(([bill]) => bill.id)).toEqual(["net"]);
  });
});

describe("the two months' cards", () => {
  it("counts what is left of this month and what is paid", async () => {
    const open = vi.fn();
    const bills = [rent, net, phone, gym];
    const { container } = render(<PeriodSummary breakdown={monthForecast(bills, NOW, 0)} formatCurrency={money} onOpenBreakdown={open} />);
    // 30 + 20 left, 395 paid: one of the three that run.
    expect(container).toHaveTextContent(i18n.t("bills.nOfMPaidLeft", { paid: 1, total: 3, left: "£50.00" }));
    await userEvent.click(screen.getByRole("button"));
    expect(open).toHaveBeenCalledOnce();
  });

  it("adds next month's bills up", () => {
    const { container } = render(<NextMonthCard forecast={monthForecast([rent, net, phone, gym], NOW, 1)} formatCurrency={money} onOpenBreakdown={() => {}} />);
    expect(container).toHaveTextContent("£450.00"); // 400 + 30 + 20
  });
});
