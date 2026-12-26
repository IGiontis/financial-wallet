import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "./useAuth";
import { getUser } from "../../firebase/firestore";
import { fetchExchangeRates, convertAmount, readStoredRates } from "../../firebase/exchangeRate";
import type { Currency } from "../../shared/types/IndexTypes";
import { currencySymbol } from "../utils/currency";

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
  const displayCurrency = (userData?.currency ?? "EUR") as Currency;

  // Cached 1 hour, and only asked for when there is something to convert: otherwise every cold start would spend the shared
  // API key's monthly allowance for nothing.
  const { data: fetchedRates, isLoading: ratesLoading } = useQuery({
    queryKey: exchangeRateKeys.rates(),
    queryFn: fetchExchangeRates,
    enabled: !!userData && baseCurrency !== displayCurrency,
    staleTime: 1000 * 60 * 60,
    retry: 2,
  });

  // What came back the last time this device had a connection. Read once: it
  // only ever changes by way of a fetch, which replaces `fetchedRates` anyway.
  const storedRates = useMemo(() => readStoredRates(), []);

  // Yesterday's rates beat no rates. With neither, `convert` hands the amount back untouched, and `ratesMissing` tells a
  // screen not to present that as a converted figure.
  const rateData = fetchedRates ?? storedRates;

  const rates = useMemo(() => rateData?.rates ?? {}, [rateData]);
  const isLoading = ratesLoading || userLoading;

  // Convert amount from baseCurrency (or a given currency) to displayCurrency
  const convert = useCallback(
    (amount: number, fromCurrency?: Currency): number => {
      if (!rateData) return amount;
      return convertAmount(amount, fromCurrency ?? baseCurrency, displayCurrency, rates);
    },
    [rateData, baseCurrency, displayCurrency, rates],
  );

  const convertToBase = useCallback(
    (amount: number): number => {
      if (!rateData) return amount;
      return convertAmount(amount, displayCurrency, baseCurrency, rates);
    },
    [rateData, displayCurrency, baseCurrency, rates],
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
    /** The display currency's sign («€», «$», «£») — an amount input's suffix. */
    symbol: currencySymbol(displayCurrency),
    isLoading,
    /** Set when the amounts are being converted with rates from an earlier session. */
    ratesAsOf: !fetchedRates && storedRates ? new Date(storedRates.fetchedAt) : undefined,
    /** No rates at all, and two different currencies — the figures are not converted. */
    ratesMissing: !rateData && baseCurrency !== displayCurrency,
  };
}
