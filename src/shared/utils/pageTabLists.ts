/**
 * The state tabs of the pages that have them: which, the one a first visit opens on, and where the device keeps the last.
 * Here and not in the page: the route loader draws the tab that will open before the page's code has come.
 */
export const PAGE_TABS = {
  overview: { ids: ["all", "today", "month", "flow", "position"], first: "all", key: "overview-tab" },
  analytics: { ids: ["summary", "expenses", "income", "flow"], first: "summary", key: "analytics-tab" },
  debts: { ids: ["overview", "plan", "archive"], first: "overview", key: "debts:tab" },
  business: { ids: ["overview", "days", "calendar"], first: "overview", key: "business:tab" },
} as const;

/** Where the device keeps how each page's list was last read (list, calendar, timeline…). */
export const PAGE_VIEWS = { bills: "bills-view-2", incomes: "incomes-view", calendar: "calendar-view" } as const;

export type PageTabOf<P extends keyof typeof PAGE_TABS> = (typeof PAGE_TABS)[P]["ids"][number];
