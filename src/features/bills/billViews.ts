/**
 * The three ways «Πάγια» lists its bills: `list` a card per bill with its dates (`BillStrip`); `month` this month's bills
 * on a line, against the pay day (`BillMonthTimeline`); `year` the twelve months ahead, and what each bill costs a year.
 */
export type BillView = "list" | "month" | "year";

export const BILL_VIEWS: readonly BillView[] = ["list", "month", "year"];

/** A view remembered on the device (`bills-view-2`) as one of the three; anything else («timeline» included) → the list. */
export function billViewFrom(stored: unknown): BillView {
  return (BILL_VIEWS as readonly unknown[]).includes(stored) ? (stored as BillView) : "list";
}

/**
 * A choice kept under the older key (`bills-view`), as the view that took it in. The key differs because `timeline` meant
 * this month's line there.
 */
export function billViewFromOld(stored: unknown): BillView {
  switch (stored) {
    case "timeline":
      return "month";
    case "months":
    case "cost":
      return "year";
    default:
      return "list";
  }
}
