import { describe, expect, it } from "vitest";
import { countable, countText } from "./countText";

const money = (n: number, locale = "el", currency = "EUR") => new Intl.NumberFormat(locale, { style: "currency", currency }).format(n);

describe("countText", () => {
  it("is what the formatter itself would write at that share, in every language and currency", () => {
    for (const [locale, currency] of [["el", "EUR"], ["en", "EUR"], ["en", "GBP"], ["en-US", "USD"], ["de-CH", "CHF"]])
      for (const total of [1234567.89, 8719.15, 1000, 48.71, 0.05])
        for (const share of [0, 0.004, 0.1, 0.5, 0.999]) {
          const cents = Math.floor(Math.round(total * 100) * share);
          expect(countText(money(total, locale, currency), share)).toBe(money(cents / 100, locale, currency));
        }
  });

  it("ends on the figure exactly as it was given", () => {
    for (const text of ["8.719,15 €", "€1,000.00", "−5.610,00 €", "24,1%"]) expect(countText(text, 1)).toBe(text);
  });

  it("keeps a sign, and counts whole numbers and percentages with one decimal", () => {
    expect(countText("−1.200,00 €", 0.5)).toBe("−600,00 €");
    expect(countText("65%", 0.5)).toBe("32%");
    expect(countText("24,1%", 0.5)).toBe("12,0%");
    // Three digits after the mark are thousands, not decimals.
    expect(countText("1.200 €", 0.5)).toBe("600 €");
    expect(countText("1.200 €", 0)).toBe("0 €");
  });

  it("reads the Swiss thousands with either mark: which one is written depends on the browser", () => {
    for (const mark of ["'", "’"]) expect(countText(`CHF 1${mark}234${mark}567.89`, 0.5)).toBe(`CHF 617${mark}283.94`);
  });

  it("leaves alone a zero, a dash, words and more than one number", () => {
    for (const text of ["0,00 €", "—", "", "2 εκπρόθεσμα", "26 Δεκ 2026", "2.302,98 € / 2.450,05 €"]) {
      expect(countable(text)).toBe(false);
      expect(countText(text, 0.3)).toBe(text);
    }
  });
});
