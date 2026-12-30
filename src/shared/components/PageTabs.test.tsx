import { useState } from "react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { FiClock, FiGrid, FiList } from "react-icons/fi";
import { PageTabs, type PageTab, type PageTabLink } from "./PageTabs";
import { pageTabIds } from "../utils/pageTabIds";

// As a tablist (state tabs) and as the section's links (child routes, with a count): the same box class on a button and on
// a link.

type Tab = "a" | "b" | "c";
const TABS = [
  { id: "a", label: "Alpha", icon: FiGrid },
  { id: "b", label: "Beta", icon: FiList },
  { id: "c", label: "Gamma", icon: FiClock },
] as const satisfies readonly PageTab<Tab>[];

function StateHarness({ start = "a" as Tab }) {
  const [tab, setTab] = useState<Tab>(start);
  const ids = pageTabIds("t", tab);
  return (
    <MemoryRouter>
      <PageTabs base="t" label="Things" tabs={TABS} value={tab} onChange={setTab} data-tour="things" />
      <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab}>
        panel {tab}
      </div>
    </MemoryRouter>
  );
}

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;

const LINKS: PageTabLink[] = [
  { to: "/bills", label: "Summary", icon: FiGrid },
  { to: "/bills/pay", label: "Pay", icon: FiList, badge: 12, badgeLabel: "12 due" },
  { to: "/bills/manage", label: "Manage (3)", icon: FiClock },
  { to: "/bills/all", label: "All", icon: FiList, badge: 2, badgeTone: "warning" },
];

const renderLinks = (at: string) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <PageTabs label="Bills" links={LINKS} />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

describe("PageTabs — state tabs", () => {
  it("is a tablist whose chosen tab labels the panel, and only the chosen one is in the Tab order", () => {
    render(<StateHarness start="b" />);
    const list = screen.getByRole("tablist", { name: "Things" });
    expect(list).toHaveAttribute("data-tour", "things");
    const beta = screen.getByRole("tab", { name: "Beta" });
    expect(beta).toHaveAttribute("aria-selected", "true");
    expect(beta).toHaveAttribute("tabindex", "0");
    expect(beta).toHaveAttribute("data-view", "b");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("tabindex", "-1");
    // Tab and panel point at each other.
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Beta");
    expect(beta).toHaveAttribute("aria-controls", screen.getByRole("tabpanel").id);
  });

  it("moves and chooses with the arrow keys, wrapping round, and Home / End", async () => {
    render(<StateHarness />);
    screen.getByRole("tab", { name: "Alpha" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("panel b")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveFocus();
  });

  it("chooses on a click", async () => {
    render(<StateHarness />);
    await userEvent.click(screen.getByRole("tab", { name: "Gamma" }));
    expect(screen.getByText("panel c")).toBeInTheDocument();
  });
});

describe("PageTabs — link tabs", () => {
  it("marks the page it is on, and only that one («end»: the section's root is not every page)", () => {
    renderLinks("/bills/pay");
    const nav = screen.getByRole("navigation", { name: "Bills" });
    const current = nav.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/bills/pay");
  });

  it("goes to the page on a click", async () => {
    renderLinks("/bills");
    await userEvent.click(screen.getByRole("link", { name: "Manage (3)" }));
    expect(screen.getByTestId("where").textContent).toBe("/bills/manage");
  });

  it("puts a count on a tab, read out with its meaning, 9+ past nine, in the tone asked", () => {
    renderLinks("/bills");
    const pay = screen.getByRole("link", { name: "Pay — 12 due" });
    expect(pay).toHaveTextContent("9+");
    expect(pay.querySelector(".badge")).toHaveClass("text-bg-danger");
    // No meaning given: the number is what is read out.
    const all = screen.getByRole("link", { name: "All — 2" });
    expect(all.querySelector(".badge")).toHaveClass("text-bg-warning");
    // No count, no badge and no extra name.
    expect(screen.getByRole("link", { name: "Summary" }).querySelector(".badge")).toBeNull();
  });

  it("draws a link the way it draws a tab: the same box", () => {
    renderLinks("/bills");
    const link = screen.getByRole("link", { name: "Summary" });
    const { container } = render(<StateHarness />);
    const tab = container.querySelector('[role="tab"]')!;
    const box = (el: Element) => [...el.classList].filter((c) => !/active/i.test(c)).sort();
    expect(box(link)).toEqual(box(tab));
  });
});

// One pill under the chosen tab, sliding from tab to tab; the words always, the icons only where the whole row fits with
// them. jsdom lays nothing out, so the tabs are given a place: equal parts of what the row needs, side by side.
describe("PageTabs — the pill", () => {
  /** How wide the row is, and how much it needs — with the icons, and with the words alone. */
  function layOut({ room, withIcons, wordsOnly }: { room: number; withIcons: number; wordsOnly: number }) {
    const tabsOf = (el: HTMLElement) => [...(el.parentElement?.querySelectorAll('[role="tab"], a') ?? [])];
    const widthOf = (el: HTMLElement) => (el.parentElement?.dataset.words === "only" ? wordsOnly : withIcons) / Math.max(1, tabsOf(el).length);
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
      return Math.max(0, tabsOf(this).indexOf(this)) * widthOf(this);
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return widthOf(this);
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(room);
  }
  const pillOf = (row: HTMLElement) => row.querySelector<HTMLElement>('span[class*="pill"]')!;
  afterEach(() => vi.restoreAllMocks());

  it("sits under the chosen tab and goes to the next one chosen", async () => {
    layOut({ room: 400, withIcons: 300, wordsOnly: 250 });
    render(<StateHarness start="a" />);
    const pill = pillOf(screen.getByRole("tablist"));
    expect(pill.hidden).toBe(false);
    expect(pill.style.transform).toBe("translateX(0px)");
    await userEvent.click(screen.getByRole("tab", { name: "Gamma" }));
    expect(pill.style.transform).toBe("translateX(200px)");
    expect(pill.style.width).toBe("100px");
    // The stylesheet's slide is left to run: nothing switches it off.
    expect(pill.style.transition).toBe("");
  });

  it("fits a window whose size changed, though the browser's first report of it is that one", () => {
    let report = () => {};
    vi.stubGlobal("ResizeObserver", class { constructor(said: () => void) { report = said; } observe() {} disconnect() {} });
    layOut({ room: 400, withIcons: 300, wordsOnly: 250 });
    render(<StateHarness start="b" />);
    const pill = pillOf(screen.getByRole("tablist"));
    pill.style.width = "7px";
    // The report every observer starts with: nothing changed, the pill is left to its slide.
    report();
    expect(pill.style.width).toBe("7px");
    cleanup();

    render(<StateHarness start="b" />);
    const late = pillOf(screen.getByRole("tablist"));
    vi.restoreAllMocks();
    layOut({ room: 900, withIcons: 600, wordsOnly: 250 });
    report();
    expect([late.style.width, late.style.transform]).toEqual(["200px", "translateX(200px)"]);
    vi.unstubAllGlobals();
  });

  it("on a section's next page starts from the tab just left, so it slides there too", () => {
    layOut({ room: 500, withIcons: 400, wordsOnly: 300 });
    const went: string[] = [];
    const { unmount } = renderLinks("/bills");
    unmount();
    const observer = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      // Read once to settle the pill where it was, before it is sent on.
      if (this.className.includes("pill")) went.push(this.style.transform);
      return 100;
    });
    renderLinks("/bills/manage");
    observer.mockRestore();
    expect(went).toEqual(["translateX(0px)"]);
    expect(pillOf(screen.getByRole("navigation", { name: "Bills" })).style.transform).toBe("translateX(200px)");
  });

  it("keeps the icons where the row fits with them, and the words alone where it does not", () => {
    layOut({ room: 400, withIcons: 300, wordsOnly: 250 });
    const { unmount } = render(<StateHarness />);
    expect(screen.getByRole("tablist")).not.toHaveAttribute("data-words");
    unmount();
    vi.restoreAllMocks();
    layOut({ room: 280, withIcons: 300, wordsOnly: 250 });
    render(<StateHarness />);
    expect(screen.getByRole("tablist")).toHaveAttribute("data-words", "only");
    for (const name of ["Alpha", "Beta", "Gamma"]) expect(screen.getByRole("tab", { name })).toBeInTheDocument();
  });

  it("wears the page's menu-group colour, and the app's own where there is no group", () => {
    renderLinks("/bills");
    expect(screen.getByRole("navigation", { name: "Bills" }).style.getPropertyValue("--pill")).toBe("var(--shell-daily-day)");
    render(
      <MemoryRouter initialEntries={["/settings/profile"]}>
        <PageTabs base="s" label="Settings" tabs={TABS} value="a" onChange={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("tablist", { name: "Settings" }).style.getPropertyValue("--pill")).toBe("var(--shell-mid)");
  });

  it("is not drawn at all on an address none of the links names", () => {
    renderLinks("/elsewhere");
    expect(pillOf(screen.getByRole("navigation", { name: "Bills" })).hidden).toBe(true);
  });
});

describe("PageTabs — what the tab shows", () => {
  const moved: string[] = [];
  beforeEach(() => {
    moved.length = 0;
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
      moved.push(`${this.textContent}: ${frames[0].transform}`);
      return { cancel() {} } as unknown as Animation;
    } as unknown as typeof HTMLElement.prototype.animate;
  });
  afterEach(() => void Reflect.deleteProperty(HTMLElement.prototype, "animate"));

  it("a panel comes in from the side of its tab, and stays still when the same tab is drawn again", () => {
    const page = (tab: string) => (
      <MemoryRouter>
        <PageTabs base="p" label="Panels" tabs={TABS} value={tab as (typeof TABS)[number]["id"]} onChange={() => undefined} />
        <div id={`p-panel-${tab}`}>panel {tab}</div>
        <aside>beside it</aside>
      </MemoryRouter>
    );
    const { rerender } = render(page("a"));
    expect(moved).toEqual([]);
    rerender(page("c"));
    rerender(page("c"));
    rerender(page("b"));
    expect(moved).toEqual(["panel c: translateX(36px)", "panel b: translateX(-36px)"]);
  });

  it("a section's next page comes in from its side too, all that follows its header", () => {
    const page = (path: string) => (
      <MemoryRouter initialEntries={[path]} key={path}>
        <section>
          <PageTabs label="Pages" links={LINKS} />
        </section>
        <p>page {path}</p>
      </MemoryRouter>
    );
    const { rerender } = render(page("/bills/manage"));
    expect(moved).toEqual([]);
    rerender(page("/bills"));
    expect(moved).toEqual(["page /bills: translateX(-36px)"]);
  });
});
