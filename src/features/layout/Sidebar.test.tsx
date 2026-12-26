import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { prefetchPath } from "../../lib/prefetchPages";
import { Sidebar } from "./Sidebar";

// The bar by itself: the drawer on a phone, the collapsed rail and its labels on a wide screen.
// The menu's links and groups in the whole shell are in MainLayout.test.tsx.

const state = vi.hoisted(() => ({ bills: 0, incomes: 0, business: false }));
vi.mock("../bills/useBills", () => ({ useBillsNeedingAttention: () => state.bills }));
vi.mock("../incomes/useIncomes", () => ({ useIncomesNeedingAttention: () => state.incomes }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useHasAccess: () => state.business }));
vi.mock("../../lib/prefetchPages", () => ({ prefetchPath: vi.fn() }));

const onClose = vi.fn();
const onToggleCollapse = vi.fn();
const renderBar = (props: Partial<Parameters<typeof Sidebar>[0]> = {}, path = "/") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar isOpen={false} onClose={onClose} isCollapsed={false} onToggleCollapse={onToggleCollapse} isDesktop {...props} />
    </MemoryRouter>,
  );
const link = (name: string) => screen.getByRole("link", { name });
const tip = () => document.querySelector(".sidebar-tip");
const flyout = () => document.querySelector<HTMLElement>(".sidebar-flyout");

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  Object.assign(state, { bills: 0, incomes: 0, business: false });
  onClose.mockClear();
  onToggleCollapse.mockClear();
  vi.mocked(prefetchPath).mockClear();
});

describe("the drawer", () => {
  const drawer = { isOpen: true, isDesktop: false };

  it("takes the focus as it opens, on its own ✕", () => {
    renderBar(drawer);
    expect(screen.getByRole("button", { name: "Close menu" })).toHaveFocus();
  });

  it("closed, it leaves the focus where it was", () => {
    renderBar({ isDesktop: false });
    expect(document.body).toHaveFocus();
  });

  it("dismissed — by the ✕ or beside it — gives the focus back; left through a page, it does not", async () => {
    renderBar(drawer);
    await userEvent.click(screen.getByRole("button", { name: "Close menu" }));
    fireEvent.click(document.querySelector(".sidebar-overlay")!);
    await userEvent.click(link("Goals"));
    await userEvent.click(link("MyFiWallet — to the Overview"));
    expect(onClose.mock.calls).toEqual([[true], [true], [false], [false]]);
  });

  it("always has the words, so no label opens beside an icon — even if the bar was left collapsed", async () => {
    renderBar({ ...drawer, isCollapsed: true });
    await userEvent.hover(link("Goals"));
    expect(tip()).toBeNull();
  });
});

describe("the collapsed rail", () => {
  it("names the icon under the pointer, with what waits there, and lets go after", async () => {
    state.bills = 2;
    renderBar({ isCollapsed: true });
    await userEvent.hover(link("Bills — 2 bills need paying"));
    expect(tip()).toHaveTextContent("Bills2 bills need paying");
    await userEvent.unhover(link("Bills — 2 bills need paying"));
    expect(tip()).toBeNull();
  });

  it("names it for the keyboard too, and Esc puts the label away", async () => {
    renderBar({ isCollapsed: true });
    // The logo first, then the menu.
    await userEvent.tab();
    while (document.activeElement !== link("Analytics")) await userEvent.tab();
    expect(tip()).toHaveTextContent("Analytics");
    await userEvent.keyboard("{Escape}");
    expect(tip()).toBeNull();
  });

  it("a click goes where it points, with no label left behind", async () => {
    renderBar({ isCollapsed: true });
    await userEvent.click(link("Goals"));
    expect(tip()).toBeNull();
    expect(link("Goals")).toHaveAttribute("aria-current", "page");
  });

  it("with the words on, the links need no label", async () => {
    renderBar();
    await userEvent.hover(link("Goals"));
    expect(tip()).toBeNull();
  });

  it("the button at the foot says which way it goes", async () => {
    const { unmount } = renderBar();
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(onToggleCollapse).toHaveBeenCalledTimes(1);
    unmount();
    renderBar({ isCollapsed: true });
    await userEvent.hover(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(tip()).toHaveTextContent("Expand sidebar");
  });
});

describe("a section with pages under it", () => {
  const section = () => screen.getByRole("button", { name: "Business" });
  beforeEach(() => {
    state.business = true;
  });

  it("with the words on, opens and folds in place", async () => {
    renderBar();
    expect(section()).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(section());
    expect(link("My businesses")).toHaveAttribute("href", "/business/manage");
    await userEvent.click(section());
    expect(screen.queryByRole("link", { name: "My businesses" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("on one of its own pages it is open already, and a tap folds it", async () => {
    renderBar({}, "/business/manage");
    expect(link("My businesses")).toHaveAttribute("aria-current", "page");
    await userEvent.click(section());
    expect(section()).toHaveAttribute("aria-expanded", "false");
    expect(section()).toHaveClass("nav-link-current");
  });

  it("on the rail, opens beside the icon and closes on a choice", async () => {
    renderBar({ isCollapsed: true });
    expect(flyout()).toBeNull();
    await userEvent.click(section());
    const pages = within(flyout()!).getAllByRole("link");
    expect(pages.map((p) => p.textContent)).toEqual(["New closing", "Summary", "My businesses"]);
    await userEvent.click(pages[2]);
    expect(flyout()).toBeNull();
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("on the rail, Esc or a click elsewhere closes it without going anywhere", async () => {
    renderBar({ isCollapsed: true });
    await userEvent.click(section());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(flyout()).toBeNull());
    await userEvent.click(section());
    await userEvent.click(document.body);
    await waitFor(() => expect(flyout()).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the counts", () => {
  it("nine is written, ten and more are «9+» — the name still says how many", () => {
    state.bills = 9;
    state.incomes = 10;
    renderBar();
    expect(link("Bills — 9 bills need paying").querySelector(".nav-badge-word")).toHaveTextContent(/^9$/);
    expect(link("Income — 10 incomes need a look").querySelector(".nav-badge-word")).toHaveTextContent("9+");
  });
});

it("starts fetching a page's code as the pointer reaches its link", async () => {
  renderBar();
  await userEvent.hover(link("Planner"));
  expect(prefetchPath).toHaveBeenCalledWith("/planner");
  expect(prefetchPath).not.toHaveBeenCalledWith("/goals");
});
