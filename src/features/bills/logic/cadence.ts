import type { Bill, BillFrequency } from "../../../shared/types/IndexTypes";
import { getIntervalCount } from "./periods";

// Returns the i18n key + count for a bill's cadence, e.g. "every 2 months".

export function getFrequencyLabel(bill: Pick<Bill, "frequency" | "intervalCount">): { key: string; count: number } {
  const interval = getIntervalCount(bill);
  if (interval === 1) {
    const simple: Record<BillFrequency, string> = { weekly: "bills.weekly", monthly: "bills.monthly", yearly: "bills.yearly" };
    return { key: simple[bill.frequency], count: 1 };
  }
  const every: Record<BillFrequency, string> = { weekly: "bills.everyNWeeks", monthly: "bills.everyNMonths", yearly: "bills.everyNYears" };
  return { key: every[bill.frequency], count: interval };
}

/** A Bootstrap theme colour, used as its "-subtle" background and "-emphasis" text. */
export type CadenceTone = "primary" | "info" | "warning" | "secondary" | "success" | "dark";

/** One colour per cadence, so the eye learns it: every month is always blue, every year always green. */
export function cadenceTone(bill: Pick<Bill, "frequency" | "intervalCount">): CadenceTone {
  const interval = getIntervalCount(bill);
  if (bill.frequency === "weekly") return "dark";
  if (bill.frequency === "yearly") return "success";
  if (interval === 1) return "primary";
  if (interval === 2) return "info";
  if (interval === 3) return "warning";
  return "secondary";
}

/** Bills gathered by how often they come, shortest cycle first. Order inside a group is kept as given. */
export function groupByCadence<T extends Pick<Bill, "frequency" | "intervalCount">>(bills: T[]): { key: string; bills: T[] }[] {
  const months = (bill: T) => {
    const interval = getIntervalCount(bill);
    return bill.frequency === "weekly" ? interval / 4 : bill.frequency === "yearly" ? interval * 12 : interval;
  };
  const groups = new Map<string, { key: string; span: number; bills: T[] }>();
  for (const bill of bills) {
    const key = `${bill.frequency}-${getIntervalCount(bill)}`;
    const group = groups.get(key) ?? { key, span: months(bill), bills: [] };
    group.bills.push(bill);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.span - b.span).map(({ key, bills }) => ({ key, bills }));
}
