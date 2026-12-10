import type { IconType } from "react-icons";
import { FiBriefcase, FiCalendar, FiCreditCard, FiDollarSign, FiFolder, FiGrid, FiHome, FiPieChart, FiRepeat, FiShoppingBag, FiShoppingCart, FiTarget, FiTrendingUp, FiUsers } from "react-icons/fi";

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

/** The four groups of the menu (`Sidebar`), each with its colour (`--nav-group-*` in the menu, `--add-group-*` on a page). */
export type NavGroup = "standing" | "daily" | "plan" | "holdings";

/**
 * Which menu group each section sits in — the menu's order and grouping, in
 * the one place the page's «+» (header and floating) reads its colour from
 * (owner's «Β», 2026-12-10). The menu (`Sidebar`) draws the same groups;
 * MainLayout.test.tsx holds the two together.
 */
export const PAGE_GROUPS = {
  "/": "standing",
  "/analytics": "standing",
  "/transactions": "daily",
  "/names/payees": "daily",
  "/names/categories": "daily",
  "/incomes": "daily",
  "/bills": "daily",
  "/business": "daily",
  "/planner": "plan",
  "/budgets": "plan",
  "/calendar": "plan",
  "/goals": "plan",
  "/accounts": "holdings",
  "/investments": "holdings",
  "/debts": "holdings",
} as const satisfies Record<keyof typeof PAGE_ICONS, NavGroup>;

type Section = keyof typeof PAGE_ICONS;

/**
 * The section an address is in — the longest entry it starts with:
 * «/debts/person/…» is Debts', «/names/payees» the payees' own, any
 * «/business/…» the business's. Undefined where none fits.
 */
function sectionFor(pathname: string): Section | undefined {
  let best: Section | undefined;
  for (const path of Object.keys(PAGE_ICONS) as Section[]) {
    if (path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`)) {
      if (!best || path.length > best.length) best = path;
    }
  }
  return best;
}

/** The icon of the section an address is in; undefined where none fits. */
export function pageIconFor(pathname: string): IconType | undefined {
  const section = sectionFor(pathname);
  return section ? PAGE_ICONS[section] : undefined;
}

/** The menu group of the section an address is in; undefined where none fits (Settings, the statement). */
export function pageGroupFor(pathname: string): NavGroup | undefined {
  const section = sectionFor(pathname);
  return section ? PAGE_GROUPS[section] : undefined;
}
