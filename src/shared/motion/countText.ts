/** The one number of a figure: digits, with the marks that stand between them. */
const NUMBER = /\d(?:[\d.,'’\u00a0\u202f]*\d)?/g;

/** A word, not a currency's letters: «0 εκπρόθεσμα» on the way to «2 εκπρόθεσμα» would say something untrue. */
const WORD = /\p{L}{4}/u;

/** Can it count up? Only an amount or a percentage: one number, no words, and not a zero. */
export function countable(text: string): boolean {
  if (WORD.test(text)) return false;
  const found = text.match(NUMBER);
  return found?.length === 1 && /[1-9]/.test(found[0]);
}

/**
 * A written figure at `share` (0 to 1) of its way up from zero: «1.234,56 €» at a half is «617,28 €». It fills the figure's own
 * digits from the right, so the currency, the marks and the cents stay as the app's formatter wrote them, in any language.
 */
export function countText(text: string, share: number): string {
  if (share >= 1 || !countable(text)) return text;
  return text.replace(NUMBER, (number) => {
    const cents = /[.,]\d{1,2}$/.test(number) ? number.length - 1 - Math.max(number.lastIndexOf("."), number.lastIndexOf(",")) : 0;
    const digits = String(Math.floor(Number(number.replace(/\D/g, "")) * Math.max(share, 0))).padStart(cents + 1, "0");
    let left = digits.length;
    let out = "";
    for (const ch of [...number].reverse()) {
      if (left === 0) break;
      out = (/\d/.test(ch) ? digits[--left] : ch) + out;
    }
    return out;
  });
}
