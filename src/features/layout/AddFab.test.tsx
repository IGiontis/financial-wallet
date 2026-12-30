import { describe, it, expect, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import "../../i18n";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { PageAddProvider } from "../../shared/components/PageAddProvider";
import { AddFab } from "./AddFab";
import { DataReadyContext } from "../../shared/hooks/useDataReady";

// On a page with its own add, the «+» opens a menu: the page's new, then a new transaction; the ordinary transaction
// form everywhere else. The forms are tested where they live; here they only say they were opened.

vi.mock("../transactions/components/AddTransactionModal", () => ({
  default: ({ onPickTransfer, onPickGoalMoney }: { onPickTransfer: () => void; onPickGoalMoney: (of: string) => void }) => (
    <div role="dialog" aria-label="transaction form">
      <button type="button" onClick={onPickTransfer}>
        transfer
      </button>
      <button type="button" onClick={() => onPickGoalMoney("investment")}>
        investment
      </button>
    </div>
  ),
}));
vi.mock("../transactions/components/TransferWizard", () => ({ default: () => <div role="dialog" aria-label="transfer form" /> }));
vi.mock("../budget/GoalMoneyPick", () => ({
  default: ({ of, onBack }: { of: string; onBack: () => void }) => (
    <div role="dialog" aria-label={`money for: ${of}`}>
      <button type="button" onClick={onBack}>
        back
      </button>
    </div>
  ),
}));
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
    expect(await screen.findByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("a goal's or an investment's money opens its own form, and Back returns to the kinds", async () => {
    renderAt("/elsewhere");
    await userEvent.click(await screen.findByRole("button", { name: "Add transaction" }));
    await userEvent.click(await screen.findByRole("button", { name: "investment" }));
    expect(await screen.findByRole("dialog", { name: "money for: investment" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "transaction form" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "back" }));
    expect(await screen.findByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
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
    expect(await screen.findByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "transfer" }));
    expect(await screen.findByRole("dialog", { name: "transfer form" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "transaction form" })).toBeNull();
  });

  it("opens the transaction form straight from the app icon's shortcut", async () => {
    renderAt("/?quick=expense");
    expect(await screen.findByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
  });

  // It would sit on that page's own «Next»; the shortcut's form still opens over it.
  it("is not on «New closing», which is a form itself, though the shortcut still opens the transaction form there", async () => {
    renderAt("/business/new");
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    renderAt("/business/new?quick=expense");
    expect(await screen.findByRole("dialog", { name: "transaction form" })).toBeInTheDocument();
  });

  // Before the account's data has come there is nothing to press.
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
