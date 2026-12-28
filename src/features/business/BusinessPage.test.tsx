import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import BusinessPage from "./BusinessPage";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";
import { tileFigure, tileTone } from "../../test/moneyTile";

// The month shown turns with the calendar (`useToday`) when it was the one we are in — and a month picked stays.

const BUSINESS: Business = { id: "b1", name: "Café", incomeLines: [{ id: "in", name: "Till" }], expenseLines: [] } as unknown as Business;
const closing = (id: string, date: Date, amount: number): BusinessEntry =>
  ({ id, userId: "u", businessId: "b1", date, incomes: [{ lineId: "in", amount }], expenses: [], createdAt: date, updatedAt: date }) as BusinessEntry;
// One closing in September, one in October: the month ‹ › reaches back to September.
const ENTRIES = [closing("sep", new Date(2026, 8, 10), 100), closing("oct", new Date(2026, 9, 12), 200)];

vi.mock("./useBusiness", () => ({
  useBusinesses: () => [[BUSINESS], () => {}],
  useBusinessEntries: () => ({ data: ENTRIES, isLoading: false }),
  useDeleteClosing: () => ({ mutateAsync: vi.fn() }),
  useDeleteBusiness: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("./ClosingWizard", () => ({ default: () => null }));
vi.mock("./BusinessWizard", () => ({ default: () => null }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useAccessState: () => "on" }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceMissing: () => false }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, displayCurrency: "EUR", baseCurrency: "EUR" }),
}));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// jsdom has no media queries: a desk-wide screen.
vi.mock("../../shared/hooks/useNarrowScreen", () => ({ useNarrowScreen: () => false }));

const NIGHT = new Date(2026, 9, 31, 23);
const MORNING = new Date(2026, 10, 1, 8);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());
afterEach(() => vi.setSystemTime(NIGHT));

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/business"]}>
      <BusinessPage />
    </MemoryRouter>,
  );
const moveTo = (at: Date) =>
  act(() => {
    vi.setSystemTime(at);
    document.dispatchEvent(new Event("visibilitychange"));
  });
const month = () => screen.getByRole("heading", { level: 2, name: /2026/ }).textContent;

describe("«Business» left open overnight", () => {
  it("turns to the new month at midnight when it was showing this one", () => {
    vi.setSystemTime(NIGHT);
    renderPage();
    expect(month()).toBe("October 2026");
    moveTo(MORNING);
    expect(month()).toBe("November 2026");
    // November is this month now: no step past it.
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
  });

  it("stays on a month picked, and can step on into the new one", async () => {
    vi.setSystemTime(NIGHT);
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(month()).toBe("September 2026");
    moveTo(MORNING);
    expect(month()).toBe("September 2026");
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(month()).toBe("October 2026");
    // Before midnight October was the last; now November is reachable.
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(month()).toBe("November 2026");
  });
});

describe("the month's figures", () => {
  it("turnover in, expenses out, the profit on its own side, and the days open their list", async () => {
    vi.setSystemTime(NIGHT);
    renderPage();
    expect(["Turnover", "Expenses", "Profit"].map((label) => [tileFigure(label), tileTone(label)])).toEqual([["€200.00", "income"], ["€0.00", "expense"], ["+€200.00", "income"]]);
    await userEvent.click(screen.getByRole("button", { name: /^Days: 1, / }));
    expect(screen.getByRole("dialog")).toHaveTextContent("€200.00");
  });

  it("a month with no closing: nothing on either side, and no list to open", () => {
    vi.setSystemTime(MORNING);
    renderPage();
    expect([tileFigure("Days"), tileTone("Profit")]).toEqual(["0", undefined]);
    expect(screen.queryByRole("button", { name: /^Days: / })).toBeNull();
  });
});
