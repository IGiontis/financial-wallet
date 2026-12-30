import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "react-toastify";
import i18n from "../../../i18n";
import { DataReadyContext } from "../../../shared/hooks/useDataReady";
import ResetDataSection from "./ResetDataSection";

// Starting over: what is ticked goes and nothing else, only after the word, once, and only with a connection.

const store = vi.hoisted(() => ({ resetUserData: vi.fn() }));
vi.mock("../../../firebase/firestore", () => store);
const account = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("../../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceSetting: (key: string, initial: unknown) => [account.settings[key] ?? initial, vi.fn()], useWorkspaceMissing: () => false }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("./DownloadFirst", () => ({ default: () => <p>copy first</p> }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

let client: QueryClient;
const renderSection = (ready = true) =>
  render(
    <QueryClientProvider client={client}>
      <DataReadyContext.Provider value={ready}>
        <ResetDataSection />
      </DataReadyContext.Provider>
    </QueryClientProvider>,
  );
const open = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Clear data…" }));
  return screen.getByRole("dialog");
};
const box = (name: RegExp) => screen.getByRole("checkbox", { name });
const word = () => screen.getByLabelText(/RESET/);
const clear = () => screen.getByRole("button", { name: "Clear selected" });

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  client = new QueryClient();
  account.settings = { "business-on": true };
  store.resetUserData.mockReset().mockResolvedValue(12);
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("what goes", () => {
  it("everything entered, but one's own categories only if ticked", async () => {
    renderSection();
    await open();
    expect(screen.getAllByRole("checkbox").map((b) => (b as HTMLInputElement).checked)).toEqual([true, true, true, true, true, true, false]);
    expect(box(/^My own categories/)).not.toBeChecked();
    expect(screen.getByText("Your account, profile, preferences and the built-in categories are always kept.")).toBeInTheDocument();
    expect(screen.getByText("copy first")).toBeInTheDocument();
  });

  it("exactly the ticked ones, and then how many went", async () => {
    const refetch = vi.spyOn(client, "invalidateQueries");
    renderSection();
    const dialog = await open();
    await userEvent.click(box(/^Bills and payment history/));
    await userEvent.click(box(/^My own categories/));
    await userEvent.type(word(), "RESET");
    await userEvent.click(clear());

    expect(store.resetUserData).toHaveBeenCalledExactlyOnceWith("u1", { transactions: true, bills: false, goals: true, debts: true, business: true, budgets: true, categories: true });
    expect(await within(dialog).findByText("Done — 12 records removed.")).toBeInTheDocument();
    // Every list on screen was built from what went.
    expect(refetch).toHaveBeenCalledWith();
    // Nothing left to press but the ×.
    expect(screen.queryByRole("button", { name: "Clear selected" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });
});

describe("debts and the business", () => {
  const STAYS = "What they moved on your cards stays in Transactions.";

  it("says what stays, whenever only one of the two goes", async () => {
    renderSection();
    await open();
    expect(screen.queryByText(STAYS)).toBeNull();
    await userEvent.click(box(/^Debts/));
    expect(box(/^Debts/).closest("label")).toHaveTextContent(STAYS);
    expect(box(/^Business/).closest("label")).not.toHaveTextContent(STAYS);
    // Now the debts stay and so do the transactions; the closings go alone.
    await userEvent.click(box(/^Transactions/));
    expect(box(/^Debts/).closest("label")).not.toHaveTextContent(STAYS);
    expect(box(/^Business/).closest("label")).toHaveTextContent(STAYS);
  });

  it("the business is asked about only by who has one, even with its page switched off", async () => {
    account.settings = {};
    const { unmount } = renderSection();
    await open();
    expect(screen.queryByRole("checkbox", { name: /^Business/ })).toBeNull();
    fireEvent.change(word(), { target: { value: "RESET" } });
    await userEvent.click(clear());
    expect(store.resetUserData).toHaveBeenCalledWith("u1", expect.objectContaining({ debts: true, business: false }));
    unmount();
    account.settings = { businesses: [{ id: "b1" }] };
    renderSection();
    await open();
    expect(box(/^Business/)).toBeChecked();
  });
});

describe("what holds it back", () => {
  it("the word: nothing else will do, in capitals or not", async () => {
    renderSection();
    await open();
    expect(clear()).toBeDisabled();
    fireEvent.change(word(), { target: { value: "RESE" } });
    expect(clear()).toBeDisabled();
    fireEvent.change(word(), { target: { value: " reset " } });
    expect(clear()).toBeEnabled();
  });

  it("nothing ticked: says so, even with the word", async () => {
    renderSection();
    await open();
    for (const name of [/^Transactions/, /^Bills/, /^Goals/, /^Debts/, /^Business/, /^Budgets/]) await userEvent.click(box(name));
    fireEvent.change(word(), { target: { value: "RESET" } });
    expect(screen.getByText("Pick at least one thing to clear.")).toBeInTheDocument();
    expect(clear()).toBeDisabled();
  });

  it("no connection: shut, with why", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderSection();
    await open();
    fireEvent.change(word(), { target: { value: "RESET" } });
    expect(clear()).toBeDisabled();
    expect(clear()).toHaveAttribute("title", "Deleting waits for a connection — it cannot be judged against an offline copy.");
  });

  it("the account's data still on its way: it does not even open", () => {
    renderSection(false);
    expect(screen.getByRole("button", { name: "Clear data…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear data…" })).toHaveAttribute("title", "Loading your data…");
  });

  it("cancelled: nothing goes, and the word has to be typed again", async () => {
    renderSection();
    await open();
    await userEvent.type(word(), "RESET");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await open();
    expect(word()).toHaveValue("");
    expect(store.resetUserData).not.toHaveBeenCalled();
  });
});

describe("while it runs, and after", () => {
  it("a second press clears nothing twice, and the dialog stays", async () => {
    let finish = (_count: number) => {};
    store.resetUserData.mockReturnValue(new Promise<number>((done) => (finish = done)));
    renderSection();
    const dialog = await open();
    fireEvent.change(word(), { target: { value: "RESET" } });
    const button = clear();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(store.resetUserData).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Deleting..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();

    await act(async () => finish(1));
    expect(await within(dialog).findByText("Done — 1 record removed.")).toBeInTheDocument();
  });

  it("a failure is said, and everything is as it was to try again", async () => {
    store.resetUserData.mockRejectedValueOnce(new Error("offline"));
    renderSection();
    const dialog = await open();
    await userEvent.type(word(), "RESET");
    await userEvent.click(clear());
    expect(await within(dialog).findByText("Something went wrong. Please try again.")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith("Your data wasn't deleted. Check your connection and try again.");
    expect(within(dialog).queryByText(/^Done/)).toBeNull();
    expect(word()).toHaveValue("RESET");
    expect(clear()).toBeEnabled();
  });

  it("past seven seconds the dialog lets go, and says it goes on", async () => {
    store.resetUserData.mockReturnValue(new Promise(() => {}));
    renderSection();
    await open();
    fireEvent.change(word(), { target: { value: "RESET" } });
    vi.useFakeTimers();
    fireEvent.click(clear());
    await act(() => vi.advanceTimersByTimeAsync(6_900));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(toast.info).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(toast.info).toHaveBeenCalledTimes(1);
    // Its own fade-out.
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
