import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import "../../i18n";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { PageAddProvider } from "../../shared/components/PageAddProvider";
import { AddFab } from "./AddFab";
import { DataReadyContext } from "../../shared/hooks/useDataReady";

// What the «+» opens: on a page with its own add, a menu that asks
// «What do you want to add?» — the page's new, then a new transaction (R47,
// owner's «Α», 2026-12-08); the ordinary transaction form everywhere else. The forms themselves are tested where they
// live; here they only say they were opened.

vi.mock("../transactions/components/AddTransactionModal", () => ({
  default: ({ onPickTransfer }: { onPickTransfer: () => void }) => (
    <div role="dialog" aria-label="transaction form">
      <button type="button" onClick={onPickTransfer}>
        transfer
      </button>
    </div>
  ),
}));
vi.mock("../transactions/components/TransferWizard", () => ({ default: () => <div role="dialog" aria-label="transfer form" /> }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }), useCreateTransaction: () => ({}) }));

function GoalsLike({ onAdd }: { onAdd: () => void }) {
  usePageAdd("New goal", onAdd);
  return <h1>Goals</h1>;
}

const renderAt = (path: string, onAdd = vi.fn()) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <PageAddProvider>
        <Routes>
          <Route path="/goals" element={<GoalsLike onAdd={onAdd} />} />
          <Route path="*" element={<h1>Somewhere</h1>} />
        </Routes>
        <AddFab />
      </PageAddProvider>
    </MemoryRouter>,
  );
  return onAdd;
};

describe("the «+»", () => {
  it("on a page with its own add it asks first: the page's new, then a new transaction", async () => {
    const onAdd = renderAt("/goals");
    const fab = await screen.findByRole("button", { name: "What do you want to add?" });
    expect(fab).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(fab);
    // Asking opens nothing yet.
    expect(onAdd).not.toHaveBeenCalled();
    const menu = screen.getByRole("menu", { name: "What do you want to add?" });
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["New goal", "New transactionexpense, income or transfer"]);
    expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute("aria-expanded", "true");
  });

  it("the page's new opens the page's own form, once", async () => {
    const onAdd = renderAt("/goals");
    await userEvent.click(await screen.findByRole("button", { name: "What do you want to add?" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "New goal" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "transaction form" })).toBeNull();
  });

  it("«New transaction» opens the transaction form, not the page's", async () => {
    const onAdd = renderAt("/goals");
    await userEvent.click(await screen.findByRole("button", { name: "What do you want to add?" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /New transaction/ }));
    expect(screen.getByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("✕, Escape and a tap outside each close it, with nothing opened", async () => {
    const onAdd = renderAt("/goals");
    const ask = async () => userEvent.click(await screen.findByRole("button", { name: "What do you want to add?" }));
    await ask();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("menu")).toBeNull();
    await ask();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    await ask();
    await userEvent.click(document.querySelector("[aria-hidden][class*=veil]")!);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a new transaction everywhere else, from which a transfer is one tap away", async () => {
    renderAt("/bills");
    await userEvent.click(screen.getByRole("button", { name: "Add transaction" }));
    expect(screen.getByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "transfer" }));
    expect(screen.getByRole("dialog", { name: "transfer form" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "transaction form" })).toBeNull();
  });

  it("opens the transaction form straight from the app icon's shortcut", () => {
    renderAt("/?quick=expense");
    expect(screen.getByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
  });

  it("is not shown over the full form, which is the same thing as a page", () => {
    renderAt("/transactions/new");
    expect(screen.queryByRole("button", { name: "Add transaction" })).toBeNull();
  });

  // R51 (owner, 2026-12-08): before the account's data has come, nothing to press.
  it("before the data has come it cannot be pressed, and says why; the app icon's shortcut waits too", async () => {
    render(
      <MemoryRouter initialEntries={["/?quick=expense"]}>
        <PageAddProvider>
          <DataReadyContext.Provider value={false}>
            <AddFab />
          </DataReadyContext.Provider>
        </PageAddProvider>
      </MemoryRouter>,
    );
    const fab = screen.getByRole("button", { name: "Loading your data…" });
    expect(fab).toBeDisabled();
    await userEvent.click(fab);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
