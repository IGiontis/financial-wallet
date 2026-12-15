import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { SectionTabs, type Section } from "./SectionTabs";

// One menu entry per section; its pages are the page header's tabs (owner,
// 2026-12-04). Each tab is still its own address, and the count that rode on
// the menu's sub-entry rides on the tab.

const counts = vi.hoisted(() => ({ bills: 0, incomes: 0 }));
vi.mock("../bills/useBills", () => ({ useBillsNeedingAttention: () => counts.bills }));
vi.mock("../incomes/useIncomes", () => ({ useIncomesNeedingAttention: () => counts.incomes }));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  counts.bills = 0;
  counts.incomes = 0;
});

const at = (path: string, section: Section) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <SectionTabs section={section} />
    </MemoryRouter>,
  );
const tabs = () => within(screen.getByRole("navigation")).getAllByRole("link");
const shown = () => tabs().map((a) => [a.textContent, a.getAttribute("href")]);
const lit = () => tabs().filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.getAttribute("href"));

describe("a section's pages as the header's tabs", () => {
  it("Bills: the four pages, the one open lit, its due count on «Payments»", () => {
    counts.bills = 2;
    at("/bills/pay", "bills");
    expect(shown().map(([, href]) => href)).toEqual(["/bills", "/bills/pay", "/bills/manage", "/bills/all"]);
    expect(lit()).toEqual(["/bills/pay"]);
    const pay = tabs()[1];
    expect(pay).toHaveTextContent("2");
    expect(pay).toHaveAttribute("aria-label", expect.stringContaining("2 bills need paying"));
  });

  it("lights «Summary» alone on /bills, though every page's address starts with it", () => {
    at("/bills", "bills");
    expect(lit()).toEqual(["/bills"]);
  });

  it("Income: the four pages, the waiting count on «Receipts»", () => {
    counts.incomes = 1;
    at("/incomes/record", "incomes");
    expect(shown().map(([, href]) => href)).toEqual(["/incomes", "/incomes/record", "/incomes/manage", "/incomes/all"]);
    expect(lit()).toEqual(["/incomes/record"]);
    expect(tabs()[1]).toHaveTextContent("1");
  });

  // R73 (owner, 2026-12-15): «Νέα συναλλαγή» is the band's round «+», which opens the dialog — not a tab.
  it("Transactions: the list and the ledger, no «new» page among them", () => {
    at("/transactions", "transactions");
    expect(shown()).toEqual([
      ["All", "/transactions"],
      ["Ledger", "/transactions/ledger"],
    ]);
    expect(lit()).toEqual(["/transactions"]);
  });

  it("Calendar: the two calendars, the transactions one lit on its own page", () => {
    at("/calendar/transactions", "calendar");
    expect(shown()).toEqual([
      ["Payments & income", "/calendar"],
      ["Transactions calendar", "/calendar/transactions"],
    ]);
    expect(lit()).toEqual(["/calendar/transactions"]);
  });

  it("draws no count where nothing waits", () => {
    at("/bills", "bills");
    expect(tabs()[1].textContent).toBe("Payments");
  });
});
