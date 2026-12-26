/** Dividing leaves some figures a hair short: 29 / 100 × 100 is 28.999999999999996, and a cut would lose one. */
const HAIR = 1e-6;

/** A percent as a whole number, cut and not rounded: 99.9 is still 99, never «done». */
export const wholePercent = (percent: number) => Math.floor(percent + HAIR);

/** An amount cut to the cent: a share that must not add up to more than there is. */
export const floorCents = (amount: number) => Math.floor(amount * 100 + HAIR) / 100;

/**
 * An amount to the cent, the only precision money has. Compare figures only after it: 256.02 + 333.33 + 410.65 is
 * 999.9999999999999, not 1000. `+ 0`: a hair below nothing is 0, never «−0».
 */
export const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

/** An amount in whole cents, 0 for anything that is not a number: sums of these are exact. */
export const toCents = (amount: unknown) => (typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount * 100) : 0);
