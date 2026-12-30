import type { TFunction } from "i18next";
import type { BillWithStatus } from "../../shared/types/IndexTypes";
import { timeUntil } from "../incomes/incomeText";
import { currentPause, startsLater } from "./billsUtils";
import { dateFormat } from "../../shared/utils/dates";

/**
 * «Ξεκινά 1 Δεκ 2026 · σε 1 μήνα» for a bill that starts in a later month, or nothing. The same words everywhere it shows.
 */
export function billStartText(bill: BillWithStatus, now: Date, t: TFunction, locale: string): string | undefined {
  const month = startsLater(bill, now);
  if (!month || bill.isPaidThisPeriod) return undefined;
  const first = bill.nextDueDate && bill.nextDueDate >= month ? bill.nextDueDate : month;
  const date = dateFormat("day", locale).format(first);
  return `${t("bills.startsOnDate", { date })} · ${timeUntil(first, now, t, "bills")}`;
}

/** «Σε παύση ως Μαρ 2027», «Σταμάτησε Σεπ 2026», for a bill off this period, or nothing. The card's chip and its window. */
export function billPauseText(bill: BillWithStatus, t: TFunction, locale: string): string | undefined {
  const pause = currentPause(bill);
  if (bill.isPaidThisPeriod || (pause?.state !== "paused" && pause?.state !== "ended")) return undefined;
  const month = dateFormat("monthYearShort", locale);
  return pause.state === "paused" ? t("bills.chipPausedUntil", { month: month.format(pause.to!) }) : t("bills.chipStopped", { month: month.format(pause.from) });
}
