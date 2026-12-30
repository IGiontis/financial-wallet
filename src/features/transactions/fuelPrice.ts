import type { FuelMetadata } from "../../shared/types/IndexTypes";

/** How far price × quantity may be from the total they made: both were typed or rounded. */
const SAME = 0.02;
const to = (decimals: number, n: number) => Math.round(n * 10 ** decimals) / 10 ** decimals;

/**
 * The price per litre or kWh of a stored fill-up, in the base currency. The total is always in it; a price that does not make
 * the total was typed in another currency, and is read off the total.
 */
export const unitPriceInBase = ({ pricePerUnit, quantity, totalCost }: Pick<FuelMetadata, "pricePerUnit" | "quantity" | "totalCost">): number =>
  quantity > 0 && totalCost > 0 && Math.abs(pricePerUnit * quantity - totalCost) > SAME ? to(4, totalCost / quantity) : pricePerUnit;

/** The same on screen: as typed in the base currency, to three decimals in another. */
export function shownUnitPrice(fuel: Pick<FuelMetadata, "pricePerUnit" | "quantity" | "totalCost">, convert: (amount: number) => number): number {
  const base = unitPriceInBase(fuel);
  const shown = convert(base);
  return shown === base ? base : to(3, shown);
}

/** What is stored of a price just typed: itself when it is in the base currency, else what the total in it says. */
export const typedUnitPrice = (typed: number, quantity: number, totalInBase: number, inBaseCurrency: boolean): number =>
  inBaseCurrency || !(quantity > 0) ? typed : to(4, totalInBase / quantity);
