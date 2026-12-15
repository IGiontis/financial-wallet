import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, type RouteObject } from "react-router-dom";
import "../i18n";
import { router } from "./router";
import { AddFab } from "../features/layout/AddFab";
import { PageAddProvider } from "../shared/components/PageAddProvider";

// «Νέα συναλλαγή» was a page of its own until 2026-12-15; now it is only the
// dialog. A bookmark on the old address lands on the list with that dialog
// open (owner's decision): the router's own entry, followed by the «+» that
// reads `?quick=expense`.

vi.mock("../features/transactions/components/AddTransactionModal", () => ({
  default: () => <div role="dialog" aria-label="transaction form" />,
}));
vi.mock("../features/transactions/components/TransferWizard", () => ({ default: () => null }));
vi.mock("../features/transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }), useCreateTransaction: () => ({}) }));

/** The element the app's router gives an address, wherever it is nested. */
function routeElement(routes: RouteObject[], path: string): React.ReactNode {
  for (const route of routes) {
    if (route.path === path) return route.element;
    const inner = route.children && routeElement(route.children, path);
    if (inner) return inner;
  }
  return undefined;
}

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

describe("the old «Νέα συναλλαγή» address", () => {
  it("redirects to the transactions list with the new-transaction dialog open", () => {
    const element = routeElement(router.routes, "transactions/new");
    expect(element).toBeTruthy();
    render(
      <MemoryRouter initialEntries={["/transactions/new"]}>
        <PageAddProvider>
          <Routes>
            <Route path="/transactions/new" element={element} />
            <Route path="/transactions" element={<Where />} />
          </Routes>
          <AddFab />
        </PageAddProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("where").textContent).toBe("/transactions?quick=expense");
    expect(screen.getByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
  });
});
