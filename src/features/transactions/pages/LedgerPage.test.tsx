import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { pickFrom } from "../../../test/selectField";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { LedgerPage } from "./LedgerPage";
import { BUSINESS_CATEGORY_ID } from "../../../shared/utils/categories";

// «Βιβλίο κινήσεων», opened: the page itself, not only the sums behind it —
// the category filter once threw before the page could draw at all.

const NOW = new Date(2026, 9, 26, 12);
const day = (d: number) => new Date(2026, 9, d, 10);
const tx = (id: string, type: "income" | "expense", categoryId: string, amount: number, d: number) =>
  ({ id, userId: "u", type, categoryId, amount, description: id, date: day(d), createdAt: day(d), updatedAt: day(d) }) as Transaction;

// «Άλλο» is both an income and an expense category: two ids, one name.
const CATEGORIES = [
  { id: "food", name: "Food", type: "expense", icon: "🛒" },
  { id: "other-out", name: "Other", type: "expense", icon: "•" },
  { id: "other-in", name: "Other", type: "income", icon: "•" },
] as Category[];
const RECORDS = [tx("Groceries", "expense", "food", 50, 3), tx("Odd job", "income", "other-in", 120, 5), tx("Gift", "expense", "other-out", 30, 7)];

// The cards there are, and other records than those above, where a test needs them.
const cards = vi.hoisted(() => ({ list: [] as unknown[], records: undefined as unknown[] | undefined }));

// The section's tabs in the header have their own test (`SectionTabs.test.tsx`).
vi.mock("../../layout/SectionTabs", () => ({ SectionTabs: () => null }));
vi.mock("../hooks/useTransactions", () => ({
  useTransactions: () => ({ data: cards.records ?? RECORDS, isLoading: false }),
  useCategories: () => ({ data: CATEGORIES }),
}));
vi.mock("../../accounts/useMoneyAccounts", () => ({ useAccountList: () => cards.list }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));
vi.mock("../components/TransactionsViewModal", () => ({ default: () => null }));
// The search's names, in both languages, without the user document: one business, «Pharmacy».
vi.mock("../hooks/useSearchNames", async () => {
  const { buildSearchNames } = await import("../transactionFilter");
  const { default: i18next } = await import("../../../i18n");
  const names = buildSearchNames([i18next.getFixedT("el"), i18next.getFixedT("en")], [{ id: "b1", name: "Pharmacy" }]);
  return { useSearchNames: () => names };
});

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());
afterEach(() => {
  cards.list = [];
  cards.records = undefined;
});

describe("the ledger page", () => {
  it("opens, and a name that is both an income and an expense category shows both", async () => {
    render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("Groceries")).toBeInTheDocument();

    await pickFrom(screen.getByLabelText("Category"), /Other$/);
    expect(screen.getByText("Odd job")).toBeInTheDocument();
    expect(screen.getByText("Gift")).toBeInTheDocument();
    expect(screen.queryByText("Groceries")).toBeNull();
  });

  it("a deleted card's record is listed and counted, under no other card's name or filter", async () => {
    cards.list = [
      { id: "eb", name: "Eurobank", kind: "bank", main: true },
      { id: "rev", name: "Revolut", kind: "bank" },
    ];
    cards.records = [{ ...RECORDS[0], accountId: "gone" }, RECORDS[2]];
    render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );
    const row = (name: string) => screen.getByText(name).closest("button")!;
    expect(row("Groceries")).not.toHaveTextContent("Eurobank");
    // The one that names no card still counts on the main one.
    expect(row("Gift")).toHaveTextContent("Eurobank");
    // 50 + 30, the deleted card's 50 in it: the tile, and «Where it went».
    expect(screen.getAllByText("€80.00")).toHaveLength(2);
    await pickFrom(screen.getByLabelText("Card"), /Eurobank/);
    expect(screen.queryByText("Groceries")).toBeNull();
    expect(screen.getByText("Gift")).toBeInTheDocument();
  });

  it("a line of «Where it went» opens the records behind it, with its total", async () => {
    render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );
    const whereOut = screen.getByRole("heading", { name: /Where it went/ }).parentElement!;
    await userEvent.click(within(whereOut).getByRole("button", { name: /Food/ }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("1 record · October 2026")).toBeInTheDocument();
    expect(within(sheet).getByText("€50.00", { selector: "strong" })).toBeInTheDocument();
    expect(within(sheet).getByText("Groceries")).toBeInTheDocument();
    // Only the food: the gift is another category, the odd job money in.
    expect(within(sheet).queryByText("Gift")).toBeNull();
    expect(within(sheet).queryByText("Odd job")).toBeNull();
  });

  it("folds «Where it went» away from the chevron opposite its title, and remembers it on this device", async () => {
    localStorage.removeItem("ledger-where-out-open");
    const { unmount } = render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );
    const fold = screen.getByRole("button", { name: /Where it went/ });
    expect(fold).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(localStorage.getItem("ledger-where-out-open")).toBe("false");
    // «Where it came from» is its own fold, still open.
    expect(screen.getByRole("button", { name: /Where it came from/ })).toHaveAttribute("aria-expanded", "true");
    unmount();

    render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: /Where it went/ })).toHaveAttribute("aria-expanded", "false");
    localStorage.removeItem("ledger-where-out-open");
  });

  it("offers «Business» once a closing wrote a record, keeps exactly those, and finds them by the business's name", async () => {
    // A profit of 260 and a loss of 40, as the business page writes them.
    const business = [
      { ...tx("Profit · Pharmacy", "income", BUSINESS_CATEGORY_ID, 260, 9), businessId: "b1" },
      { ...tx("Loss · Pharmacy", "expense", BUSINESS_CATEGORY_ID, 40, 10), businessId: "b1" },
    ];
    RECORDS.push(...business);
    try {
      render(
        <MemoryRouter>
          <LedgerPage />
        </MemoryRouter>,
      );
      const sum = (label: string) => screen.getByText(label, { selector: "span" }).nextElementSibling!.textContent;
      await pickFrom(screen.getByLabelText("Category"), /Business/);
      expect(screen.getByLabelText("Category")).toHaveTextContent("Business");
      expect(screen.getByText("Profit · Pharmacy")).toBeInTheDocument();
      expect(screen.getByText("Loss · Pharmacy")).toBeInTheDocument();
      expect(screen.queryByText("Groceries")).toBeNull();
      expect(screen.queryByText("Odd job")).toBeNull();
      // By hand: in 260, out 40, net +220 — the two closings' profit and loss.
      expect([sum("In"), sum("Out"), sum("Net")]).toEqual(["€260.00", "€40.00", "+€220.00"]);

      await pickFrom(screen.getByLabelText("Category"), "All categories");
      await userEvent.type(screen.getByPlaceholderText(/search/i), "pharmacy");
      expect(screen.getByText("Profit · Pharmacy")).toBeInTheDocument();
      expect(screen.queryByText("Groceries")).toBeNull();
      await userEvent.clear(screen.getByPlaceholderText(/search/i));
      // «Δουλειά» finds them on an English screen too.
      await userEvent.type(screen.getByPlaceholderText(/search/i), "δουλεια");
      expect(screen.getByText("Loss · Pharmacy")).toBeInTheDocument();
      expect(screen.queryByText("Gift")).toBeNull();
    } finally {
      RECORDS.splice(RECORDS.length - business.length, business.length);
    }
  });

  // One kind at a time (owner, 2026-12-15: «single select»).
  it("shows one kind at a time, and the sums follow", async () => {
    render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );
    const kinds = screen.getByRole("group", { name: "Kind" });
    const sum = (label: string) => screen.getByText(label, { selector: "span" }).nextElementSibling!.textContent;
    expect(within(kinds).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(within(kinds).getByRole("button", { name: "Income" }));
    expect(screen.getByText("Odd job")).toBeInTheDocument();
    expect(screen.queryByText("Groceries")).toBeNull();
    expect([sum("In"), sum("Out")]).toEqual(["€120.00", "€0.00"]);

    await userEvent.click(within(kinds).getByRole("button", { name: "Expenses" }));
    // The one tapped replaces the one before: only expenses now.
    expect(within(kinds).getByRole("button", { name: "Income" })).toHaveAttribute("aria-pressed", "false");
    expect(within(kinds).getByRole("button", { name: "Expenses" })).toHaveAttribute("aria-pressed", "true");
    expect(within(kinds).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Odd job")).toBeNull();
    expect([sum("In"), sum("Out")]).toEqual(["€0.00", "€80.00"]);

    await userEvent.click(within(kinds).getByRole("button", { name: "All" }));
    expect(screen.getByText("Groceries")).toBeInTheDocument();
  });
});

// R67: the page reads the app's one day (`useToday`). Left open overnight it
// counted from the day it was opened; now it moves on with the day, and to the
// new month when it was showing this one — a month picked stays.
describe("the ledger left open overnight", () => {
  const moveTo = (at: Date) =>
    act(() => {
      vi.setSystemTime(at);
      document.dispatchEvent(new Event("visibilitychange"));
    });
  const perDay = () => screen.getByText("Spent per day").nextElementSibling;
  const renderPage = () =>
    render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );
  afterEach(() => vi.setSystemTime(NOW));

  it("divides the month's spending by one more day the next morning", () => {
    renderPage();
    // Out: groceries 50 + gift 30 = 80, over the 26 days of October so far.
    expect(perDay()).toHaveTextContent("€3.08");
    moveTo(new Date(2026, 9, 27, 7));
    // The same 80 over 27 days.
    expect(perDay()).toHaveTextContent("€2.96");
    expect([Math.round((80 / 26) * 100) / 100, Math.round((80 / 27) * 100) / 100]).toEqual([3.08, 2.96]);
  });

  it("turns to the new month at midnight when it was showing this one, and stays on a month picked", async () => {
    vi.setSystemTime(new Date(2026, 9, 31, 23));
    const { unmount } = renderPage();
    expect(screen.getByText("October 2026")).toBeInTheDocument();
    moveTo(new Date(2026, 10, 1, 8));
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    // Nothing in November yet: October's records are not in it.
    expect(screen.queryByText("Groceries")).toBeNull();
    unmount();

    vi.setSystemTime(new Date(2026, 9, 31, 23));
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Prev" }));
    expect(screen.getByText("September 2026")).toBeInTheDocument();
    moveTo(new Date(2026, 10, 1, 8));
    expect(screen.getByText("September 2026")).toBeInTheDocument();
    // Two steps on from September is November, this month: ‹ › reaches it and stops there.
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("October 2026")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });
});
