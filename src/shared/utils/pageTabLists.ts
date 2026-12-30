/**
 * The state tabs of the pages that have them, the one a page opens on first. Here and not in the page: the route loader
 * draws the tab that will open before the page's code has come.
 */
export const PAGE_TABS = {
  overview: ["all", "today", "month", "flow", "position"],
  analytics: ["summary", "expenses", "income", "flow"],
  debts: ["overview", "plan", "archive"],
  business: ["overview", "days", "calendar"],
  /** Goals and Investments: one screen, the same tabs. */
  goals: ["overview", "cards", "list"],
} as const;

/** Where the device keeps how each page's list was last read (list, calendar, timeline…). */
export const PAGE_VIEWS = { bills: "bills-view-2", incomes: "incomes-view", calendar: "calendar-view" } as const;

export type PageTabOf<P extends keyof typeof PAGE_TABS> = (typeof PAGE_TABS)[P][number];
