import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import i18n from "../../../i18n";
import { AnalyticsPage } from "./AnalyticsPage";
import type { Transaction } from "../../../shared/types/IndexTypes";

// R67: «Στατιστικά» reads the app's one day (`useToday`). Left open overnight
// it counted up to the day it was opened on; now it moves on with the day. And
// that day is ONE reading, taken at its first look: a record written later the
// same day is still counted — the page keeps whole days, never a time of day.

const data = vi.hoisted(() => ({ transactions: [] as Transaction[] }));
let n = 0;
const spent = (amount: number, date: Date): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", categoryId: "food", amount, description: "", date, createdAt: date, updatedAt: date }) as Transaction;

vi.mock("../../transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: data.transactions, isLoading: false, isSuccess: true }),
  useCategories: () => ({ data: [{ id: "food", name: "Groceries", type: "expense", icon: "🛒" }] }),
}));
vi.mock("../useFixedMonth", () => ({ useFixedMonth: () => ({ income: 0, bills: 0 }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR", format: (v: number) => `€${v.toFixed(2)}` }) }));
// The charts and the cards with hooks of their own are tested on their own; here, the figures at the top.
vi.mock("../../transactions/components/TransactionInsights", () => ({ TransactionInsights: () => null }));
vi.mock("../components/TwoWayCard", () => ({ TwoWayCard: () => null }));
vi.mock("../components/CategoryTrendCard", () => ({ CategoryTrendCard: () => null }));
vi.mock("../components/CashFlowCard", () => ({ CashFlowCard: () => null }));
vi.mock("../components/IncomesBillsCard", () => ({ IncomesBillsCard: () => null }));
vi.mock("../components/WeekdayChart", () => ({ default: () => null }));
vi.mock("../components/MonthPaceChart", () => ({ default: () => null }));
vi.mock("../components/CategorySparklines", () => ({ default: () => null }));
vi.mock("../components/MonthWaterfall", () => ({ default: () => null }));
vi.mock("../components/IncomeMonthsChart", () => ({ default: () => null }));
vi.mock("../components/IncomeSources", () => ({ default: () => null }));
vi.mock("../components/MoneyFlowSankey", () => ({ default: () => null }));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  // One month on screen: the month we are in.
  localStorage.setItem("analytics-range", JSON.stringify("1m"));
});

const moveTo = (at: Date) =>
  act(() => {
    vi.setSystemTime(at);
    document.dispatchEvent(new Event("visibilitychange"));
  });
const spending = () => within(screen.getByRole("region", { name: "Expenses · 1 month" })).getByText(/^€/).textContent;

describe("«Statistics» and the app's one day", () => {
  it("left open overnight into a new month, counts the new month", () => {
    data.transactions = [spent(50, new Date(2026, 9, 20)), spent(20, new Date(2026, 10, 1, 7))];
    vi.setSystemTime(new Date(2026, 9, 31, 23)); // 31 October, late
    render(<AnalyticsPage />);
    // October: the 50 alone.
    expect(spending()).toBe("€50.00");
    moveTo(new Date(2026, 10, 1, 8)); // 1 November, the next morning
    // November: the 20 of this morning alone.
    expect(spending()).toBe("€20.00");
  });

  it("counts a record written at 23:00 when the day was read at 09:00", () => {
    // The app first looked at the day at 09:00 (the shared reading); the page opens in the evening.
    vi.setSystemTime(new Date(2026, 10, 10, 9));
    data.transactions = [spent(50, new Date(2026, 10, 3)), spent(30, new Date(2026, 10, 10, 23))];
    const first = render(<AnalyticsPage />);
    first.unmount();
    vi.setSystemTime(new Date(2026, 10, 10, 23, 30));
    render(<AnalyticsPage />);
    // 50 + 30: the 23:00 one is today's, as much as the 3rd's is this month's.
    expect(spending()).toBe("€80.00");
    expect(50 + 30).toBe(80);
  });
});
