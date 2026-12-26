import type { Bill, BillFrequency, BillPause } from "../../shared/types/IndexTypes";
import { parseISOMonth } from "../../shared/utils/dates";
import { installmentIntervalOptions, periodMonths } from "./billsUtils";

// What the bill form holds, and what of it counts: read by the form itself and by its check (`BillCheck`).

/** What the bill is, what it costs, when it falls, its exceptions — then the check. */
export const BILL_STEPS = ["what", "amount", "when", "extras", "review"] as const;

export interface BillFormValues {
  name: string;
  amount: number | "";
  /**
   * The four yes / no questions (variable amount, payment window, pause,
   * active): undefined until answered — a new bill starts on «Ναι» for all four
   * (owner, 2026-11-12: a yes / no starts on «Ναι»); an edit shows what is stored.
   */
  isVariableAmount: boolean | undefined;
  categoryId: string;
  frequency: BillFrequency;
  intervalCount: number | "";
  installmentCount: number | "";
  installmentIntervalMonths: number | "";
  anchorMonth: string; // "YYYY-MM" — start of the first cycle
  /** "YYYY-MM", or "" — the first month it is charged. See `Bill.startsOn`. */
  startsOn: string;
  dueDay: number | "";
  dueMonth: number | "";
  hasGrace: boolean | undefined;
  graceDays: number | "";
  /** The bill stops for a while — see `BillPause`. */
  hasPause: boolean | undefined;
  /** Comes back after a stretch, or does not come back. */
  pauseKind: "stretch" | "forever";
  pauseFrom: string; // "YYYY-MM"
  pauseTo: string; // "YYYY-MM"
  pauseYearly: boolean;
  /** Yearly: the months off, picked one by one; null until the grid is touched, so a stored run is kept as it is. */
  pauseMonths: number[] | null;
  notes: string;
  /** Off: kept in the list, counted nowhere. */
  isActive: boolean | undefined;
}

/** The most instalments a period holds, one a month: past it the last ones would fall inside the next period. */
export const maxInstalments = (v: Pick<BillFormValues, "frequency" | "intervalCount">) =>
  Math.min(12, Math.max(1, periodMonths({ frequency: v.frequency, intervalCount: Number(v.intervalCount) || 1 })));

/**
 * The instalments as they are saved. Only a period long enough to spread them over has any (a year, or several
 * months: on a monthly bill they would be a second way of saying «monthly»), and only at a spacing that fits in it.
 */
export function instalmentsOf(v: Pick<BillFormValues, "frequency" | "intervalCount" | "installmentCount" | "installmentIntervalMonths">) {
  const intervalCount = Math.max(1, Number(v.intervalCount) || 1);
  const canSplit = v.frequency === "yearly" || (v.frequency === "monthly" && intervalCount > 1);
  const count = canSplit ? Math.max(1, Number(v.installmentCount) || 1) : 1;
  const spacings = installmentIntervalOptions({ frequency: v.frequency, intervalCount, installmentCount: count });
  const typed = Number(v.installmentIntervalMonths) || 1;
  return { canSplit, count, spacings, spacing: count > 1 && spacings.includes(typed) ? typed : 1 };
}

/** The bill as typed, for asking the list's own functions about it before it is saved. */
export function draftBill(v: BillFormValues, amount: number): Bill {
  const anchor = parseISOMonth(v.anchorMonth);
  return {
    amount,
    frequency: v.frequency,
    intervalCount: Math.max(1, Number(v.intervalCount) || 1),
    dueDay: v.dueDay === "" ? undefined : Number(v.dueDay),
    dueMonth: v.dueMonth === "" ? undefined : Number(v.dueMonth),
    anchorDate: anchor ?? new Date(),
    createdAt: new Date(),
    pause: pauseFromValues(v),
  } as Bill;
}

/**
 * The pause the form currently describes, or undefined when it does not
 * describe a whole one yet. Built with no undefined keys, since Firestore
 * refuses those even inside a nested object.
 */
export function pauseFromValues(values: Pick<BillFormValues, "hasPause" | "pauseKind" | "pauseFrom" | "pauseTo" | "pauseYearly" | "pauseMonths">): BillPause | undefined {
  if (!values.hasPause || !parseISOMonth(values.pauseFrom)) return undefined;
  if (values.pauseKind === "forever") return { from: values.pauseFrom };
  if (values.pauseYearly && values.pauseMonths) return values.pauseMonths.length > 0 ? { from: values.pauseFrom, yearly: true, months: values.pauseMonths } : undefined;
  if (!parseISOMonth(values.pauseTo)) return undefined;
  return values.pauseYearly ? { from: values.pauseFrom, to: values.pauseTo, yearly: true } : { from: values.pauseFrom, to: values.pauseTo };
}

/**
 * What an edit would save, for «No change, no Save» (`useFormChanged`): an
 * answer a «no» hides does not count (a pause typed and then switched off
 * again is no change), and a window of 0 days is no window.
 */
export const billComparable = (v: BillFormValues) => ({
  name: v.name,
  amount: v.amount,
  isVariableAmount: v.isVariableAmount,
  categoryId: v.categoryId,
  frequency: v.frequency,
  intervalCount: v.intervalCount,
  installmentCount: instalmentsOf(v).count,
  installmentIntervalMonths: instalmentsOf(v).spacing,
  anchorMonth: v.anchorMonth,
  startsOn: v.startsOn,
  dueDay: v.dueDay,
  dueMonth: v.frequency === "yearly" ? v.dueMonth : "",
  graceDays: v.hasGrace && v.graceDays !== "" ? Number(v.graceDays) : 0,
  pause: pauseFromValues(v) ?? null,
  notes: v.notes,
  isActive: v.isActive,
});
