import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { DataReadyProvider } from "./DataReadyProvider";
import { DataReadyContext, useDataReady } from "../hooks/useDataReady";
import { PageHeader } from "./PageHeader";
import { RowMenu } from "./RowMenu";

// R51 (owner, 2026-12-08): before the account's data has come, nothing that
// acts on it may be pressed — the floating «+», a page's «+», the account menu
// with Settings and signing out. Signing out included: «δεν δείχνουμε καν τα
// data του user».

const reads = vi.hoisted(() => ({ transactions: undefined as unknown, categories: undefined as unknown, workspace: undefined as unknown }));
vi.mock("../../features/transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: reads.transactions }),
  useCategories: () => ({ data: reads.categories }),
}));
vi.mock("../hooks/useWorkspaceSetting", () => ({ useWorkspace: () => ({ data: reads.workspace }) }));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  reads.transactions = undefined;
  reads.categories = undefined;
  reads.workspace = undefined;
});

const Probe = () => <p data-testid="ready">{String(useDataReady())}</p>;
const ready = () => {
  render(
    <DataReadyProvider>
      <Probe />
    </DataReadyProvider>,
  );
  return screen.getByTestId("ready").textContent;
};

describe("DataReadyProvider — the account's data has come", () => {
  it("not while any of the three has no answer yet", () => {
    reads.transactions = [];
    reads.categories = [];
    expect(ready()).toBe("false"); // the user document is still on its way
  });

  it("once all three have answered — an empty list is an answer", () => {
    reads.transactions = [];
    reads.categories = [];
    reads.workspace = {};
    expect(ready()).toBe("true");
  });

  it("outside the app shell nothing is held back", () => {
    render(<Probe />);
    expect(screen.getByTestId("ready")).toHaveTextContent("true");
  });
});

describe("while the data is still coming", () => {
  const shut = (node: React.ReactNode) =>
    render(
      <MemoryRouter>
        <DataReadyContext.Provider value={false}>{node}</DataReadyContext.Provider>
      </MemoryRouter>,
    );

  it("a page's «+» cannot be pressed", async () => {
    const onAdd = vi.fn();
    shut(<PageHeader title="Bills" addLabel="New bill" onAdd={onAdd} />);
    const add = screen.getByRole("button", { name: "New bill" });
    expect(add).toBeDisabled();
    await userEvent.click(add);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("the account menu does not open — no Settings, no signing out", async () => {
    const signOut = vi.fn();
    shut(<RowMenu label="Ilias" disabled title="Loading your data…" entries={[{ label: "Sign out", onSelect: signOut }]} />);
    const trigger = screen.getByRole("button", { name: "Ilias" });
    expect(trigger).toBeDisabled();
    expect(trigger).toHaveAttribute("title", "Loading your data…");
    await userEvent.click(trigger);
    expect(screen.queryByRole("menuitem", { name: "Sign out" })).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });
});
