import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { createPortal } from "react-dom";
import { use, useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { ArrivalContext } from "./onArrival";
import { PageArrival } from "./PageArrival";

function Views({ label, ids }: { label: string; ids: string[] }) {
  const [on, setOn] = useState(ids[0]);
  return (
    <div role="group" aria-label={label}>
      {ids.map((id) => (
        <button key={id} data-view={id} aria-pressed={on === id} onClick={() => setOn(id)}>
          <span>{`${label} ${id}`}</span>
        </button>
      ))}
    </div>
  );
}

function Page() {
  return (
    <>
      <output data-testid="arrives">{String(use(ArrivalContext))}</output>
      <Views label="Layout" ids={["list", "cards"]} />
      <Views label="Totals" ids={["list", "sum"]} />
      <button>open</button>
      {createPortal(<Views label="Window" ids={["day", "week"]} />, document.body)}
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

const press = (words: string) => {
  fireEvent.click(screen.getByText(words));
  return arrives();
};

describe("a page brings its figures in as it opens, and each tab of it the first time", () => {
  beforeEach(() => document.body.replaceChildren());

  it("writing its own tab in the address is still its opening", async () => {
    openAt("/goals");
    expect(arrives()).toBe("true");
    await to("/goals?tab=active");
    expect(arrives()).toBe("true");
    await to("/goals?tab=cards");
    expect(arrives()).toBe("true");
    await to("/goals?tab=active");
    expect(arrives()).toBe("false");
  });

  it("each tab once: gone back to, it is whole, however many times", async () => {
    openAt("/bills?tab=summary");
    const said: Record<string, (string | null)[]> = {};
    for (const tab of ["month", "summary", "all", "month", "all", "summary"]) {
      await to(`/bills?tab=${tab}`);
      (said[tab] ??= []).push(arrives());
    }
    expect(said).toEqual({ month: ["true", "false"], summary: ["false", "false"], all: ["true", "false"] });
  });

  it("all of them again once the page has been left", async () => {
    openAt("/bills?tab=summary");
    await to("/bills?tab=month");
    await to("/incomes?tab=summary");
    for (const tab of ["month", "summary"]) {
      await to(`/bills?tab=${tab}`);
      expect(arrives()).toBe("true");
    }
    await to("/bills?tab=month");
    expect(arrives()).toBe("false");
  });

  it("a tab with an address of its own is a tab like the others", async () => {
    openAt("/incomes");
    await to("/incomes/record");
    expect(arrives()).toBe("true");
    await to("/incomes");
    expect(arrives()).toBe("false");
    await to("/incomes/record");
    expect(arrives()).toBe("false");
  });

  it("a person's or a loan's page is one of its own", async () => {
    openAt("/debts?tab=people");
    await to("/debts/person/a?tab=loans");
    expect(arrives()).toBe("true");
    await to("/debts/person/a?tab=history");
    expect(arrives()).toBe("true");
    await to("/debts/person/a?tab=loans");
    expect(arrives()).toBe("false");
    await to("/debts?tab=people");
    expect(arrives()).toBe("true");
  });

  it("so with the views of a tab, the one on show as it opened too", () => {
    openAt("/planner");
    expect(press("Layout cards")).toBe("true");
    expect(press("Layout list")).toBe("false");
    expect(press("Layout cards")).toBe("false");
    // Another strip's view of the same name is another view.
    expect(press("Totals sum")).toBe("true");
    expect(press("Totals list")).toBe("false");
    // The one already on brings nothing.
    expect(press("Window day")).toBe("false");
    expect(press("Window week")).toBe("true");
  });

  it("a view opened in one tab is still new in another", async () => {
    openAt("/planner?tab=a");
    press("Layout cards");
    await to("/planner?tab=b");
    press("Layout list");
    expect(press("Layout cards")).toBe("false");
    await to("/planner?tab=c");
    expect(press("Layout list")).toBe("true");
  });

  it("what a press opens comes in, in a tab gone back to as well", async () => {
    openAt("/planner?tab=a");
    await to("/planner?tab=b");
    await to("/planner?tab=a");
    expect(arrives()).toBe("false");
    expect(press("open")).toBe("true");
    await to("/planner?tab=b");
    expect(arrives()).toBe("false");
  });
});
