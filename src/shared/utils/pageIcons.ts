import type { IconType } from "react-icons";
import { FiBriefcase, FiCalendar, FiCreditCard, FiDollarSign, FiFolder, FiGrid, FiHome, FiPieChart, FiRepeat, FiShoppingBag, FiShoppingCart, FiTag, FiTarget, FiTrendingUp, FiUsers } from "react-icons/fi";

/**
 * Each section's icon, in ONE place: the menu draws it beside the section's
 * name (`Sidebar`), and the square «+» in a page's header wears it with a small
 * «+» at its corner (`AddButton`, R18 — owner's «Α», 2026-12-08), as does the
 * page's own line in the floating «+»'s menu (`AddFab`). The two can never
 * show a page by different pictures.
 */
export const PAGE_ICONS = {
  "/": FiHome,
  "/analytics": FiPieChart,
  "/transactions": FiCreditCard,
  "/names": FiTag,
  "/names/payees": FiUsers,
  "/names/categories": FiFolder,
  "/incomes": FiTrendingUp,
  "/bills": FiRepeat,
  "/business": FiShoppingBag,
  "/planner": FiCalendar,
  "/budgets": FiShoppingCart,
  "/calendar": FiGrid,
  "/goals": FiTarget,
  "/accounts": FiBriefcase,
  "/investments": FiDollarSign,
  "/debts": FiUsers,
} as const satisfies Record<string, IconType>;

/**
 * The icon of the section an address is in — the longest entry it starts
 * with: «/debts/person/…» is Debts', «/names/payees» the payees' own, any
 * «/business/…» the business's. Undefined where none fits.
 */
export function pageIconFor(pathname: string): IconType | undefined {
  let best: string | undefined;
  for (const path of Object.keys(PAGE_ICONS)) {
    if (path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`)) {
      if (!best || path.length > best.length) best = path;
    }
  }
  return best ? PAGE_ICONS[best as keyof typeof PAGE_ICONS] : undefined;
}
