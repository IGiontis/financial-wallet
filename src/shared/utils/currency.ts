/**
 * EVERY currency the app offers, in the order Settings lists them. A new one is one line here, plus its code in `index.html`
 * and the README. `sign` is what stands at the end of an amount field (its code where it has none), `small` what fits the
 * wallet's note, `demoRate` how many of it a dollar buys in the demo. A figure goes through `useCurrencyConverter().format`,
 * an input's suffix through `currencySymbol`: `currency.test.ts` refuses a sign or a code typed anywhere else.
 */
const TABLE = {
  EUR: { name: "Euro", sign: "€", demoRate: 0.92 },
  USD: { name: "US Dollar", sign: "$", demoRate: 1 },
  GBP: { name: "British Pound", sign: "£", demoRate: 0.79 },
  CHF: { name: "Swiss Franc", sign: "CHF", small: "₣", demoRate: 0.88 },
} satisfies Record<string, { name: string; sign: string; small?: string; demoRate: number }>;

export type Currency = keyof typeof TABLE;

export const CURRENCIES = Object.keys(TABLE) as Currency[];

export const isCurrency = (code: unknown): code is Currency => typeof code === "string" && Object.hasOwn(TABLE, code);

/** The demo's rates, against the dollar. */
export const DEMO_CURRENCY_RATES: Record<string, number> = Object.fromEntries(CURRENCIES.map((code) => [code, TABLE[code].demoRate]));

/** «€», «$», «£», «CHF». Unknown codes fall back to the browser's narrow symbol, then to the code itself; no code at all is the euro. */
export function currencySymbol(currency: string | undefined): string {
  if (!currency) return TABLE.EUR.sign;
  if (isCurrency(currency)) return TABLE[currency].sign;
  try {
    const parts = new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

/** The sign in one letter, for a spot that holds no more (the wallet's note, a menu's icon). */
export function smallCurrencySign(currency: string | undefined): string {
  const row: { sign: string; small?: string } | undefined = isCurrency(currency) ? TABLE[currency] : undefined;
  return row?.small ?? currencySymbol(currency);
}

/** «EUR — Euro (€)» — the Settings picker's line for a currency; its sign only when it is more than the code again. */
export const currencyLabel = (currency: Currency): string => {
  const { name, sign } = TABLE[currency];
  return `${currency} — ${name}${sign === currency ? "" : ` (${sign})`}`;
};

/**
 * Every money sign and currency code an amount may arrive with, typed or pasted: «214,50 €», «$1,842.30», «120 EUR». Strip
 * these, and the spaces, before reading the number.
 */
export const MONEY_MARKS = new RegExp(`[\\s\\p{Sc}]|${CURRENCIES.join("|")}`, "giu");

/**
 * A figure for a calendar's cell, its currency's one letter against it and no cents: «430€», «€430». In a phone's (about 40px)
 * thousands are cut to «1,5k€», «12k€», «123k€»; with `room` they are written whole.
 */
export function cellFigure(lang: string, currency: string): (amount: number, room?: boolean) => string {
  const sign = smallCurrencySign(currency);
  const signFirst = new Intl.NumberFormat(lang, { style: "currency", currency }).formatToParts(1)[0].type === "currency";
  const signed = (figure: string) => (signFirst ? sign + figure : figure + sign);
  const whole = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
  const tenths = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  return (amount, room = false) => signed(amount >= 1000 && !room ? `${(amount < 9950 ? tenths : whole).format(amount / 1000)}k` : whole.format(amount));
}
