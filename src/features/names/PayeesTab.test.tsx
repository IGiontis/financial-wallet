import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import { PayeesTab } from "./PayeesTab";
import { PageAddProvider } from "../../shared/components/PageAddProvider";
import { useCurrentPageAdd } from "../../shared/hooks/usePageAdd";
import { resetPendingRecords } from "../../shared/utils/pendingRecords";
import { SKELETON_MAX_MS } from "../../shared/hooks/usePageLoad";

// «Payees»: finding one, merging two that are one, taking one off the
// suggestions, and what the page says while it waits or has nothing. (Its
// list, chips and rename are in NamesPage's tests.)

const state = vi.hoisted(() => ({ transactions: [] as unknown[] | undefined, payees: [] as string[], ready: true, add: vi.fn(), remove: vi.fn(), rename: vi.fn() }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: state.transactions }) }));
vi.mock("../transactions/hooks/usePayees", () => ({ usePayees: () => ({ payees: state.payees, isReady: state.ready, add: state.add, remove: state.remove }) }));
vi.mock("../bills/useBills", () => ({ useBills: () => ({ data: [] }) }));
vi.mock("../debts/useDebts", () => ({ useDebts: () => ({ data: [] }) }));
vi.mock("./useNameActions", () => ({ useRenamePayee: () => ({ mutateAsync: state.rename }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("react-toastify", () => ({ toast }));

const userEvent = userEventBase.setup({ delay: null });
let n = 0;
const tx = (description: string) => ({ id: `t${++n}`, description, date: new Date(2026, 8, 1), categoryId: "c", amount: 10, type: "expense" });

/** The page header's «+». */
function HeaderAdd() {
  const add = useCurrentPageAdd();
  return add ? <button onClick={add.onAdd}>{add.label}</button> : null;
}
const open = () =>
  render(
    <PageAddProvider>
      <HeaderAdd />
      <PayeesTab />
    </PageAddProvider>,
  );
const names = () => within(screen.getByRole("list", { name: "Payees" })).getAllByRole("listitem").map((li) => li.textContent);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const menu = async (name: string) => {
  await press(`Actions for “${name}”`);
  return within(await screen.findByRole("menu"));
};
const online = (value: boolean) => Object.defineProperty(navigator, "onLine", { value, configurable: true });

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  n = 0;
  // Sklavenitis carried by three, its misspelling by one; Lidl saved and carried by two; the baker only saved.
  state.transactions = [...["Sklavenitis", "Sklavenitis", "Sklavenitis", "Sklavenitiz", "Lidl", "Lidl"].map(tx)];
  state.payees = ["Baker", "Lidl"];
  state.ready = true;
  state.add.mockReset().mockResolvedValue(undefined);
  state.remove.mockReset().mockResolvedValue(undefined);
  state.rename.mockReset().mockResolvedValue(undefined);
  Object.values(toast).forEach((t) => t.mockReset());
});
afterEach(() => {
  online(true);
  vi.useRealTimers();
  act(() => resetPendingRecords());
});

describe("finding one", () => {
  it("whatever the case or the alphabet, the chips counting what was found", async () => {
    open();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search payees" }), "λιδλ");
    expect(names()).toEqual([expect.stringMatching(/^Lidl2 transactions/)]);
    expect(screen.getByRole("button", { name: "All 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Duplicates 0" })).toBeInTheDocument();
    // The likely duplicates are not in the way of a search.
    expect(screen.queryByTestId("similar-pairs")).not.toBeInTheDocument();
  });

  it("nothing found, and nothing in a chip, are said apart", async () => {
    state.transactions = [tx("Lidl")];
    open();
    await press("Duplicates 0");
    expect(screen.getByText("None here.")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search payees" }), "zzz");
    expect(screen.getByText("Nothing found.")).toBeInTheDocument();
  });

  it("a long list comes forty at a time, saying how many are left", async () => {
    state.payees = [];
    state.transactions = Array.from({ length: 50 }, (_, i) => tx(`Shop ${String(i).padStart(2, "0")}${"abcdefghij"[i % 10].repeat(4)}`));
    open();
    const list = screen.getByRole("list", { name: "Payees" });
    expect(list.children).toHaveLength(40);
    await userEvent.click(screen.getByText("Show more (10)"));
    expect(list.children).toHaveLength(50);
    expect(screen.queryByText(/Show more/)).not.toBeInTheDocument();
  });
});

describe("merging two that are one", () => {
  it("from the likely duplicates, the one carried less goes into the other", async () => {
    open();
    await userEvent.click(within(screen.getByTestId("similar-pairs")).getByRole("button", { name: "Merge" }));
    await press(/Next/);
    const review = screen.getByTestId("payee-review");
    expect(review).toHaveTextContent("«Sklavenitiz» → «Sklavenitis»");
    // 1 moves; 3 + 1 are there after.
    expect(review).toHaveTextContent("1 transaction will change.");
    expect(review).toHaveTextContent("“Sklavenitis” will have 4 transactions.");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Merge" }));
    expect(state.rename).toHaveBeenCalledExactlyOnceWith({ ids: ["t4"], to: "Sklavenitis", saved: undefined });
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Merged into “Sklavenitis”");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("refused: said, and the question is still there", async () => {
    state.rename.mockRejectedValue(new Error("refused"));
    open();
    await userEvent.click(within(screen.getByTestId("similar-pairs")).getByRole("button", { name: "Merge" }));
    await press(/Next/);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith("The change was not saved. Try again."));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByTestId("payee-review")).toBeInTheDocument();
  });

  it("a payee alone has nothing to be merged with", async () => {
    state.payees = ["Lidl"];
    state.transactions = [];
    open();
    expect((await menu("Lidl")).getByRole("menuitem", { name: "Merge with…" })).toBeDisabled();
  });
});

describe("taking one off the suggestions", () => {
  it("is offered only for a saved one", async () => {
    open();
    expect((await menu("Sklavenitis")).queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("says that its records keep the name, and takes off only the suggestion", async () => {
    open();
    await userEvent.click((await menu("Lidl")).getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Remove “Lidl” from the suggestions?");
    expect(dialog).toHaveTextContent("2 transactions keep the name, so it will still show here.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(state.remove).toHaveBeenCalledExactlyOnceWith("Lidl");
    expect(state.rename).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("“Lidl” removed from suggestions");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("one no record carries has nothing to keep; Cancel keeps it", async () => {
    open();
    await userEvent.click((await menu("Baker")).getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByRole("dialog")).not.toHaveTextContent("still show here");
    await press("Cancel");
    expect(state.remove).not.toHaveBeenCalled();
  });

  it("refused: said, and it can be tried again", async () => {
    state.remove.mockRejectedValue(new Error("refused"));
    open();
    await userEvent.click((await menu("Lidl")).getByRole("menuitem", { name: "Delete" }));
    await press("Delete");
    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith("The change was not saved. Try again."));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" })).toBeEnabled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("waits for a connection", async () => {
    online(false);
    open();
    await userEvent.click((await menu("Lidl")).getByRole("menuitem", { name: "Delete" }));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" })).toBeDisabled();
  });
});

describe("adding one", () => {
  it("closes at once; refused later, it is said", async () => {
    let refuse!: () => void;
    state.add.mockReturnValue(new Promise((_, reject) => (refuse = () => reject(new Error("refused")))));
    open();
    await press("New payee");
    await userEvent.type(screen.getByPlaceholderText("e.g. Sklavenitis"), "Butcher");
    await press(/Next/);
    await press("Save");
    expect(state.add).toHaveBeenCalledExactlyOnceWith("Butcher");
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("“Butcher” added to suggestions");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await act(async () => refuse());
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("The change was not saved. Try again.");
  });
});

describe("before the records are here", () => {
  it("claims nothing and adds nothing, and after a while says they are on their way", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    state.ready = false;
    open();
    expect(screen.queryByText(/No payees yet/)).not.toBeInTheDocument();
    // A name added now would write over the ones not read yet.
    act(() => screen.getByRole("button", { name: "New payee" }).click());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(SKELETON_MAX_MS));
    expect(screen.getByRole("status")).toHaveTextContent("Your records will appear here as soon as they arrive.");
    expect(screen.queryByText(/No payees yet/)).not.toBeInTheDocument();
  });

  it("once here, an empty list says how to fill it", () => {
    state.payees = [];
    state.transactions = [];
    open();
    expect(screen.getByText("No payees yet. Add one, or type it in a new transaction.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Which payees to show" })).not.toBeInTheDocument();
  });
});
