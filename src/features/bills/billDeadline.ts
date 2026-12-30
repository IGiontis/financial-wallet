import type { TFunction } from "i18next";
import type { BillWithStatus } from "../../shared/types/IndexTypes";
import { billOverdue, isInGracePeriod, currentPause, startsLater } from "./billsUtils";
import { dateFormat } from "../../shared/utils/dates";

/**
 * The date cell: for anything unpaid, the last day the money must be there; for a settled bill, when it comes round again.
 */
export function deadlineFact(bill: BillWithStatus, t: TFunction, locale: string, now: Date): { label: string; value: string; color?: string } {
  const dateFmt = dateFormat("dayShort", locale);
  // Behind on anything, the date is the one the oldest of it was owed by, in red: "Pay by 30 Oct" beside three unpaid months
  // would say there is time when there is not.
  const overdue = billOverdue(bill, now);
  if (overdue.count > 0 && overdue.oldestDeadline) return { label: t("bills.labelPayBy"), value: dateFmt.format(overdue.oldestDeadline), color: "var(--expense-text)" };

  // With its year: a first payment months away, read as "30 Jun", looks like the June just gone.
  if (!bill.isPaidThisPeriod && startsLater(bill, now)) return { label: t("bills.labelNextDue"), value: bill.nextDueDate ? dateFormat("day", locale).format(bill.nextDueDate) : "—" };
  // Paid ahead: the next one may be years away, so with its year.
  if (bill.paidThrough) return { label: t("bills.labelNextDue"), value: bill.nextDueDate ? dateFormat("day", locale).format(bill.nextDueDate) : "—" };
  const pause = currentPause(bill);
  if (!bill.isPaidThisPeriod && pause?.state === "ended") return { label: t("bills.labelStopped"), value: dateFmt.format(pause.from) };
  if (!bill.isPaidThisPeriod && pause?.state === "paused") return { label: t("bills.labelResumes"), value: bill.nextDueDate ? dateFmt.format(bill.nextDueDate) : "—" };
  if (bill.isPaidThisPeriod) {
    return { label: t("bills.labelNextDue"), value: bill.nextDueDate ? dateFmt.format(bill.nextDueDate) : "—" };
  }
  if (!bill.deadline) return { label: t("bills.labelPayBy"), value: "—" };

  // Inside the grace window the two dates differ, and the later one matters: say so rather than show a date that has passed.
  // Nothing is overdue by now, so this deadline is still ahead.
  const grace = isInGracePeriod(bill, now);
  return {
    label: grace ? t("bills.labelGraceUntil") : t("bills.labelPayBy"),
    value: dateFmt.format(bill.deadline),
  };
}
