import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { useBusinessFilter } from "./useBusinessFilter";
import type { Business } from "../../shared/types/IndexTypes";

// Which business a page shows, kept in its address.

const business = (id: string): Business => ({ id, name: id, incomeLines: [], expenseLines: [] });

function Page({ businesses }: { businesses: Business[] }) {
  const [id, choose] = useBusinessFilter(businesses);
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p>Showing {id ?? "all"}</p>
      <output>{pathname + search}</output>
      <button onClick={() => choose("stall")}>stall</button>
      <button onClick={() => choose(undefined)}>all</button>
      <button onClick={() => navigate(-1)}>back</button>
    </>
  );
}
const open = (address: string, businesses = [business("cafe"), business("stall")]) =>
  render(
    <MemoryRouter initialEntries={["/overview", address]}>
      <Page businesses={businesses} />
    </MemoryRouter>,
  );
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const address = () => screen.getByRole("status").textContent;

describe("which business the page shows", () => {
  it("the one in the address, all of them with none in it", () => {
    const { unmount } = open("/business?business=cafe");
    expect(screen.getByText("Showing cafe")).toBeInTheDocument();
    unmount();
    open("/business");
    expect(screen.getByText("Showing all")).toBeInTheDocument();
  });

  it("all of them when the one in the address was deleted, or the address names nothing", () => {
    const { unmount } = open("/business?business=gone");
    expect(screen.getByText("Showing all")).toBeInTheDocument();
    unmount();
    open("/business?business=");
    expect(screen.getByText("Showing all")).toBeInTheDocument();
  });

  it("choosing one, then all, changes the address and keeps the rest of it", async () => {
    open("/business?tab=calendar&business=cafe");
    await press("stall");
    expect(screen.getByText("Showing stall")).toBeInTheDocument();
    expect(address()).toBe("/business?tab=calendar&business=stall");
    await press("all");
    expect(screen.getByText("Showing all")).toBeInTheDocument();
    expect(address()).toBe("/business?tab=calendar");
  });

  it("Back leaves the page instead of undoing the choices one by one", async () => {
    open("/business");
    await press("stall");
    await press("all");
    await press("stall");
    await press("back");
    expect(address()).toBe("/overview");
  });
});
