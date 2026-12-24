import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { usePageTab } from "./usePageTab";

const TABS = ["overview", "month", "year"] as const;
const KEY = "test:tab";

function Page() {
  const [tab, choose] = usePageTab(TABS, "overview", KEY);
  return (
    <>
      <p>open: {tab}</p>
      {TABS.map((id) => (
        <button key={id} type="button" onClick={() => choose(id)}>
          {id}
        </button>
      ))}
    </>
  );
}

/** The page at an address, with another page before it to go back to. */
function openAt(address: string) {
  const router = createMemoryRouter(
    [
      { path: "/home", element: <p>home</p> },
      { path: "/page", element: <Page /> },
    ],
    { initialEntries: ["/home", address], initialIndex: 1 },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const open = (tab: string) => expect(screen.getByText(`open: ${tab}`)).toBeInTheDocument();

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("usePageTab", () => {
  it("a first visit opens the first tab, and the address says so", async () => {
    const router = openAt("/page");
    open("overview");
    await vi.waitFor(() => expect(router.state.location.search).toBe("?tab=overview"));
  });

  it("a visit from the menu opens where it was left", async () => {
    localStorage.setItem(KEY, '"year"');
    const router = openAt("/page");
    open("year");
    await vi.waitFor(() => expect(router.state.location.search).toBe("?tab=year"));
  });

  it("the address wins over what the device remembers, and is remembered from then on", async () => {
    localStorage.setItem(KEY, '"year"');
    openAt("/page?tab=month");
    open("month");
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toBe('"month"'));
  });

  it("choosing a tab moves the address and the memory, and keeps the rest of the address", async () => {
    const router = openAt("/page?tab=month&from=2026-01");
    await userEvent.click(screen.getByRole("button", { name: "year" }));
    open("year");
    expect(router.state.location.search).toBe("?tab=year&from=2026-01");
    expect(localStorage.getItem(KEY)).toBe('"year"');
  });

  it("«back» leaves the page instead of stepping through the tabs looked at", async () => {
    const router = openAt("/page");
    await userEvent.click(screen.getByRole("button", { name: "month" }));
    await userEvent.click(screen.getByRole("button", { name: "year" }));
    await act(async () => void router.navigate(-1));
    expect(await screen.findByText("home")).toBeInTheDocument();
  });

  it("an unknown tab in the address falls back to the remembered one, and the address is put right", async () => {
    localStorage.setItem(KEY, '"month"');
    const router = openAt("/page?tab=gone");
    open("month");
    await vi.waitFor(() => expect(router.state.location.search).toBe("?tab=month"));
  });

  it.each(["{broken", '"gone"', "7"])("%s remembered: the first tab", (raw) => {
    localStorage.setItem(KEY, raw);
    openAt("/page");
    open("overview");
  });

  it("works where nothing can be stored", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    openAt("/page");
    await userEvent.click(screen.getByRole("button", { name: "year" }));
    open("year");
  });
});
