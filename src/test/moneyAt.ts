import { convertAmount } from "../firebase/exchangeRate";
import type { Currency } from "../shared/types/IndexTypes";
import { CURRENCIES } from "../shared/utils/currency";
import { round2 } from "../shared/utils/rounding";

/** What `useCurrencyConverter` gives an account in euro that looks at `display`, one euro buying `rate` of it: for a form's test. */
export function moneyAt(rate: number, display: Currency = CURRENCIES[2]) {
  const rates = { EUR: 1, [display]: rate };
  const convert = (n: number) => convertAmount(n, "EUR", display, rates);
  return {
    baseCurrency: "EUR" as Currency,
    displayCurrency: display,
    convert,
    convertToBase: (n: number, stored?: number) => (stored !== undefined && n === round2(convert(stored)) ? stored : round2(convertAmount(n, display, "EUR", rates))),
    format: (n: number, from: string = "EUR") => new Intl.NumberFormat("en", { style: "currency", currency: display }).format(convertAmount(n, from, display, rates)),
  };
}
