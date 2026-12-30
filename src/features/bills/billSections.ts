import type { TFunction } from "i18next";
import type { BillWithStatus } from "../../shared/types/IndexTypes";
import type { StripSection } from "./billStrip";
import { billOverdue, daysUntilDeadline, outstandingTotal, paidThisPeriod, restingNow, startsLater } from "./billsUtils";

export interface BillSection {
  key: StripSection;
  title: string;
  bills: BillWithStatus[];
  /** What is owed or was paid; a section that owes nothing has a `note` instead. */
  total?: number;
  note?: string;
  tone: string;
}

/** The list's sections, in reading order: to pay, paid, not begun, stopped, switched off. An empty one is left out. */
export function billSections(bills: BillWithStatus[], now: Date, t: TFunction): BillSection[] {
  // Each bill's days worked out once (they walk its arrears), counted from the oldest payment it owes, so four periods
  // behind sorts above one.
  const days = new Map(bills.map((b) => [b, daysUntilDeadline(b, now) ?? Number.MAX_SAFE_INTEGER]));
  const byDeadline = (a: BillWithStatus, b: BillWithStatus) => days.get(a)! - days.get(b)!;
  // Anything still owed is still to pay, including a bill paid for this period that is behind on an earlier one.
  const owes = (b: BillWithStatus) => !b.isPaidThisPeriod || billOverdue(b, now).count > 0;
  // Switched off: nothing to pay, so not among what is — listed last, by name.
  const running = bills.filter((b) => b.isActive);
  const inactive = bills.filter((b) => !b.isActive).sort((a, b) => a.name.localeCompare(b.name));
  // Off this period (paused, stopped, or not begun) and owing nothing from before: at the foot of the list, greyed, under a
  // heading that says why. One that is behind on months before its pause stays up top: it owes.
  const resting = (b: BillWithStatus) => restingNow(b, now);
  const notYet = running.filter((b) => resting(b) && !!startsLater(b, now)).sort((a, b) => (startsLater(a, now)?.getTime() ?? 0) - (startsLater(b, now)?.getTime() ?? 0) || a.name.localeCompare(b.name));
  const stopped = running.filter((b) => resting(b) && !startsLater(b, now)).sort((a, b) => a.name.localeCompare(b.name));
  const current = running.filter((b) => !resting(b));
  const outstanding = current.filter(owes).sort(byDeadline);
  // Most recently settled first: the section is read to confirm that something went through.
  const settled = current.filter((b) => !owes(b)).sort((a, b) => (b.lastPaidDate?.getTime() ?? 0) - (a.lastPaidDate?.getTime() ?? 0));

  // What is left on each period, not its price, and every part paid, not only the latest, on the other side. The current
  // periods only: `outstandingTotal` leaves earlier ones to the late tile, so nothing is counted twice.
  const all: BillSection[] = [
    { key: "outstanding", title: t("bills.sectionOutstanding"), bills: outstanding, total: outstandingTotal(outstanding), tone: "var(--expense-text)" },
    { key: "settled", title: t("bills.sectionSettled"), bills: settled, total: settled.reduce((s, b) => s + paidThisPeriod(b), 0), tone: "var(--income-text)" },
    // No totals: nothing is owed on them this period, and a figure would say there was.
    { key: "later", title: t("bills.sectionLater"), bills: notYet, note: t("bills.sectionLaterNote"), tone: "var(--text-2)" },
    { key: "stopped", title: t("bills.sectionStopped"), bills: stopped, note: t("bills.sectionStoppedNote"), tone: "var(--text-2)" },
    { key: "inactive", title: t("bills.sectionInactive"), bills: inactive, note: t("bills.sectionInactiveNote"), tone: "var(--text-2)" },
  ];
  return all.filter((section) => section.bills.length > 0);
}
