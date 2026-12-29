import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Suspense, type ReactElement } from "react";
import i18n from "../i18n";
import el from "../i18n/locales/el.json";
import en from "../i18n/locales/en.json";
import routerSource from "./router.tsx?raw";
import registrySource from "./routeSkeletons.tsx?raw";
import { ROUTE_SKELETONS, routeSkeleton } from "./routeSkeletons";
import { AnalyticsSkeleton } from "../features/analytics/components/AnalyticsSkeleton";
import { BillsSkeleton } from "../features/bills/BillsSkeleton";
import { GoalsSkeleton } from "../features/budget/components/GoalsSkeleton";
import { GOAL_TABS } from "../features/budget/components/useGoalTab";
import { BusinessSkeleton } from "../features/business/BusinessSkeleton";
import { DebtsSkeleton, DebtSkeleton } from "../features/debts/DebtsSkeleton";
import { IncomesSkeleton } from "../features/incomes/components/IncomesSkeleton";
import { OverviewSkeleton } from "../features/overview/components/OverviewSkeleton";
import { PlannerSkeleton } from "../features/plannerPage/PlannerSkeleton";
import { SettingsSkeleton } from "../features/settings/components/SettingsSkeleton";
import { SETTINGS_TABS } from "../features/settings/settingsTabs";
import { LedgerSkeleton } from "../features/transactions/components/LedgerSkeleton";
import { TransactionsSkeleton } from "../features/transactions/components/TransactionSkeletons";
import { PAGE_TABS } from "../shared/utils/pageTabLists";

// A page's skeleton has the page's own frame, and so has each of its tabs: none falls back to a neighbour's or to a plain card.

/** Drawn, once its code has come. */
const draw = async (body: ReactElement) => {
  const { container } = render(
    <MemoryRouter>
      <Suspense fallback={null}>{body}</Suspense>
    </MemoryRouter>,
  );
  await waitFor(() => expect(container).not.toBeEmptyDOMElement(), { timeout: 10_000 });
  return container;
};
/** What it looks like, without the ids React hands out. */
const look = async (body: ReactElement) => (await draw(body)).innerHTML.replace(/(id|for|aria-[a-z]+)="[^"]*"/g, "");
const bodyOf = (path: string, asked: string | null = null) => routeSkeleton(path).body({ asked, pathname: path });
const word = (words: object, key: string) => key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], words);

/** The pages of the router that sit behind the sign-in, an address each. */
const PAGES = [...routerSource.matchAll(/path: "([^"]+)"(?!, element: <(?:Navigate|NamesRedirect))/g)].map(([, path]) => path).filter((path) => !/^[/:*]/.test(path));

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => localStorage.clear());

describe("each page has a skeleton of its own", () => {
  it("finds the router's pages", () => expect(PAGES.length).toBeGreaterThan(25));

  it.each(PAGES)("%s", (path) => {
    // A new route needs a line in `ROUTE_SKELETONS`; without one it would take its parent's.
    expect(routeSkeleton(`/${path.replace(/:\w+/, "x")}`)?.path).toBe(`/${path.replace(/\/:.*/, "")}`);
  });

  it("an address nobody knows has none", () => expect(routeSkeleton("/nowhere")).toBeUndefined());
});

describe.each(ROUTE_SKELETONS.map((page) => [page.path, page] as const))("%s", (path, page) => {
  it("says it is on its way, and claims no amount", async () => {
    const box = await draw(page.body({ asked: null, pathname: path }));
    expect(box.querySelector("[aria-busy=true]")).not.toBeNull();
    expect(box.querySelector(".react-loading-skeleton")).not.toBeNull();
    expect(box).not.toHaveTextContent(/\d[.,]\d|€/);
  });

  it.each([["el", el], ["en", en]] as const)("has its header words in %s", (_, words) => {
    for (const key of [page.title, page.subtitle].filter((k) => k !== undefined)) expect(word(words, key), key).toEqual(expect.any(String));
  });
});

/** Each tab of a page, as it is drawn while it loads. */
const TABS: Record<string, ReactElement[]> = {
  overview: PAGE_TABS.overview.ids.map((tab) => <OverviewSkeleton tab={tab} />),
  analytics: PAGE_TABS.analytics.ids.map((tab) => <AnalyticsSkeleton tab={tab} />),
  debts: PAGE_TABS.debts.ids.map((tab) => <DebtsSkeleton tab={tab} />),
  business: PAGE_TABS.business.ids.map((tab) => <BusinessSkeleton tab={tab} />),
  goals: GOAL_TABS.map((tab) => <GoalsSkeleton screen="goals" tab={tab} />),
  investments: GOAL_TABS.map((tab) => <GoalsSkeleton screen="investments" tab={tab} />),
  settings: SETTINGS_TABS.map(({ id }) => <SettingsSkeleton tab={id} />),
  "a person and a loan": [<DebtSkeleton />, <DebtSkeleton loan />],
  incomes: (["overview", "record", "manage", "all"] as const).map((page) => <IncomesSkeleton page={page} />),
  "the views of incomes": (["list", "calendar", "timeline", "year"] as const).map((view) => <IncomesSkeleton page="all" view={view} />),
  bills: (["overview", "pay", "manage", "all"] as const).map((page) => <BillsSkeleton page={page} view="list" density="normal" />),
  planner: (["amounts", "months"] as const).map((page) => <PlannerSkeleton page={page} />),
  transactions: [<TransactionsSkeleton />, <LedgerSkeleton />],
};

describe("each tab has a skeleton of its own", () => {
  it.each(Object.keys(TABS))("%s", async (page) => {
    const looks = [];
    for (const tab of TABS[page]) looks.push(await look(tab));
    expect(new Set(looks).size).toBe(looks.length);
  });
});

it("the first download carries no page's skeleton: each comes with the page being opened", () => {
  expect([...registrySource.matchAll(/^import (?!type).*Skeleton"/gm)].map(([line]) => line)).toEqual([]);
});

describe("the tab that will open is the one that waits", () => {
  it("the address's, else the last one on this device, else the first", async () => {
    const [first, today, position] = [await look(<OverviewSkeleton tab="all" />), await look(<OverviewSkeleton tab="today" />), await look(<OverviewSkeleton tab="position" />)];
    expect(await look(bodyOf("/"))).toBe(first);
    localStorage.setItem(PAGE_TABS.overview.key, '"position"');
    expect(await look(bodyOf("/"))).toBe(position);
    expect(await look(bodyOf("/", "today"))).toBe(today);
  });

  it.each([["/", PAGE_TABS.overview.ids], ["/analytics", PAGE_TABS.analytics.ids], ["/debts", PAGE_TABS.debts.ids], ["/business", PAGE_TABS.business.ids], ["/goals", GOAL_TABS], ["/investments", GOAL_TABS]] as const)("%s: every tab asked for draws its own", async (path, ids) => {
    const looks = [];
    for (const id of ids) looks.push(await look(bodyOf(path, id)));
    expect(new Set(looks).size).toBe(ids.length);
  });

  it("a goal screen's, and a settings page's", async () => {
    localStorage.setItem("goals:tab", '"list"');
    expect(await look(bodyOf("/goals"))).toBe(await look(<GoalsSkeleton toolbar screen="goals" tab="list" />));
    expect(await look(bodyOf("/settings/data"))).toBe(await look(<SettingsSkeleton tab="data" />));
  });
});

it("Overview, «Net position»: the figure, what it is made of and the running goals, each under its own name", async () => {
  const box = await draw(<OverviewSkeleton tab="position" />);
  for (const key of ["overview.netPosition", "overview.madeOf", "overview.activeGoals"]) expect(box).toHaveTextContent(String(word(en, key)));
});
