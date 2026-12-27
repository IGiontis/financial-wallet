import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { createPortal } from "react-dom";
import { use } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { ArrivalContext } from "./onArrival";
import { PageArrival } from "./PageArrival";

function Page() {
  return (
    <>
      <output data-testid="arrives">{String(use(ArrivalContext))}</output>
      <button data-view="cards">
        <span>cards</span>
      </button>
      <button>open</button>
      {createPortal(<button data-view="week">week</button>, document.body)}
    </>
  );
}
let router: ReturnType<typeof createMemoryRouter>;
const openAt = (path: string) => {
  router = createMemoryRouter([{ path: "*", element: <PageArrival><Page /></PageArrival> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
};
const to = (path: string) => act(() => router.navigate(path));
const arrives = () => screen.getByTestId("arrives").textContent;

describe("a page brings its figures in only as it opens", () => {
  beforeEach(() => document.body.replaceChildren());

  it("writing its own tab in the address is still its opening", async () => {
    openAt("/goals");
    expect(arrives()).toBe("true");
    await to("/goals?tab=active");
    expect(arrives()).toBe("true");
  });

  it("another tab is whole at once, and so is the first one gone back to", async () => {
    openAt("/analytics?tab=summary");
    await to("/analytics?tab=income");
    expect(arrives()).toBe("false");
    await to("/analytics?tab=summary");
    expect(arrives()).toBe("false");
  });

  it("so is a tab with an address of its own", async () => {
    openAt("/incomes");
    await to("/incomes/record");
    expect(arrives()).toBe("false");
    await to("/incomes/record?tab=x");
    expect(arrives()).toBe("false");
    await to("/incomes");
    expect(arrives()).toBe("false");
  });

  it("another page of the menu comes in, and a person's or a loan's page too", async () => {
    openAt("/incomes");
    await to("/incomes/all");
    await to("/bills");
    expect(arrives()).toBe("true");
    await to("/bills/all");
    expect(arrives()).toBe("false");
    await to("/debts?tab=people");
    expect(arrives()).toBe("true");
    await to("/debts/person/a");
    expect(arrives()).toBe("true");
    await to("/debts/person/a?tab=history");
    await to("/debts/person/a?tab=loans");
    expect(arrives()).toBe("false");
    await to("/");
    expect(arrives()).toBe("true");
  });

  it("another view of the same tab is whole, in a window too; what a press opens afterwards comes in", () => {
    openAt("/planner");
    fireEvent.click(screen.getByText("cards"));
    expect(arrives()).toBe("false");
    fireEvent.click(screen.getByText("open"));
    expect(arrives()).toBe("true");
    fireEvent.click(screen.getByText("week"));
    expect(arrives()).toBe("false");
  });
});
