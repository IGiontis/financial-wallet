/**
 * Greek drops the accent in capitals («ΗΜΕΡΟΜΗΝΙΑ»). `toUpperCase()` keeps it, and `toLocaleUpperCase("el")` depends on the
 * browser, so it is taken off here first. Dropping it from a vowel before ι or υ would make the pair a diphthong, so that ι/υ
 * takes a dialytika (Μάιος → ΜΑΪΟΣ).
 */
export function localeUpperCase(text: string, language: string | undefined): string {
  if (!language?.startsWith("el")) return text.toLocaleUpperCase(language);
  return text
    .normalize("NFD")
    .replace(/([αεουΑΕΟΥ])́([ιΙ])(?![́̈])/g, "$1$2̈")
    .replace(/([αεηοΑΕΗΟ])́([υΥ])(?![́̈])/g, "$1$2̈")
    .replace(/́/g, "")
    .normalize("NFC")
    // Plain upper-casing from here: the accents are already gone, and this
    // way the result does not depend on the engine's Greek rules.
    .toUpperCase();
}

/** The first letter as a capital, its accent kept (a lone Greek capital has one: «Έως»): a phrase that opens a line. */
export const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
