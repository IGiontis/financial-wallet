import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { usePayees } from "./usePayees";
import { transactionKeys } from "./useTransactions";

// The list lives in one field of the user document: an edit sends only what it changed in it, so no edit may lose a name, another
// device's included, and a refused one leaves the list exactly as it was.

const api = vi.hoisted(() => ({ getUser: vi.fn(), change: vi.fn() }));
vi.mock("../../../firebase/firestore", () => ({ getUser: api.getUser }));
vi.mock("../../../firebase/names", () => ({ changeSavedPayees: api.change }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

const tx = (id: string, description: string, extra = {}) => ({ id, description, date: new Date(2026, 8, 1), type: "expense", amount: 10, ...extra });

/** The stored field; its order is the order the names were added in. */
let stored: string[];
let client: QueryClient;
type Edit = { before: string[]; after: string[] };
/** What the server does with an edit: takes out and puts in, on the list it holds. */
const land = ({ before, after }: Edit) => { stored = [...stored.filter((name) => !before.includes(name) || after.includes(name)), ...after.filter((name) => !before.includes(name))]; };
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

async function mount() {
  const view = renderHook(() => usePayees(), { wrapper });
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  return view.result;
}

const LIST = ["Shell", "Βενζινάδικο", "aldi"];
beforeEach(() => {
  stored = [...LIST];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.getUser.mockReset().mockImplementation(async () => ({ id: "u1", savedPayees: stored }));
  api.change.mockReset().mockImplementation(async (_uid: string, edit: Edit) => land(edit));
});
afterEach(() => client.clear());

describe("usePayees", () => {
  it("shows the names in order while the stored order is left alone", async () => {
    const list = await mount();
    expect(list.current.payees).toEqual(["aldi", "Shell", "Βενζινάδικο"]);
    expect(list.current.saved).toEqual(LIST);
    expect(stored).toEqual(LIST);
  });

  it("offers a name written once in a transaction from then on, the most used first, storing nothing", async () => {
    const list = await mount();
    const written = [tx("1", "Lidl"), tx("2", "LIDL "), tx("3", "shell"), tx("4", "Bakery"), tx("5", "To savings", { transferId: "x" })];
    act(() => void client.setQueryData(transactionKeys.all("u1"), written));
    // Lidl twice whatever its spelling, one each of Bakery and Shell (spelled as kept); a transfer is nobody's name.
    await waitFor(() => expect(list.current.payees).toEqual([expect.stringMatching(/^lidl$/i), "Bakery", "Shell", "aldi", "Βενζινάδικο"]));

    act(() => void client.setQueryData(transactionKeys.all("u1"), [...written, tx("6", "New Shop")]));
    await waitFor(() => expect(list.current.payees).toContain("New Shop"));
    expect(list.current.saved).toEqual(LIST);
    expect(api.change).not.toHaveBeenCalled();
  });

  it("an edit writes the hand-kept names alone, never the ones from the transactions", async () => {
    const list = await mount();
    act(() => void client.setQueryData(transactionKeys.all("u1"), [tx("1", "Lidl")]));
    await waitFor(() => expect(list.current.payees).toContain("Lidl"));
    await act(() => list.current.add("Maria"));
    expect(stored).toEqual([...LIST, "Maria"]);
  });

  it("is not ready before the stored list has come", () => {
    api.getUser.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => usePayees(), { wrapper });
    expect(result.current).toMatchObject({ payees: [], isReady: false });
  });

  it("adds one to the end, cleaned, on the list before the server answers — nobody else touched", async () => {
    const list = await mount();
    let answer!: () => void;
    api.change.mockImplementation((_uid, edit) => new Promise<void>((resolve) => { answer = () => { land(edit); resolve(); }; }));
    let saving!: Promise<void>;
    act(() => { saving = list.current.add("  Maria   K. "); });
    await waitFor(() => expect(list.current.payees).toContain("Maria K."));
    expect(stored).toEqual(LIST);
    await act(async () => { answer(); await saving; });
    expect(stored).toEqual([...LIST, "Maria K."]);
    expect(list.current.payees).toHaveLength(4);
  });

  it("removes exactly one, whatever the case or accents typed", async () => {
    const list = await mount();
    await act(() => list.current.remove("ΒΕΝΖΙΝΑΔΙΚΟ"));
    expect(stored).toEqual(["Shell", "aldi"]);
    await waitFor(() => expect(list.current.payees).toEqual(["aldi", "Shell"]));
    expect(api.change).toHaveBeenCalledTimes(1);
  });

  it("names another device added and took out since this one read stay as that device left them", async () => {
    const list = await mount();
    stored = ["Shell", "aldi", "Από το κινητό"];
    await act(() => list.current.add("Maria"));
    await act(() => list.current.remove("Shell"));
    expect(stored).toEqual(["aldi", "Από το κινητό", "Maria"]);
  });

  it("writes nothing for an empty name or one already there", async () => {
    const list = await mount();
    await act(() => list.current.add("   "));
    await act(() => list.current.add("SHELL"));
    expect(api.change).not.toHaveBeenCalled();
    expect(stored).toEqual(LIST);
  });

  it.each([
    ["add", (p: ReturnType<typeof usePayees>) => p.add("Maria")],
    ["remove", (p: ReturnType<typeof usePayees>) => p.remove("Shell")],
  ])("%s refused: the list is as it was, and the caller hears of it", async (_name, edit) => {
    const list = await mount();
    api.change.mockRejectedValue(new Error("permission-denied"));
    await act(async () => { await expect(edit(list.current)).rejects.toThrow("payee-save-failed"); });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(list.current.payees).toEqual(["aldi", "Shell", "Βενζινάδικο"]);
    expect(stored).toEqual(LIST);
  });

  it("touches only the names of the user on hand", async () => {
    api.getUser.mockImplementation(async () => ({ id: "u1", city: "Athens", savedPayees: stored }));
    const list = await mount();
    await act(() => list.current.add("Maria"));
    expect(api.change).toHaveBeenCalledExactlyOnceWith("u1", { before: LIST, after: [...LIST, "Maria"] });
    expect(client.getQueryCache().getAll().map((q) => q.state.data).filter(Boolean)).toEqual([{ id: "u1", city: "Athens", savedPayees: [...LIST, "Maria"] }]);
  });
});
