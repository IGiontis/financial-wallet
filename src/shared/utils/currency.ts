import type { Currency } from "../types/IndexTypes";

/**
 * The one place a currency's sign is spelled out: a figure goes through `useCurrencyConverter().format`, an input's suffix
 * through `currencySymbol`. A «€» typed into a screen is wrong for dollars and pounds (`currency.test.ts` refuses one).
 */
const SYMBOLS: Record<Currency, string> = { EUR: "€", USD: "$", GBP: "£" };

/** Names for the currency picker in Settings («EUR — Euro (€)»). */
const NAMES: Record<Currency, string> = { EUR: "Euro", USD: "US Dollar", GBP: "British Pound" };

export const CURRENCIES = Object.keys(SYMBOLS) as Currency[];

/** «€», «$», «£». Unknown codes fall back to the browser's narrow symbol, then to the code itself; no code at all is the euro. */
export function currencySymbol(currency: string | undefined): string {
  if (!currency) return SYMBOLS.EUR;
  if (Object.hasOwn(SYMBOLS, currency)) return SYMBOLS[currency as Currency];
  try {
    const parts = new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

/** «EUR — Euro (€)» — the Settings picker's line for a currency. */
export const currencyLabel = (currency: Currency): string => `${currency} — ${NAMES[currency]} (${currencySymbol(currency)})`;

/**
 * Every money sign and currency code an amount may arrive with, typed or pasted: «214,50 €», «$1,842.30», «120 EUR». Strip
 * these, and the spaces, before reading the number.
 */
export const MONEY_MARKS = /[\s\p{Sc}]|EUR|USD|GBP/giu;

/** A figure for a calendar's cell on a phone (about 40px): no sign and no cents, thousands in three digits — 1,45k, 12,3k. */
export function cellFigure(lang: string): (amount: number) => string {
  const whole = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
  const thousands = new Intl.NumberFormat(lang, { maximumSignificantDigits: 3 });
  return (amount) => (amount >= 1000 ? `${thousands.format(amount / 1000)}k` : whole.format(amount));
}
