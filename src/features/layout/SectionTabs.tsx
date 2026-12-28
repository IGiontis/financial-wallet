import { useTranslation } from "react-i18next";
import { FiBook, FiCalendar, FiCheckSquare, FiCreditCard, FiList, FiPieChart, FiRepeat, FiSliders } from "react-icons/fi";
import { PageTabs, type PageTabLink } from "../../shared/components/PageTabs";
import { useBillsNeedingAttention } from "../bills/useBills";
import { useIncomesNeedingAttention } from "../incomes/useIncomes";

/** The sections whose pages are tabs in the page header rather than entries under the menu item. */
export type Section = "transactions" | "incomes" | "bills" | "planner" | "calendar";

/**
 * A section's pages as the header's tabs, each still its own address, so a link, «back» and a bookmark land on the right
 * one. The counts (bills due, incomes waiting) come from the menu's own hooks and cached lists: no extra read.
 */
export function SectionTabs({ section }: { section: Section }) {
  const { t } = useTranslation();
  const billsDue = useBillsNeedingAttention();
  const incomesWaiting = useIncomesNeedingAttention();

  const sections: Record<Section, { label: string; links: PageTabLink[] }> = {
    transactions: {
      label: t("nav.transactions"),
      links: [
        { to: "/transactions", label: t("nav.tabAllTransactions"), icon: FiList },
        { to: "/transactions/ledger", label: t("nav.tabLedger"), icon: FiBook },
      ],
    },
    incomes: {
      label: t("nav.incomes"),
      links: [
        { to: "/incomes", label: t("incomes.pageOverview"), icon: FiPieChart },
        { to: "/incomes/record", label: t("incomes.pageRecord"), icon: FiCheckSquare, badge: incomesWaiting, badgeTone: "warning", badgeLabel: t("nav.incomesWaiting", { count: incomesWaiting }) },
        { to: "/incomes/manage", label: t("incomes.pageManage"), icon: FiSliders },
        { to: "/incomes/all", label: t("incomes.pageAll"), icon: FiList },
      ],
    },
    bills: {
      label: t("nav.bills"),
      links: [
        { to: "/bills", label: t("bills.pageOverview"), icon: FiPieChart },
        { to: "/bills/pay", label: t("bills.pagePay"), icon: FiCheckSquare, badge: billsDue, badgeLabel: t("bills.dueCount", { count: billsDue }) },
        { to: "/bills/manage", label: t("bills.pageManage"), icon: FiSliders },
        { to: "/bills/all", label: t("bills.pageAll"), icon: FiList },
      ],
    },
    planner: {
      label: t("nav.planner"),
      links: [
        { to: "/planner", label: t("planner.pageAmounts"), icon: FiRepeat },
        { to: "/planner/months", label: t("planner.pageMonths"), icon: FiCalendar },
      ],
    },
    calendar: {
      label: t("nav.calendar"),
      links: [
        { to: "/calendar", label: t("nav.calendarPlanned"), icon: FiCalendar },
        { to: "/calendar/transactions", label: t("nav.transactionsCalendar"), icon: FiCreditCard },
      ],
    },
  };

  const { label, links } = sections[section];
  return <PageTabs label={label} links={links} />;
}

export default SectionTabs;
