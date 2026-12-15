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

  it("Transactions: new first, the list, the ledger", () => {
    at("/transactions", "transactions");
    expect(shown()).toEqual([
      ["New", "/transactions/new"],
      ["All", "/transactions"],
      ["Ledger", "/transactions/ledger"],
    ]);
    expect(lit()).toEqual(["/transactions"]);
  });

  // R62 (owner's «Α», 2026-12-15): «Νέα» stands first and apart — not one of the tabs under the sliding pill.
  it("Transactions: «New» apart from the others, outside their track, ringed on its own page", () => {
    at("/transactions", "transactions");
    const nav = screen.getByRole("navigation");
    const action = within(nav).getByRole("link", { name: "New" });
    const track = within(nav).getByRole("link", { name: "All" }).parentElement!;
    expect(track).not.toContainElement(action);
    expect(within(track).getAllByRole("link").map((a) => a.textContent)).toEqual(["All", "Ledger"]);
    expect(action.className).not.toMatch(/actionOn/);
  });

  it("on «New» itself: it is the page lit, and no tab of the track is", () => {
    at("/transactions/new", "transactions");
    const action = within(screen.getByRole("navigation")).getByRole("link", { name: "New" });
    expect(lit()).toEqual(["/transactions/new"]);
    expect(action.className).toMatch(/actionOn/);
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
