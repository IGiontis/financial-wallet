import { useTranslation } from "react-i18next";
import { FiBook, FiCalendar, FiCheckSquare, FiCreditCard, FiList, FiPieChart, FiPlusCircle, FiSliders } from "react-icons/fi";
import { PageTabs, type PageTabLink } from "../../shared/components/PageTabs";
import { useBillsNeedingAttention } from "../bills/useBills";
import { useIncomesNeedingAttention } from "../incomes/useIncomes";

/** The sections whose pages are tabs in the page header rather than entries under the menu item. */
export type Section = "transactions" | "incomes" | "bills" | "calendar";

/**
 * A section's pages as the header's tabs (owner, 2026-12-04: «τα πάγια, τα
 * έσοδα, το ημερολόγιο, οι συναλλαγές να είναι όλα εσωτερικά tabs στο header
 * αντί για εκεί έξω»). The menu has ONE entry per section; its pages — each
 * still its own address, so a link, «back» and a bookmark land on the right
 * one — are the tabs at the foot of the header band (`PageTabs` link mode).
 * What a page shows inside itself (Λίστα · Μήνας · Χρονιά, Απλό · Κανονικό ·
 * Αναλυτικό) stays below the header, in the page.
 *
 * The counts that rode on the menu's sub-entries ride on the tab now: bills
 * due on «Πληρωμές», incomes waiting on «Εισπράξεις». Same hooks as the menu,
 * same cached lists — no extra read.
 */
export function SectionTabs({ section }: { section: Section }) {
  const { t } = useTranslation();
  const billsDue = useBillsNeedingAttention();
  const incomesWaiting = useIncomesNeedingAttention();

  const sections: Record<Section, { label: string; links: PageTabLink[] }> = {
    transactions: {
      label: t("nav.transactions"),
      links: [
        // Short: the title above already says «Συναλλαγές», and the full names did not fit a phone (R61).
        { to: "/transactions/new", label: t("nav.tabNewTransaction"), icon: FiPlusCircle, primary: true },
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
