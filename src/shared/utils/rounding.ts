/** Dividing leaves some figures a hair short: 29 / 100 × 100 is 28.999999999999996, and a cut would lose one. */
const HAIR = 1e-6;

/** A percent as a whole number, cut and not rounded: 99.9 is still 99, never «done». */
export const wholePercent = (percent: number) => Math.floor(percent + HAIR);

/** An amount cut to the cent: a share that must not add up to more than there is. */
export const floorCents = (amount: number) => Math.floor(amount * 100 + HAIR) / 100;

/** An amount to the cent. */
export const round2 = (n: number) => Math.round(n * 100) / 100;
