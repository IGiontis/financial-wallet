import type { TFunction } from "i18next";
import type { FuelType } from "../../shared/types/IndexTypes";
import { formatUnitPrice, fuelTypeLabelKey, getUnitLabel } from "../categories/fuelTypes";
import { sameName } from "../../shared/utils/nameMatch";
import type { Fact } from "./components/TransactionReviewBody";

interface FuelFields {
  fuelType?: FuelType | "";
  pricePerUnit?: number | "";
  quantity?: number | "";
  odometer?: number | "";
  place?: string;
}

const given = (n: number | "" | undefined): n is number => n !== "" && n != null;

/** What a fill-up says, stored or still in the form: a box for each thing filled in. A place that is the record's own `name` is already on top. */
export function fuelFacts(fuel: FuelFields | undefined, name: string, t: TFunction, currency: string, locale: string): Fact[] {
  if (!fuel?.fuelType) return [];
  const unit = getUnitLabel(fuel.fuelType);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const facts: Fact[] = [{ label: t("transactions.fuelType"), value: t(fuelTypeLabelKey(fuel.fuelType)) }];
  if (given(fuel.quantity)) facts.push({ label: t("transactions.quantity"), value: `${number.format(Number(fuel.quantity))} ${unit}` });
  if (given(fuel.pricePerUnit)) facts.push({ label: t("transactions.pricePerUnitLabel", { unit }), value: formatUnitPrice(Number(fuel.pricePerUnit), currency, locale) });
  if (given(fuel.odometer)) facts.push({ label: t("transactions.odometer"), value: `${number.format(Number(fuel.odometer))} km` });
  if (fuel.place && !sameName(fuel.place, name)) facts.push({ label: t("transactions.place"), value: fuel.place });
  return facts;
}
