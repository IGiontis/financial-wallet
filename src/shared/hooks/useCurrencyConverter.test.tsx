import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import { RATES_STORAGE_KEY } from "../../firebase/exchangeRate";
import { useCurrencyConverter } from "./useCurrencyConverter";

// 1 USD = 0.92 EUR = 0.79 GBP. The expected figures are worked out by hand from these, not with the app's own sums.
const RATES = { USD: 1, EUR: 0.92, GBP: 0.79 };

const account = vi.hoisted(() => ({ uid: "u1" as string | undefined, user: {} as Record<string, unknown> }));
vi.mock("./useAuth", () => ({ useAuth: () => ({ currentUser: account.uid ? { uid: account.uid } : null }) }));
vi.mock("../../firebase/firestore", () => ({ getUser: async () => account.user }));

const fetcher = vi.fn();

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useCurrencyConverter(), { wrapper });
}

/** Opened, with the account and any rates answered. */
async function opened(user: Record<string, unknown>) {
  account.user = user;
  const { result } = open();
  await waitFor(() => {
    expect(result.current.baseCurrency).toBe(user.baseCurrency ?? "EUR");
    expect(result.current.displayCurrency).toBe(user.currency ?? "EUR");
    expect(result.current.isLoading).toBe(false);
  });
  return result;
}

/** The spaces `Intl` puts before a sign are not the ones typed here. */
const plain = (text: string) => text.replace(/\s/g, " ");
const cents = (n: number) => Math.round(n * 100) / 100;

beforeEach(async () => {
  localStorage.clear();
  account.uid = "u1";
  fetcher.mockReset().mockResolvedValue({ ok: true, json: async () => ({ result: "success", conversion_rates: RATES }) });
  vi.stubGlobal("fetch", fetcher);
  await i18n.changeLanguage("en");
});
afterEach(() => vi.unstubAllGlobals());

describe("useCurrencyConverter — one currency", () => {
  it("the figure is itself both ways, and no rates are asked for", async () => {
    const money = await opened({ baseCurrency: "EUR", currency: "EUR" });
    expect(money.current.convert(5905.23)).toBe(5905.23);
    expect(money.current.convertToBase(5905.23)).toBe(5905.23);
    expect(money.current.symbol).toBe("€");
    expect(money.current.ratesMissing).toBe(false);
    expect(money.current.ratesAsOf).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("an account with no currency chosen counts in euro", async () => {
    const money = await opened({});
    expect(money.current.baseCurrency).toBe("EUR");
    expect(money.current.displayCurrency).toBe("EUR");
  });
});

describe("useCurrencyConverter — another currency on screen", () => {
  it("converts through the dollar: 100 € = 108.70 $, 92 € = 79 £", async () => {
    const dollars = await opened({ baseCurrency: "EUR", currency: "USD" });
    expect(cents(dollars.current.convert(100))).toBe(108.7);
    expect(dollars.current.symbol).toBe("$");
    const pounds = await opened({ baseCurrency: "EUR", currency: "GBP" });
    expect(cents(pounds.current.convert(92))).toBe(79);
  });

  it.each([
    ["EUR", "USD"],
    ["EUR", "GBP"],
    ["GBP", "EUR"],
    ["USD", "GBP"],
  ])("%s ↔ %s: there and back is the same figure to the cent", async (baseCurrency, currency) => {
    const money = await opened({ baseCurrency, currency });
    for (const amount of [0, 0.01, 0.1, 33.33, 5905.23, 1234567.89, -72.25]) {
      expect(money.current.convertToBase(money.current.convert(amount))).toBeCloseTo(amount, 6);
      expect(money.current.convert(money.current.convertToBase(amount))).toBeCloseTo(amount, 6);
    }
  });

  it("a figure already in the currency on screen is written as it is", async () => {
    const money = await opened({ baseCurrency: "EUR", currency: "USD" });
    expect(money.current.convert(50, "USD")).toBe(50);
    expect(money.current.format(50, "USD")).toBe("$50.00");
    expect(money.current.format(92)).toBe("$100.00");
  });
});

describe("useCurrencyConverter — how a figure is written", () => {
  it("in the reader's language: 1.234,50 € in Greek, €1,234.50 in English, always two decimals", async () => {
    const english = await opened({ baseCurrency: "EUR", currency: "EUR" });
    expect(english.current.format(1234.5)).toBe("€1,234.50");
    await i18n.changeLanguage("el");
    const greek = await opened({ baseCurrency: "EUR", currency: "EUR" });
    expect(plain(greek.current.format(1234.5))).toBe("1.234,50 €");
  });
});

describe("useCurrencyConverter — when the rates do not come", () => {
  const down = () => fetcher.mockRejectedValue(new Error("offline"));

  it("uses the last ones this device had, and says how old they are", async () => {
    const fetchedAt = new Date(2026, 11, 20, 9).getTime();
    localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify({ base: "USD", rates: { USD: 1, EUR: 0.5 }, fetchedAt }));
    down();
    const money = await opened({ baseCurrency: "EUR", currency: "USD" });
    expect(money.current.convert(100)).toBe(200);
    expect(money.current.ratesAsOf).toEqual(new Date(fetchedAt));
    expect(money.current.ratesMissing).toBe(false);
  });

  it("today's rates take the place of the old ones", async () => {
    localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify({ base: "USD", rates: { USD: 1, EUR: 0.5 }, fetchedAt: 1 }));
    const money = await opened({ baseCurrency: "EUR", currency: "USD" });
    await waitFor(() => expect(money.current.ratesAsOf).toBeUndefined());
    expect(cents(money.current.convert(92))).toBe(100);
  });

  it("with none at all, hands the figure back and says it was not converted", async () => {
    down();
    const money = await opened({ baseCurrency: "EUR", currency: "USD" });
    expect(money.current.convert(100)).toBe(100);
    expect(money.current.convertToBase(100)).toBe(100);
    expect(money.current.ratesMissing).toBe(true);
    expect(money.current.ratesAsOf).toBeUndefined();
  });
});

describe("useCurrencyConverter — a figure that is none", () => {
  it.each([Number.NaN, Infinity])("%s is written as a dash", (broken) => {
    const { result } = open();
    expect(result.current.format(broken)).toBe("—");
    expect(result.current.format(0)).toMatch(/0[.,]00/);
  });
});

describe("useCurrencyConverter — signed out", () => {
  it("counts in euro and asks for nothing", () => {
    account.uid = undefined;
    account.user = { baseCurrency: "USD", currency: "GBP" };
    const { result } = open();
    expect(result.current.displayCurrency).toBe("EUR");
    expect(result.current.isLoading).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
