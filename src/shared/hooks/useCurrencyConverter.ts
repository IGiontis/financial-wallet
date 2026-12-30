import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "./useAuth";
import { getUser } from "../../firebase/firestore";
import { canConvert, convertAmount, fetchExchangeRates, readStoredRates } from "../../firebase/exchangeRate";
import type { Currency } from "../../shared/types/IndexTypes";
import { currencySymbol } from "../utils/currency";
import { formsClosed } from "../utils/formOpen";
import { round2 } from "../utils/rounding";

const NO_RATES: Record<string, number> = {};

// ─── Query keys ───────────────────────────────────────────────────────────────

export const exchangeRateKeys = {
  rates: () => ["exchangeRates"] as const,
  user: (uid: string) => ["userCurrency", uid] as const,
};

// ─── useCurrencyConverter ─────────────────────────────────────────────────────

export function useCurrencyConverter() {
  const { currentUser } = useAuth();
  const { i18n } = useTranslation();
  const uid = currentUser?.uid ?? "";

  // Currency + locale change only from the Settings screen, which updates this
  // cache itself — so there's no reason to keep re-reading the user document.
  const { data: userData, isLoading: userLoading } = useQuery({
    queryKey: exchangeRateKeys.user(uid),
    queryFn: () => getUser(uid),
    enabled: !!uid,
    staleTime: 1000 * 60 * 30,
  });

  const baseCurrency = (userData?.baseCurrency ?? "EUR") as Currency;
  const chosenCurrency = (userData?.currency ?? "EUR") as Currency;

  // Cached 1 hour, and only asked for when there is something to convert: otherwise every cold start would spend the shared
  // API key's monthly allowance for nothing. New rates wait for an open form to close: what is typed in it was shown and is
  // read back with the same ones.
  const { data: fetchedRates, isLoading: ratesLoading } = useQuery({
    queryKey: exchangeRateKeys.rates(),
    queryFn: () => fetchExchangeRates(formsClosed),
    enabled: !!userData && baseCurrency !== chosenCurrency,
    staleTime: 1000 * 60 * 60,
    retry: 2,
  });

  // What came back the last time this device had a connection. Read once: it
  // only ever changes by way of a fetch, which replaces `fetchedRates` anyway.
  const storedRates = useMemo(() => readStoredRates(), []);

  // Yesterday's rates beat no rates.
  const rates = fetchedRates?.rates ?? storedRates?.rates ?? NO_RATES;
  const isLoading = ratesLoading || userLoading;

  // With no rate for the currency chosen, everything is shown AND typed in the base one: a figure is never written under a
  // sign it was not converted to, so it cannot be saved as another amount.
  const converts = canConvert(baseCurrency, chosenCurrency, rates);
  const displayCurrency = converts ? chosenCurrency : baseCurrency;

  // Convert amount from baseCurrency (or a given currency) to displayCurrency
  const convert = useCallback(
    (amount: number, fromCurrency?: Currency): number => convertAmount(amount, fromCurrency ?? baseCurrency, displayCurrency, rates),
    [baseCurrency, displayCurrency, rates],
  );

  // To the cent, as money is stored. `stored` is the amount the field was opened with, in the base currency: left as it was
  // shown it is given back untouched, since there and back through a rate can lose a cent.
  const convertToBase = useCallback(
    (amount: number, stored?: number): number =>
      stored !== undefined && amount === round2(convert(stored)) ? stored : round2(convertAmount(amount, displayCurrency, baseCurrency, rates)),
    [convert, displayCurrency, baseCurrency, rates],
  );

  // Follows the user's language: Greek writes 1.234,56 €, English €1,234.56. One formatter per locale/currency pair keeps it
  // off the hot path in long lists.
  const formatter = useMemo(
    () =>
      new Intl.NumberFormat(i18n.resolvedLanguage ?? "en", {
        style: "currency",
        currency: displayCurrency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [i18n.resolvedLanguage, displayCurrency],
  );

  // What is no figure is a dash, never «NaN €».
  const format = useCallback(
    (amount: number, fromCurrency?: Currency): string => {
      const shown = convert(amount, fromCurrency);
      return Number.isFinite(shown) ? formatter.format(shown) : "—";
    },
    [formatter, convert],
  );

  return {
    convert,
    format,
    convertToBase,
    baseCurrency,
    displayCurrency,
    /** The display currency's sign («€», «$», «£», «CHF») — an amount input's suffix. */
    symbol: currencySymbol(displayCurrency),
    isLoading,
    /** Set when the amounts are being converted with rates from an earlier session. */
    ratesAsOf: !fetchedRates && storedRates ? new Date(storedRates.fetchedAt) : undefined,
    /** The currency chosen in Settings, when there is no rate for it: the figures are in the base one until there is. */
    ratesMissing: converts || isLoading ? undefined : chosenCurrency,
  };
}
