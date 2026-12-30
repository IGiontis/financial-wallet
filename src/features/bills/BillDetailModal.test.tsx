import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import BillDetailModal from "./BillDetailModal";
import { stripCard } from "./billStrip";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

// The window of one bill, by itself: its large figure is the card's, this year and the last payments show first and the rest
// opens, and nothing there changes anything. Its payments are paid and corrected in a view of their own, behind its actions.
// The other actions and the way back from what they ask: `BillsPage.overdue`, `BillsPage.arrived`.

const NOW = new Date(2026, 9, 5, 10); // 5 October 2026
const money = (n: number) => `€${n.toFixed(2)}`;

vi.mock("../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ accounts: [], latest: undefined, transactions: [] }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

const paid = (key: string, amount = 60, extra: Partial<BillPayment> = {}) => {
  const [y, m] = key.split("-").map(Number);
  return { id: key, userId: "u", billId: "b", periodKey: key, amount, paidDate: new Date(y, m - 1, 8), transactionId: `t-${key}`, createdAt: new Date(y, m - 1, 8), ...extra } as BillPayment;
};
/** Every month from the first to the last. */
const months = (from: [number, number], count: number) => Array.from({ length: count }, (_, i) => new Date(from[0], from[1] - 1 + i, 1)).map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);

const status = (bill: Partial<Bill>, payments: BillPayment[]) =>
  computeBillStatus({ id: "b", userId: "u", name: "Water", amount: 60, categoryId: "c", frequency: "monthly", dueDay: 10, isActive: true, anchorDate: new Date(2025, 9, 1), createdAt: new Date(2025, 9, 1), updatedAt: NOW, ...bill } as Bill, payments, NOW);

const show = (bill: ReturnType<typeof status>, on: Partial<Parameters<typeof BillDetailModal>[0]> = {}) => {
  const none = () => {};
  render(
    <BillDetailModal bill={bill} categoryLabel="💧 Home" formatCurrency={money} isBusy={false} onClose={none} onMarkPaid={none} onUndoPayment={none} onEditPayment={none} onDeletePayment={none} onPayPeriod={none} onSettleOverdue={none} onEdit={none} onDelete={none} onToggle={none} {...on} />,
  );
  return screen.getByRole("dialog");
};
const standing = () => document.querySelector("[class*=_standing_]") as HTMLElement;
const figure = () => document.querySelector("[class*=_standingFigure_]")!.textContent;
const rows = () => [...document.querySelectorAll("[id^=payment-]")].map((row) => row.id.replace("payment-", ""));
const squares = () => screen.getAllByRole("img", { name: / — / }).map((b) => b.getAttribute("aria-label")!.split(" — ")[0]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => vi.setSystemTime(NOW));
afterAll(() => {
  vi.useRealTimers();
});

describe("what it says first", () => {
  const kept = months([2025, 10], 12).map((k) => paid(k)); // to September 2026

  it("not due yet: its usual figure, its day, how often and of what", () => {
    const dialog = show(status({}, kept));
    expect(figure()).toBe("€60.00");
    expect(standing()).toHaveTextContent("Not paid this period");
    expect(standing()).toHaveTextContent("Due 10 Oct 2026");
    expect(dialog).toHaveTextContent("💧 Home · Monthly");
    // By the month already: no share of it.
    expect(dialog).not.toHaveTextContent("a month");
  });

  it("every two months: what it comes to a month", () => {
    const dialog = show(status({ amount: 25.5, intervalCount: 2 }, months([2025, 10], 12).filter((_, i) => i % 2 === 0).map((k) => paid(k, 25.5))));
    expect(25.5 / 2).toBe(12.75);
    expect(dialog).toHaveTextContent("€12.75 a month");
  });

  it("paid: what was paid, on which day, and the next", () => {
    show(status({}, [...kept, paid("2026-10", 64.2, { paidDate: new Date(2026, 9, 2) })]));
    expect(figure()).toBe("€64.20");
    expect(standing()).toHaveTextContent("Paid on 2 Oct 2026");
    expect(standing()).toHaveTextContent("10 Nov 2026");
  });

  it("a variable one: an estimate, said to be one, until it is paid", () => {
    const bill = { isVariableAmount: true };
    show(status(bill, [paid("2026-08", 50), paid("2026-09", 70), ...months([2025, 10], 10).map((k) => paid(k, 60))]));
    expect(figure()).toMatch(/^~€60\.00/);
  });

  it("the figure is the card's, whatever the bill's state", () => {
    const states: [Parameters<typeof status>[0], BillPayment[], "outstanding" | "settled"][] = [
      [{}, kept, "outstanding"],
      [{}, kept.slice(0, 9), "outstanding"],
      [{ graceDays: 20, dueDay: 2 }, kept.slice(0, 11), "outstanding"],
      [{}, [...kept, paid("2026-10", 45)], "settled"],
      [{ isVariableAmount: true }, kept.slice(0, 10), "outstanding"],
    ];
    for (const [bill, payments, section] of states) {
      const one = status(bill, payments);
      const card = stripCard(one, section, NOW);
      show(one);
      expect(figure()!.replace(/[a-z ]+$/i, "")).toBe(`${card.approx ? "~" : ""}${money(card.amount)}`);
      cleanup();
    }
  });

  it("late: said once, with this month's day only while it is still to come", () => {
    // September late, October due on the 10th.
    show(status({}, kept.slice(0, 11)));
    expect(standing()).toHaveTextContent(/^€60\.00⚠ 1 unpaid since 10 Sep 2026Due 10 Oct 2026$/);
    cleanup();
    // October itself late since the 2nd, and nothing before it.
    show(status({ dueDay: 2 }, kept));
    expect(standing()).toHaveTextContent(/^€60\.00⚠ 1 unpaid since 2 Oct 2026$/);
  });

  it("late with this month's day come too: the figure holds both, and the line says what is late", () => {
    // September late since the 22nd, October inside its days since the 2nd: 60 + 60.
    show(status({ graceDays: 20, dueDay: 2 }, kept.slice(0, 11)));
    expect(figure()).toBe("€120.00");
    expect(standing()).toHaveTextContent(/1 unpaid since 2 Sep 2026 · €60\.00/);
    expect(standing()).toHaveTextContent("Waiting to be paid · You have until 22 Oct 2026");
  });

  it("paused, stopped or not begun: that, as its card's chip says it", () => {
    show(status({ pause: { from: "2026-10", to: "2026-12" } }, kept));
    expect(standing()).toHaveTextContent("Paused until Dec 2026");
    cleanup();
    show(status({ pause: { from: "2026-10" } }, kept));
    expect(standing()).toHaveTextContent("Stopped Oct 2026");
    cleanup();
    show(status({ startsOn: "2026-12" }, []));
    expect(standing()).toHaveTextContent("Starts 10 Dec 2026");
    expect(standing()).not.toHaveTextContent("Due ");
  });
});

describe("its payments", () => {
  const kept = months([2025, 10], 12).map((k) => paid(k));

  it("the last three, newest first, then all of them, and back", async () => {
    const dialog = show(status({}, kept));
    expect(dialog).toHaveTextContent("Last payments");
    expect(rows()).toEqual(["2026-09", "2026-08", "2026-07"]);
    await userEvent.click(within(dialog).getByRole("button", { name: "All (12)" }));
    expect(rows()).toEqual([...months([2025, 10], 12)].reverse());
    await userEvent.click(within(dialog).getByRole("button", { name: "Fewer" }));
    expect(rows()).toHaveLength(3);
  });

  it("three or fewer: nothing to open", () => {
    const dialog = show(status({ anchorDate: new Date(2026, 6, 1), createdAt: new Date(2026, 6, 1) }, kept.slice(-3)));
    expect(dialog).toHaveTextContent("Payment history");
    expect(within(dialog).queryByRole("button", { name: /^All \(/ })).toBeNull();
  });

  it("where it is read, neither a payment nor a month can be pressed", () => {
    const dialog = show(status({}, kept));
    expect(within(dialog).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Close", "All years", "All (12)", "Actions", "Pay"]);
  });

  it("behind the actions: the last six, then all, and «‹» leads back a view at a time", async () => {
    const dialog = show(status({}, kept));
    const press = (name: string) => userEvent.click(within(dialog).getByRole("button", { name }));
    await press("Actions");
    await press("Payments");
    expect(within(dialog).getByRole("heading")).toHaveTextContent("Payments");
    expect(within(dialog).getByRole("button", { name: "Back" })).toHaveFocus();
    expect(rows()).toEqual([...months([2026, 4], 6)].reverse());
    await press("All (12)");
    expect(rows()).toEqual([...months([2025, 10], 12)].reverse());
    await press("Back");
    expect(within(dialog).getByRole("group", { name: "Actions" })).toBeInTheDocument();
    await press("Back");
    expect(rows()).toHaveLength(3);
    expect(within(dialog).getByRole("button", { name: "Actions" })).toHaveFocus();
  });

  it("a weekly bill has no months: its payments are only corrected, and with none the row is not there", async () => {
    show(status({ frequency: "weekly" }, [paid("2026-09")]), { opensOn: "actions" });
    expect(screen.getByRole("button", { name: "Payments" })).toHaveAccessibleDescription("Correct a payment");
    cleanup();
    show(status({ frequency: "weekly" }, []), { opensOn: "actions" });
    expect(screen.queryByRole("button", { name: "Payments" })).toBeNull();
    cleanup();
    show(status({}, []), { opensOn: "actions" });
    expect(screen.getByRole("button", { name: "Payments" })).toHaveAccessibleDescription("Pay a month, or correct a payment");
  });
});

describe("its months", () => {
  it("this year's alone, then every year", async () => {
    const dialog = show(status({}, months([2025, 10], 12).map((k) => paid(k))));
    const key = () => within(dialog).queryByRole("button", { name: "What the colours mean" });
    expect(key()).toBeNull();
    expect(squares()).toHaveLength(12);
    expect(squares().every((s) => s.endsWith("2026"))).toBe(true);
    await userEvent.click(within(dialog).getByRole("button", { name: "All years" }));
    expect(squares().filter((s) => s.endsWith("2025"))).toEqual(["Oct 2025", "Nov 2025", "Dec 2025"]);
    expect(key()).not.toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "This year only" }));
    expect(squares()).toHaveLength(12);
  });

  it("every two months: both months of each payment, the last one's January with its year", () => {
    show(status({ intervalCount: 2 }, months([2025, 10], 12).filter((_, i) => i % 2 === 0).map((k) => paid(k))));
    expect(squares()).toEqual([..."Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").map((m) => `${m} 2026`), "Jan 2027"]);
  });

  it("an earlier year that still owes stays in sight", () => {
    // December 2025 was never paid.
    show(status({}, months([2025, 10], 12).filter((k) => k !== "2025-12").map((k) => paid(k))));
    expect(squares()).toContain("Dec 2025");
  });
});
