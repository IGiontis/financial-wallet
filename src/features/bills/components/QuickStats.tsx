import { MoneyTile, MoneyTiles, type MoneyTileProps } from "../../../shared/components/MoneyTile";
import { useTranslation } from "react-i18next";
import { FiAlertCircle, FiBarChart2, FiCalendar, FiList } from "react-icons/fi";
import type { BillWithStatus } from "../../../shared/types/IndexTypes";
import { daysUntilDeadline, earliestDeadline, groupBills, overdueBills, totalsAreApproximate, restingNow } from "../billsUtils";
import { dateFormat } from "../../../shared/utils/dates";
import { WhatBillsLeave } from "./WhatBillsLeave";

export function QuickStats({
  bills,
  formatCurrency,
  onOpenActive,
  onOpenOverdue,
  onOpenNext,
}: {
  bills: BillWithStatus[];
  formatCurrency: (n: number) => string;
  onOpenActive: () => void;
  onOpenOverdue: () => void;
  /** What the next payment's day holds: every bill on it, and what they come to. */
  onOpenNext: () => void;
}) {
  const { t, i18n } = useTranslation();
  const active = bills.filter((b) => b.isActive);
  // Off right now — the holiday house this winter, the flat that was left. The
  // "N paused" line under the count existed before anything could be paused.
  const stopped = active.filter((b) => restingNow(b)).length;
  const grouped = groupBills(active);
  // The same list the tile opens, so the number and the names cannot disagree.
  const overdue = overdueBills(bills);
  const overdueCount = overdue.bills.length;
  const avgMonthly = active.reduce((s, b) => s + b.monthlyEquivalent, 0);
  const approximate = totalsAreApproximate(active);

  // Soonest unpaid bill, measured by when the money is actually needed — for a
  // bill behind on earlier periods, the oldest one it still owes.
  const nextBill = grouped.overdue[0] ?? grouped.upcoming.find((b) => b.deadline);
  const nextDays = nextBill ? daysUntilDeadline(nextBill) : undefined;
  const nextDeadline = nextBill ? earliestDeadline(nextBill) : undefined;

  const nextValue = nextDeadline ? dateFormat("dayShort", i18n.resolvedLanguage ?? "en").format(nextDeadline) : "—";
  const nextSub = nextBill ? nextBill.name : t("bills.allSettled");
  const nextInk = nextDays === undefined || nextDays > 5 ? undefined : nextDays < 0 ? "var(--expense-text)" : "var(--goal-text)";

  const stats: (MoneyTileProps & { label: string })[] = [
    {
      value: String(overdueCount),
      label: t("bills.overdueCount"),
      icon: FiAlertCircle,
      ink: overdueCount > 0 ? "var(--expense-text)" : undefined,
      sub: overdueCount > 0 ? formatCurrency(overdue.total) : t("bills.noneLate"),
      // "Three late" is a headline; which three is what you act on.
      onOpen: overdueCount > 0 ? onOpenOverdue : undefined,
    },
    { value: nextValue, label: t("bills.nextUp"), icon: FiCalendar, ink: nextInk, sub: nextSub, onOpen: nextBill ? onOpenNext : undefined },
    {
      // A tilde, because neither figure is firm: variable bills carry an estimate, and anything not billed monthly is an average.
      value: `${approximate.monthly ? "~" : ""}${formatCurrency(avgMonthly)}`,
      label: t("bills.avgMonthly"),
      icon: FiBarChart2,
      sub: t("bills.perYearShort", { amount: `${approximate.yearly ? "~" : ""}${formatCurrency(avgMonthly * 12)}` }),
      title: approximate.monthly ? t("bills.approximate") : undefined,
    },
    {
      value: String(active.length - stopped),
      label: t("bills.totalActive"),
      icon: FiList,
      sub: stopped + (bills.length - active.length) > 0 ? t("bills.pausedCount", { count: stopped + (bills.length - active.length) }) : t("bills.allRunning"),
      // The one stat with an obvious follow-up question: which ones?
      onOpen: active.length > 0 ? onOpenActive : undefined,
    },
  ];

  return (
    <>
      <MoneyTiles narrow className="mb-2">
        {stats.map((tile) => (
          <MoneyTile key={tile.label} {...tile} />
        ))}
      </MoneyTiles>
      <WhatBillsLeave bills={bills} formatCurrency={formatCurrency} />
    </>
  );
}
