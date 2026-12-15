import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import i18n from "../../i18n";
import BillsPage from "./BillsPage";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillWithStatus } from "../../shared/types/IndexTypes";

// The page across a night, and where the count of bills to pay lives.
//
// The page used to read the clock once, when it opened; the menu's badge reads
// the app's shared day. A phone left the page open overnight and the two
// counted different days. The page reads the shared day too (`useToday`), so
// what it says moves with the date. Since 2026-11-17 the count is on the menu
// alone: the page has no row of link tabs over its own views (owner — one row
// of tabs/selectors per page; sub-pages only from the sidebar).
// `billsBadge.test.tsx` has the menu's count and the payment.

const OPENED = new Date(2026, 5, 20, 23); // 23:00 on Saturday 20 June 2026

const monthly = (id: string, name: string, amount: number, dueDay: number): BillWithStatus =>
  computeBillStatus(
    { id, userId: "u1", name, amount, categoryId: "c1", frequency: "monthly", dueDay, isActive: true, anchorDate: new Date(2026, 5, 1), createdAt: new Date(2026, 5, 1), updatedAt: new Date(2026, 5, 1) } as Bill,
    [],
    OPENED,
  );

const page = vi.hoisted(() => ({ bills: [] as BillWithStatus[], salary: 0, idle: () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false }) }));

// The section's tabs in the header have their own test (`SectionTabs.test.tsx`).
vi.mock("../layout/SectionTabs", () => ({ SectionTabs: () => null }));
vi.mock("./useBills", () => ({
  useBills: () => ({ data: page.bills, isLoading: false, isError: false }),
  useCreateBill: () => page.idle(),
  useUpdateBill: () => page.idle(),
  useDeleteBill: () => page.idle(),
  useMarkBillPaid: () => page.idle(),
  useUnmarkBillPaid: () => page.idle(),
  useUpdateBillPayment: () => page.idle(),
  useSettleOverdue: () => page.idle(),
  useClearBill: () => page.idle(),
}));
vi.mock("../transactions/hooks/useTransactions", () => ({
  useCategories: () => ({ data: [] }),
  useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("../incomes/useSalaryIncome", () => ({ useSalaryIncome: () => ({ monthly: page.salary, thisMonth: undefined, isLoading: false }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(OPENED);
  // Phone due the 18th (late), Power the 25th (5 days), Rent the 28th (8 days, then 7).
  page.bills = [monthly("phone", "Phone", 15, 18), monthly("power", "Power", 80, 25), monthly("rent", "Rent", 450, 28)];
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

afterAll(() => {
  vi.useRealTimers();
});

describe("«Πληρωμές» across a night", () => {
  it("has no link tabs of its own: the sub-pages are the sidebar's", () => {
    render(<BillsPage view="pay" />, { wrapper: MemoryRouter });
    expect(screen.queryByRole("link", { name: /payments/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /overview/i })).toBeNull();
  });

  it("moves to the new day when the app comes back, as the menu does", () => {
    // Detailed rows are not needed: the status chip says how far off each is.
    render(<BillsPage view="pay" />, { wrapper: MemoryRouter });
    // By hand on the 20th: Rent due the 28th is 8 days off.
    const rent = () => screen.getByText("Rent").closest("[role=button]")!;
    expect(rent()).toHaveTextContent("in 8 days");

    vi.setSystemTime(new Date(2026, 5, 21, 9));
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    // On the 21st: 7.
    expect(rent()).toHaveTextContent("in 7 days");
  }, 15_000);

  // R67: «what the bills leave» held the day it was opened on, so a page left
  // open into a new month set the old month's bills against the pay.
  it("«what the bills leave» turns to the new month with the day", () => {
    page.salary = 2000;
    vi.setSystemTime(new Date(2026, 5, 30, 23)); // 30 June, late
    try {
      render(<BillsPage view="all" />, { wrapper: MemoryRouter });
      const band = () => screen.getByRole("img", { name: "What the bills leave" }).parentElement!;
      expect(within(band()).getByText("Jun 2026")).toBeInTheDocument();
      act(() => {
        vi.setSystemTime(new Date(2026, 6, 1, 8)); // 1 July, the next morning
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(within(band()).getByText("Jul 2026")).toBeInTheDocument();
      expect(within(band()).queryByText("Jun 2026")).toBeNull();
    } finally {
      page.salary = 0;
      vi.setSystemTime(OPENED);
    }
  }, 15_000);
});
