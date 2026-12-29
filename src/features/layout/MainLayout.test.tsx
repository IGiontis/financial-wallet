import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import { ThemeProvider } from "../../context/ThemeContext";
import { MainLayout } from "./MainLayout";
import { SkeletonControl } from "../../shared/components/Skeletons";
import { pageGroupFor } from "../../shared/utils/pageIcons";

// A colourway is CSS only (the stylesheets are not loaded here), so these check what it must not change: the same links in
// the same groups and order, the same badge, the same drawer behaviour.

const state = vi.hoisted(() => ({ billsDue: 0, incomesWaiting: 0, narrow: false, business: false }));

vi.mock("../bills/useBills", () => ({ useBillsNeedingAttention: () => state.billsDue }));
vi.mock("../bills/BillAlertPopup", () => ({ BillAlertPopup: () => null }));
vi.mock("./AddFab", () => ({ AddFab: () => null }));
vi.mock("../tour/TourGate", () => ({ TourGate: () => null }));
vi.mock("../incomes/useIncomes", () => ({ useIncomesNeedingAttention: () => state.incomesWaiting }));
// «Δουλειά» is in the menu only for an account that switched it on in Settings.
vi.mock("../../shared/hooks/useHasAccess", () => ({ useHasAccess: () => state.business }));
vi.mock("../../shared/hooks/useAuth", () => ({
  useAuth: () => ({ currentUser: { uid: "u1", email: "ilias@example.com", displayName: null, providerData: [{ providerId: "password" }] }, loading: false }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ exchangeRateKeys: { user: (uid: string) => ["userCurrency", uid], rates: () => ["exchangeRates"] } }));
vi.mock("../../firebase/firestore", () => ({
  getUser: vi.fn(async () => ({ username: "ilias", firstName: "Ilias", lastName: "Giontis", locale: "en" })),
}));
vi.mock("../../firebase/auth", () => ({ logout: vi.fn(async () => undefined), signOutToDemo: vi.fn(async () => undefined) }));

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<MainLayout />}>
              <Route path="*" element={<Where />} />
              <Route index element={<Where />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );

const sidebar = () => screen.getByRole("navigation", { name: "Main navigation" });
const HOME = "MyFiWallet — to the Overview";
/** The menu's links, without the logo — which goes home and is no item of the menu. */
const navLinks = () =>
  within(sidebar())
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-label") !== HOME);
const menuButton = () => screen.getByRole("button", { name: /^Menu/ });

// Every destination the sidebar shows as a link, in its order. A section's pages are the page header's tabs
// (`SectionTabs`), not links here.
const ALL_PATHS = ["/", "/analytics", "/transactions", "/names/payees", "/names/categories", "/incomes", "/bills", "/planner", "/budgets", "/calendar", "/goals", "/accounts", "/investments", "/debts", "/settings"];

const original = window.matchMedia;

beforeAll(async () => {
  // Phone or desktop by `state.narrow`; never dark.
  window.matchMedia = ((query: string) => ({
    matches: query.includes("max-width: 991.98px") ? state.narrow : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

afterAll(() => {
  window.matchMedia = original;
});

beforeEach(() => {
  state.billsDue = 0;
  state.incomesWaiting = 0;
  state.narrow = false;
  state.business = false;
  localStorage.removeItem("sidebar-collapsed");
  localStorage.removeItem("nav-style");
  document.documentElement.removeAttribute("data-nav-style");
});

describe.each(["blue", "gold"] as const)("colourway %s", (style) => {
  beforeEach(() => localStorage.setItem("nav-style", JSON.stringify(style)));

  it("is the colourway the app wears", () => {
    renderAt("/");
    expect(document.documentElement).toHaveAttribute("data-nav-style", style);
  });

  it("paints the sidebar, the top bar and the footer as one shell", () => {
    renderAt("/");
    expect(sidebar()).toHaveClass("app-shell");
    expect(document.querySelector(".main-content nav.navbar")).toHaveClass("app-shell");
    expect(document.querySelector("footer")).toHaveClass("app-shell");
  });

  it("holds the footer back while the page loads, so nothing on screen is pushed down when it comes", () => {
    const css = readFileSync("src/features/layout/css/MainLayout.css", "utf8");
    const [, hidden] = /([^{}/]+)\{\s*visibility: hidden;/.exec(css.slice(css.lastIndexOf("*/") + 2))!;
    renderAt("/");
    expect(document.querySelector(hidden)).toBeNull();
    const outlet = render(<SkeletonControl />, { container: document.querySelector<HTMLElement>(".page-outlet")!.appendChild(document.createElement("div")) });
    expect(document.querySelector(hidden)?.tagName).toBe("FOOTER");
    outlet.unmount();
    expect(document.querySelector(hidden)).toBeNull();
  });

  it("keeps the footer short: the app's icon and name, the copyright, the legal links — no list of pages", () => {
    renderAt("/");
    const footer = within(document.querySelector("footer")!);
    expect(footer.getByRole("link", { name: i18n.t("nav.goHome") })).toHaveAttribute("href", "/");
    expect(document.querySelector('footer img[src="/icon-192.png"]')).not.toBeNull();
    expect(footer.getByText(/Ilias Giontis/).closest("p")).toHaveTextContent(`· MyFiWallet. ${i18n.t("common.allRightsReserved")}`);
    expect(footer.getByRole("link", { name: i18n.t("legal.terms") })).toHaveAttribute("href", "/terms");
    expect(footer.getByRole("link", { name: i18n.t("legal.privacy") })).toHaveAttribute("href", "/privacy");
    expect(footer.getByText(new RegExp(i18n.t("legal.noTracking").replace(".", "\\.")))).toBeInTheDocument();
    // Home, the author, the two legal pages (+ the cookie settings where analytics is on) — nothing else.
    expect(footer.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/", "https://igiontisportfolio.netlify.app/#home", "/terms", "/privacy"]);
  });

  it("lists the same links, in the same four groups and the same order", () => {
    renderAt("/");
    const hrefs = navLinks()
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(ALL_PATHS);

    const group = (name: string) =>
      within(within(sidebar()).getByRole("list", { name }))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"));
    expect(group("Where you stand")).toEqual(["/", "/analytics"]);
    // One entry per section: its pages are the header's tabs. Payees and categories are an entry each.
    expect(group("Day to day")).toEqual(["/transactions", "/names/payees", "/names/categories", "/incomes", "/bills"]);
    // Nothing here opens into pages (only «Δουλειά» does, when switched on).
    const daily = within(within(sidebar()).getByRole("list", { name: "Day to day" }));
    expect(daily.queryAllByRole("button")).toEqual([]);
    expect(group("Plan")).toEqual(["/planner", "/budgets", "/calendar", "/goals"]);
    expect(group("What you own & owe")).toEqual(["/accounts", "/investments", "/debts"]);

    // The page's «+» takes its colour from the same groups (`PAGE_GROUPS`).
    const keys = { "Where you stand": "standing", "Day to day": "daily", Plan: "plan", "What you own & owe": "holdings" } as const;
    for (const [name, key] of Object.entries(keys)) {
      expect(group(name).map((href) => [href, pageGroupFor(href ?? "")])).toEqual(group(name).map((href) => [href, key]));
    }
  });

  it("takes the name and logo home, to the Overview, without marking itself as the page", () => {
    renderAt("/goals");
    const home = within(sidebar()).getByRole("link", { name: HOME });
    expect(home).toHaveAttribute("href", "/");
    expect(home).toHaveTextContent("MyFiWallet");
    expect(home).not.toHaveAttribute("aria-current");
  });

  it("marks the page you are on, and only that one", () => {
    renderAt("/goals");
    const current = navLinks()
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.getAttribute("href"))).toEqual(["/goals"]);
  });

  it("puts the bills that need paying on Bills, read as part of its name, and a dot on ☰", () => {
    state.billsDue = 2;
    renderAt("/");
    const bills = within(sidebar()).getByRole("link", { name: "Bills — 2 bills need paying" });
    expect(within(bills).getAllByText("2")[0]).toBeInTheDocument();
    expect(bills).toHaveAttribute("href", "/bills");
    expect(screen.getByRole("button", { name: "Menu — 2 bills need paying" })).toBeInTheDocument();
  });

  it("puts the incomes that need a look on Income, in amber rather than the bills' red", () => {
    state.incomesWaiting = 1;
    renderAt("/");
    const incomes = within(sidebar()).getByRole("link", { name: "Income — 1 income needs a look" });
    expect(within(incomes).getAllByText("1")[0]).toHaveClass("nav-badge", "nav-badge-word", "nav-badge-warning");
    expect(incomes).toHaveAttribute("href", "/incomes");
  });

  it("draws nothing on Bills when nothing is due", () => {
    renderAt("/");
    expect(within(sidebar()).getByRole("link", { name: "Bills" })).toHaveTextContent(/^Bills$/);
  });

  it("keeps a section's one entry lit on every one of its pages", () => {
    for (const path of ["/bills", "/bills/pay", "/bills/manage", "/bills/all"]) {
      const { unmount } = renderAt(path);
      expect(within(sidebar()).getByRole("link", { name: "Bills" })).toHaveClass("nav-link-current");
      expect(within(sidebar()).getByRole("link", { name: "Income" })).not.toHaveClass("nav-link-current");
      unmount();
    }
    const { unmount } = renderAt("/calendar/transactions");
    expect(within(sidebar()).getByRole("link", { name: "Calendar" })).toHaveClass("nav-link-current");
    // «/transactions» is not where this page lives.
    expect(within(sidebar()).getByRole("link", { name: "Transactions" })).not.toHaveClass("nav-link-current");
    unmount();
  });
});

describe("«Δουλειά», switched on", () => {
  beforeEach(() => {
    state.business = true;
  });

  it("is a section in Day to day, after Bills, opening into its three pages, new closing first — never a plain link", () => {
    renderAt("/");
    const daily = within(within(sidebar()).getByRole("list", { name: "Day to day" }));
    expect(daily.getAllByRole("button").map((b) => b.textContent)).toEqual(["Business"]);
    fireEvent.click(daily.getByRole("button", { name: "Business" }));
    const business = within(daily.getByRole("button", { name: "Business" }).closest("li")!);
    expect(business.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["New closing", "/business/new"],
      ["Summary", "/business"],
      ["My businesses", "/business/manage"],
    ]);
  });

  it("opens by itself on either page, and lights only the page on screen", () => {
    for (const [path, lit] of [
      ["/business", "Summary"],
      ["/business/manage", "My businesses"],
      ["/business/new", "New closing"],
    ] as const) {
      const { unmount } = renderAt(path);
      const section = within(sidebar()).getByRole("button", { name: "Business" });
      expect(section).toHaveAttribute("aria-expanded", "true");
      const current = within(section.closest("li")!)
        .getAllByRole("link")
        .filter((a) => a.getAttribute("aria-current") === "page");
      expect(current.map((a) => a.textContent)).toEqual([lit]);
      unmount();
    }
  });

  it("is not in the menu at all while it is off", () => {
    state.business = false;
    renderAt("/");
    expect(within(sidebar()).queryByRole("button", { name: "Business" })).toBeNull();
  });
});

describe("the badge", () => {
  it("caps the count at 9+", () => {
    state.billsDue = 14;
    renderAt("/");
    expect(within(within(sidebar()).getByRole("link", { name: "Bills — 14 bills need paying" })).getAllByText("9+")[0]).toBeInTheDocument();
  });
});

describe("the colourway", () => {
  it("is blue for anyone who never chose", () => {
    renderAt("/");
    expect(document.documentElement).toHaveAttribute("data-nav-style", "blue");
  });

  it.each(["a", "b", "c", "z"])("reads a stored %j — an old menu style or nothing it knows — as blue", (stored) => {
    localStorage.setItem("nav-style", JSON.stringify(stored));
    renderAt("/");
    expect(document.documentElement).toHaveAttribute("data-nav-style", "blue");
  });
});

describe("the drawer on a phone", () => {
  beforeEach(() => {
    state.narrow = true;
  });

  it("opens from ☰ with the focus on its ✕, and keeps the page behind it out of reach", async () => {
    renderAt("/");
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    expect(sidebar()).not.toHaveClass("open");

    await userEvent.click(menuButton());
    expect(sidebar()).toHaveClass("open");
    expect(screen.getByRole("button", { name: "Close menu" })).toHaveFocus();
    expect(document.querySelector(".main-content")).toHaveAttribute("inert");
  });

  it("closes with Esc and gives the focus back to ☰", async () => {
    renderAt("/");
    await userEvent.click(menuButton());
    await userEvent.keyboard("{Escape}");
    expect(sidebar()).not.toHaveClass("open");
    expect(document.querySelector(".main-content")).not.toHaveAttribute("inert");
    expect(menuButton()).toHaveFocus();
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
  });

  it("closes with its ✕ and with a tap on the page beside it", async () => {
    const { container } = renderAt("/");
    await userEvent.click(menuButton());
    await userEvent.click(screen.getByRole("button", { name: "Close menu" }));
    expect(sidebar()).not.toHaveClass("open");
    expect(menuButton()).toHaveFocus();

    await userEvent.click(menuButton());
    await userEvent.click(container.querySelector(".sidebar-overlay")!);
    expect(sidebar()).not.toHaveClass("open");
  });

  it("closes when a link is followed, and goes there", async () => {
    renderAt("/");
    await userEvent.click(menuButton());
    await userEvent.click(within(sidebar()).getByRole("link", { name: "Planner" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/planner");
    expect(sidebar()).not.toHaveClass("open");
  });

  it("is never the collapsed rail, even if a wide window left it collapsed", async () => {
    localStorage.setItem("sidebar-collapsed", "true");
    renderAt("/");
    await userEvent.click(menuButton());
    // No rail tooltips in the drawer: it shows its words.
    await userEvent.hover(within(sidebar()).getByRole("link", { name: "Goals" }));
    expect(document.querySelector(".sidebar-tip")).toBeNull();
  });
});

describe("an item with pages under it", () => {
  // «Δουλειά» (switched on) is the one entry that opens into pages in the menu.
  beforeEach(() => {
    state.business = true;
  });
  const business = () => within(sidebar()).getByRole("button", { name: "Business" });

  it("opens in place on a tap, a page per kind, and folds away again", async () => {
    localStorage.setItem("sidebar-collapsed", "false");
    renderAt("/");
    await userEvent.click(business());
    expect(business()).toHaveAttribute("aria-expanded", "true");
    const pages = within(document.getElementById(business().getAttribute("aria-controls")!)!).getAllByRole("link");
    expect(pages.map((link) => link.getAttribute("href"))).toEqual(["/business/new", "/business", "/business/manage"]);
    await userEvent.click(business());
    expect(business()).toHaveAttribute("aria-expanded", "false");
    expect(within(sidebar()).queryByRole("link", { name: "New closing" })).toBeNull();
  });

  it("is already open on one of its pages, with that page marked", () => {
    localStorage.setItem("sidebar-collapsed", "false");
    renderAt("/business/new");
    expect(business()).toHaveAttribute("aria-expanded", "true");
    expect(within(sidebar()).getByRole("link", { name: "New closing" })).toHaveAttribute("aria-current", "page");
  });

  it("goes where its page points", async () => {
    localStorage.setItem("sidebar-collapsed", "false");
    renderAt("/");
    await userEvent.click(business());
    await userEvent.click(within(sidebar()).getByRole("link", { name: "New closing" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/business/new");
  });

  it("on the collapsed rail opens its pages beside the icon, and closes on a choice", async () => {
    localStorage.setItem("sidebar-collapsed", "true");
    renderAt("/");
    await userEvent.click(business());
    const flyout = document.querySelector(".sidebar-flyout") as HTMLElement;
    expect(flyout).toHaveTextContent("Business");
    await userEvent.click(within(flyout).getByRole("link", { name: "New closing" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/business/new");
    expect(document.querySelector(".sidebar-flyout")).toBeNull();
  });

  it("on the collapsed rail closes on Esc without going anywhere", async () => {
    localStorage.setItem("sidebar-collapsed", "true");
    renderAt("/");
    await userEvent.click(business());
    expect(document.querySelector(".sidebar-flyout")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector(".sidebar-flyout")).toBeNull();
    expect(screen.getByTestId("path")).toHaveTextContent("/");
  });
});

describe("the collapsed rail on a wide screen", () => {
  beforeEach(() => {
    localStorage.setItem("sidebar-collapsed", "true");
  });

  it("keeps every link named, and labels an icon beside it on hover, bills and all", async () => {
    state.billsDue = 2;
    renderAt("/");
    expect(navLinks()).toHaveLength(ALL_PATHS.length);
    // Bills is one icon here — still named with its count.
    expect(within(sidebar()).getByRole("link", { name: "Bills — 2 bills need paying" })).toBeInTheDocument();

    const planner = within(sidebar()).getByRole("link", { name: "Planner" });
    await userEvent.hover(planner);
    const tip = document.querySelector(".sidebar-tip");
    expect(tip).toHaveTextContent("Planner");
    // The link already says this; the tooltip is not read a second time.
    expect(tip).toHaveAttribute("aria-hidden", "true");

    await userEvent.unhover(planner);
    expect(document.querySelector(".sidebar-tip")).toBeNull();
  });

  it("shows the label for the keyboard too, and Esc puts it away", async () => {
    renderAt("/");
    const goals = within(sidebar()).getByRole("link", { name: "Goals" });
    // Tabbed to, as the keyboard gets there.
    for (let i = 0; i < 30 && document.activeElement !== goals; i++) await userEvent.tab();
    expect(goals).toHaveFocus();
    expect(document.querySelector(".sidebar-tip")).toHaveTextContent("Goals");
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector(".sidebar-tip")).toBeNull();
    expect(goals).toHaveFocus();
  });

  it("does not label the rows of an expanded bar, which show their words", async () => {
    localStorage.setItem("sidebar-collapsed", "false");
    renderAt("/");
    await userEvent.hover(within(sidebar()).getByRole("link", { name: "Goals" }));
    expect(document.querySelector(".sidebar-tip")).toBeNull();
  });

  it("expands again from its button, which says which way it goes", async () => {
    renderAt("/");
    await userEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(sidebar()).not.toHaveClass("collapsed");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
    expect(localStorage.getItem("sidebar-collapsed")).toBe("false");
  });
});
