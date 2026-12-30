import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { usePageTab } from "./usePageTab";

const TABS = ["overview", "month", "year"] as const;

function Page() {
  const [tab, choose] = usePageTab(TABS);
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

describe("usePageTab", () => {
  it("with no tab in the address opens the first, and the address says so", async () => {
    const router = openAt("/page");
    open("overview");
    await vi.waitFor(() => expect(router.state.location.search).toBe("?tab=overview"));
  });

  it("left on another tab and entered again from the menu: the first tab, and nothing is kept on the device", async () => {
    const kept = JSON.stringify(localStorage);
    const router = openAt("/page");
    await userEvent.click(screen.getByRole("button", { name: "year" }));
    open("year");
    await act(async () => void router.navigate("/home"));
    await act(async () => void router.navigate("/page"));
    open("overview");
    expect(JSON.stringify(localStorage)).toBe(kept);
  });

  it("pressed in the menu while on it: the first tab", async () => {
    const router = openAt("/page?tab=year");
    await act(async () => void router.navigate("/page"));
    open("overview");
    expect(router.state.location.search).toBe("?tab=overview");
  });

  it("«back» to the page: the tab it was left on", async () => {
    const router = openAt("/page");
    await userEvent.click(screen.getByRole("button", { name: "year" }));
    await act(async () => void router.navigate("/home"));
    await act(async () => void router.navigate(-1));
    open("year");
  });

  it("choosing a tab moves the address, and keeps the rest of it", async () => {
    const router = openAt("/page?tab=month&from=2026-01");
    await userEvent.click(screen.getByRole("button", { name: "year" }));
    open("year");
    expect(router.state.location.search).toBe("?tab=year&from=2026-01");
  });

  it("«back» leaves the page instead of stepping through the tabs looked at", async () => {
    const router = openAt("/page");
    await userEvent.click(screen.getByRole("button", { name: "month" }));
    await userEvent.click(screen.getByRole("button", { name: "year" }));
    await act(async () => void router.navigate(-1));
    expect(await screen.findByText("home")).toBeInTheDocument();
  });

  it("an unknown tab in the address: the first, and the address is put right", async () => {
    const router = openAt("/page?tab=gone");
    open("overview");
    await vi.waitFor(() => expect(router.state.location.search).toBe("?tab=overview"));
  });
});
