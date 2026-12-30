import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import BusinessPage from "./BusinessPage";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";
import { tileFigure, tileOf, tileTone } from "../../test/moneyTile";

// The month shown turns with the calendar (`useToday`) when it was the one we are in — and a month picked stays.

const BUSINESS: Business = { id: "b1", name: "Café", incomeLines: [{ id: "in", name: "Till" }], expenseLines: [] } as unknown as Business;
const closing = (id: string, date: Date, amount: number): BusinessEntry =>
  ({ id, userId: "u", businessId: "b1", date, incomes: [{ lineId: "in", amount }], expenses: [], createdAt: date, updatedAt: date }) as BusinessEntry;
// One closing in September, one in October: the month ‹ › reaches back to September.
const ENTRIES = [closing("sep", new Date(2026, 8, 10), 100), closing("oct", new Date(2026, 9, 12), 200)];
const held = vi.hoisted(() => ({ businesses: [] as unknown[], entries: [] as unknown[] }));

vi.mock("./useBusiness", () => ({
  useBusinesses: () => [held.businesses, () => {}],
  useBusinessEntries: () => ({ data: held.entries, isLoading: false }),
  useDeleteClosing: () => ({ mutateAsync: vi.fn() }),
  useDeleteBusiness: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("./ClosingWizard", () => ({ default: () => null }));
vi.mock("./BusinessWizard", () => ({ default: () => null }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useAccessState: () => "on" }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceMissing: () => false, whenLate: () => {} }));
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
beforeEach(() => {
  Object.assign(held, { businesses: [BUSINESS], entries: ENTRIES });
  localStorage.clear();
});
afterAll(() => vi.useRealTimers());
afterEach(() => vi.setSystemTime(NIGHT));

const renderPage = (at = "/business") =>
  render(
    <MemoryRouter initialEntries={[at]}>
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
    await userEvent.click(screen.getByRole("button", { name: /^Closings: 1, / }));
    expect(screen.getByRole("dialog")).toHaveTextContent("€200.00");
  });

  it("a month with no closing: nothing on either side, and no list to open", () => {
    vi.setSystemTime(MORNING);
    renderPage();
    expect([tileFigure("Closings"), tileTone("Profit")]).toEqual(["0", undefined]);
    expect(screen.queryByRole("button", { name: /^Closings: / })).toBeNull();
  });
});

describe("October of two businesses, every figure by hand", () => {
  const cafe: Business = { id: "cafe", name: "Café", incomeLines: [{ id: "till", name: "Till" }], expenseLines: [{ id: "rent", name: "Rent" }, { id: "milk", name: "Milk", removed: true }] };
  const stall: Business = { id: "stall", name: "Stall", incomeLines: [{ id: "box", name: "Cash box" }], expenseLines: [{ id: "van", name: "Van" }] };
  const at = (id: string, businessId: string, date: Date, amount: number, expenses: BusinessEntry["expenses"]): BusinessEntry =>
    ({ id, userId: "u", businessId, date, incomes: [{ lineId: businessId === "cafe" ? "till" : "box", amount }], expenses, createdAt: date, updatedAt: date }) as BusinessEntry;
  const OCTOBER = [
    at("o1", "cafe", new Date(2026, 9, 1), 500.1, [{ lineId: "rent", amount: 200 }, { lineId: "milk", amount: 33.35 }]), // +266,75
    at("o5", "stall", new Date(2026, 9, 5), 80.2, [{ lineId: "van", amount: 120.45 }]), // −40,25
    at("o12", "cafe", new Date(2026, 9, 12), 99.8, [{ lineId: "milk", amount: 10.05 }, { name: "Repair", amount: 40 }]), // +49,75
    at("o31", "cafe", new Date(2026, 9, 31, 22, 59), 19.9, [{ name: "repair ", amount: 5.5 }]), // +14,40
    at("s30", "cafe", new Date(2026, 8, 30, 23, 59), 999, [{ lineId: "rent", amount: 1 }]), // September's
  ];
  beforeEach(() => {
    vi.setSystemTime(NIGHT);
    Object.assign(held, { businesses: [cafe, stall], entries: OCTOBER });
  });

  const cents = (words: string) => {
    const [, sign, figure] = words.match(/([+−]?)€([\d.]+)/)!;
    return (sign === "−" ? -1 : 1) * Math.round(Number(figure) * 100);
  };
  const sum = (words: string[]) => words.map(cents).reduce((a, b) => a + b, 0);
  const tiles = () => ["Turnover", "Expenses", screen.queryByText("Loss", { selector: "[class*=_label_]" }) ? "Loss" : "Profit", "Closings"].map((label) => [label, tileFigure(label), tileOf(label).children[2].textContent]);
  const bars = () => screen.getAllByRole("button", { name: /see which closings/ }).map((b) => b.getAttribute("aria-label")!);

  it("all of them: the tiles, the average of a day, the share spent and the days at a loss", () => {
    renderPage();
    // In: 500,10 + 80,20 + 99,80 + 19,90 = 700; over 4 days, 175. Out: 233,35 + 120,45 + 50,05 + 5,50 = 409,35, 58,5% of it.
    // Profit: 266,75 − 40,25 + 49,75 + 14,40 = 290,65.
    expect(tiles()).toEqual([
      ["Turnover", "€700.00", "≈ €175.00 a day"],
      ["Expenses", "€409.35", "58% of turnover"],
      ["Profit", "+€290.65", "Turnover − Expenses"],
      ["Closings", "4", "1 at a loss"],
    ]);
  });

  it("each business alone, and the two together are «all»", () => {
    const { unmount } = renderPage("/business?business=cafe");
    // 619,80 in, over 3 days 206,60; 288,90 out, 46,6% of it.
    expect(tiles()).toEqual([["Turnover", "€619.80", "≈ €206.60 a day"], ["Expenses", "€288.90", "47% of turnover"], ["Profit", "+€330.90", "Turnover − Expenses"], ["Closings", "3", "0 at a loss"]]);
    const one = [tileFigure("Turnover"), tileFigure("Expenses"), tileFigure("Profit")];
    unmount();
    renderPage("/business?business=stall");
    // 120,45 is one and a half times 80,20.
    expect(tiles()).toEqual([["Turnover", "€80.20", "≈ €80.20 a day"], ["Expenses", "€120.45", "150% of turnover"], ["Loss", "−€40.25", "Turnover − Expenses"], ["Closings", "1", "1 at a loss"]]);
    expect(tileTone("Loss")).toBe("expense");
    const two = [tileFigure("Turnover"), tileFigure("Expenses"), tileFigure("Loss")];
    expect(one.map((figure, i) => sum([figure, two[i]]))).toEqual([70000, 40935, 29065]);
  });

  it("the expense lines, a line taken off since and a one-off typed twice included, add up to the expenses tile", () => {
    renderPage();
    // Repair 40 + 5,50; milk 33,35 + 10,05. Of 409,35: 48,9 · 29,4 · 11,1 · 10,6%.
    expect(bars()).toEqual([
      "“Rent · Café”, €200.00: see which closings (49%, 1 time)",
      "“Van · Stall”, €120.45: see which closings (29%, 1 time)",
      "“Repair · other expense · Café”, €45.50: see which closings (11%, 2 times)",
      "“Milk · Café”, €43.40: see which closings (11%, 2 times)",
    ]);
    expect(sum(bars())).toBe(cents(tileFigure("Expenses")));
  });

  it("a renamed line is the same bar under its new name, with the same money", () => {
    held.businesses = [{ ...cafe, expenseLines: [{ id: "rent", name: "Shop rent" }, { id: "milk", name: "Milk", removed: true }] }];
    renderPage("/business?business=cafe");
    expect(bars()[0]).toBe("“Shop rent”, €200.00: see which closings (69%, 1 time)");
    expect(sum(bars())).toBe(28890);
  });

  it("a line opened lists what each closing paid on it, adding up to its bar", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: /Milk/ }));
    const dialog = within(screen.getByRole("dialog"));
    const paid = dialog.getAllByRole("listitem").map((row) => within(row).getByRole("button").getAttribute("aria-label")!);
    expect(paid.map(cents)).toEqual([1005, 3335]);
    expect(dialog.getByText("Total").parentElement).toHaveTextContent("€43.40");
  });

  it("the days opened, and the «Days» tab, list the profits that add up to the profit tile", async () => {
    const { unmount } = renderPage();
    await userEvent.click(screen.getByRole("button", { name: /^Closings: 4, 1 at a loss/ }));
    const dialog = within(screen.getByRole("dialog"));
    const listed = dialog.getAllByRole("listitem").map((row) => within(row).getByRole("button").getAttribute("aria-label")!);
    expect(listed.map(cents)).toEqual([1440, 4975, -4025, 26675]);
    expect(listed.filter((words) => /loss/i.test(words))).toHaveLength(1);
    expect(dialog.getByText("Profit").parentElement).toHaveTextContent("+€290.65");
    unmount();
    renderPage("/business?tab=days");
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent!);
    // Each row's own turnover less its expenses is its profit.
    const figures = rows.map((words) => [...words.matchAll(/[+−]?€\d+\.\d\d/g)].map(([m]) => cents(m)));
    expect(figures).toEqual([[1990, 550, 1440], [9980, 5005, 4975], [8020, 12045, -4025], [50010, 23335, 26675]]);
    expect(figures.reduce((all, [, , profit]) => all + profit, 0)).toBe(29065);
  });

  it("a month of costs alone has no share of a turnover, and is a loss", () => {
    held.entries = [{ ...OCTOBER[1], incomes: [] }];
    renderPage();
    expect(tiles()).toEqual([["Turnover", "€0.00", "≈ €0.00 a day"], ["Expenses", "€120.45", "—"], ["Loss", "−€120.45", "Turnover − Expenses"], ["Closings", "1", "1 at a loss"]]);
  });

  it("a month with no closing is all zeros", () => {
    vi.setSystemTime(MORNING);
    renderPage();
    expect(tiles()).toEqual([["Turnover", "€0.00", "—"], ["Expenses", "€0.00", "—"], ["Profit", "€0.00", "Turnover − Expenses"], ["Closings", "0", "0 at a loss"]]);
    expect(screen.queryByRole("button", { name: /see which closings/ })).toBeNull();
  });
});

it("two businesses closed on one day: two closings, one day of the average", () => {
  vi.setSystemTime(NIGHT);
  const till = (id: string, businessId: string, d: number, amount: number) => ({ ...closing(id, new Date(2026, 9, d), amount), businessId });
  Object.assign(held, { businesses: [BUSINESS, { ...BUSINESS, id: "b2", name: "Stall" }], entries: [till("a", "b1", 5, 300), till("b", "b2", 5, 100), till("c", "b1", 6, 200)] });
  renderPage();
  // 600 over the 5th and the 6th.
  expect(tileOf("Turnover").children[2]).toHaveTextContent("≈ €300.00 a day");
  expect(tileFigure("Closings")).toBe("3");
});
