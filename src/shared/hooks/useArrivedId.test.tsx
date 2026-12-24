import { describe, expect, it } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { useArrivedId } from "./useArrivedId";

function Page() {
  const [id, done] = useArrivedId("bill");
  return <button onClick={done}>{id ?? "nothing"}</button>;
}

describe("useArrivedId", () => {
  it("opens what the link asked for, once: coming back opens nothing", async () => {
    const router = createMemoryRouter([{ path: "/bills", element: <Page /> }, { path: "/", element: <p>home</p> }], { initialEntries: ["/"] });
    render(<RouterProvider router={router} />);
    await act(() => router.navigate("/bills?tab=all", { state: { bill: "b1" } }));
    expect(screen.getByRole("button")).toHaveTextContent("b1");
    // The request is spent, the address as it was.
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: "/bills", search: "?tab=all", state: null }));
    await act(() => router.navigate("/"));
    await act(() => router.navigate(-1));
    expect(screen.getByRole("button")).toHaveTextContent("nothing");
  });

  it("asked again with the page already open, it opens again", async () => {
    const router = createMemoryRouter([{ path: "/bills", element: <Page /> }], { initialEntries: [{ pathname: "/bills", state: null }] });
    render(<RouterProvider router={router} />);
    for (const time of [1, 2]) {
      await act(() => router.navigate("/bills", { state: { bill: "b1" } }));
      expect(screen.getByRole("button"), `time ${time}`).toHaveTextContent("b1");
      await waitFor(() => expect(router.state.location.state).toBeNull());
      act(() => screen.getByRole("button").click());
      expect(screen.getByRole("button")).toHaveTextContent("nothing");
    }
  });

  it("lets go when the page is done with it", async () => {
    const router = createMemoryRouter([{ path: "/bills", element: <Page /> }], { initialEntries: [{ pathname: "/bills", state: { bill: "b1" } }] });
    render(<RouterProvider router={router} />);
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button")).toHaveTextContent("nothing");
  });

  it("is nothing outside a router, or for another page's request", () => {
    const { unmount } = render(<Page />);
    expect(screen.getByRole("button")).toHaveTextContent("nothing");
    unmount();
    render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <Page /> }], { initialEntries: [{ pathname: "/", state: { goal: "g1" } }] })} />);
    expect(screen.getByRole("button")).toHaveTextContent("nothing");
  });
});
