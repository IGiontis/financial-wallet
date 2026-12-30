import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import i18n from "../../i18n";
import { hero, heroBar, heroFigure } from "../../test/heroCard";
import { AccountsPage } from "./AccountsPage";
import { ACCOUNTS_KEY, CHECK_INS_KEY, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";
import { resetWorkspaceDeviceCache, workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
import { saveWorkspaceValue } from "../../firebase/firestore";
import type { Transaction } from "../../shared/types/IndexTypes";

// «Banks & cash» over a new year, read on 5 January 2027.
//
//   10 Dec         300 into a goal (stays in Alpha)
//   20 Dec 18:00   Alpha 900,00 + Cash 60,00       =   960,00
//   24 Dec         +162,40 into Alpha
//   30 Dec 20:00   Alpha 1.000,00 + Cash 80,00     = 1.080,00   (1.122,40 expected: 42,40 not written down)
//   31 Dec         supermarket −25,90 from Alpha
//    2 Jan         100,00 from Alpha to Cash
//    3 Jan         150 into the goal
//    4 Jan         coffee −3,50 from Cash
//
// Now, by hand: Alpha 1.000 − 25,90 − 100 = 874,10 · Cash 80 + 100 − 3,50 = 176,50 · together 1.050,60.

const NOW = new Date(2027, 0, 5, 12);

const store = vi.hoisted(() => ({
  user: undefined as { workspace?: Record<string, unknown> } | undefined,
  transactions: undefined as unknown[] | undefined,
  goals: [] as unknown[],
  contributions: [] as unknown[],
}));
/** What a delete asked to be written about the goals' money, against the records above. */
const placed = vi.hoisted(() => ({ calls: [] as unknown[], answer: undefined as (() => Promise<void>) | undefined }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../firebase/firestore", () => ({
  // No user set: the account never answers.
  getUser: () => (store.user ? Promise.resolve(store.user) : new Promise(() => {})),
  saveWorkspaceValue: vi.fn(async () => {}),
  getInvestmentGoals: async () => store.goals,
  getAllContributions: async () => store.contributions,
  newDocId: () => `new-${placed.calls.length}-${Math.random()}`,
  placeGoalMoney: async (_uid: string, ids: string[], place: (records: unknown) => unknown) => {
    const of = (rows: unknown[] = []) => rows.filter((r) => ids.includes((r as { goalId: string }).goalId));
    const result = place({ contributions: of(store.contributions), transactions: of(store.transactions) });
    placed.calls.push(result);
    await placed.answer?.();
    return result;
  },
}));
/** The records asked for again: what the phone wrote meanwhile comes with them. */
const refreshed = vi.hoisted(() => ({ answer: undefined as (() => void) | undefined }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../transactions/hooks/useTransactions", () => ({
  transactionKeys: { all: (id: string) => ["transactions", id] },
  insertTransaction: (row: unknown) => (rows: unknown[]) => [...rows, row],
  useTransactions: () => {
    // A query of its own, so asking for the records again reaches it.
    useQuery<unknown[]>({ queryKey: ["transactions", "u1"], initialData: [], queryFn: () => { refreshed.answer?.(); return [...(store.transactions ?? [])]; } });
    return { data: store.transactions, isLoading: store.transactions === undefined };
  },
  useCategories: () => ({ data: [] }),
}));
vi.mock("../bills/useBills", () => ({ useBills: () => ({ data: [] }) }));
vi.mock("../debts/useDebts", () => ({ useDebts: () => ({ data: [] }) }));
vi.mock("./useGapRecords", () => ({ useSaveGapRecords: () => ({ mutateAsync: vi.fn(), isPending: false }), gapNewId: () => "new" }));
vi.mock("../transactions/components/TransferWizard", () => ({ default: () => <p>transfer wizard</p> }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, baseCurrency: "EUR", displayCurrency: "EUR" }),
  exchangeRateKeys: { user: (id: string) => ["user", id] },
}));

const userEvent = userEventBase.setup({ delay: null });

let n = 0;
const tx = (description: string, amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u1", type: "expense", amount, categoryId: "c", description, date, createdAt: date, updatedAt: date, accountId: "alpha", ...over }) as Transaction;

const ACCOUNTS: MoneyAccount[] = [
  { id: "alpha", name: "Alpha", kind: "bank", main: true, color: "blue", belowZero: false },
  { id: "cash", name: "Cash", kind: "cash", main: false },
];
const FIRST: BalanceCheckIn = { id: "r1", at: new Date(2026, 11, 20, 18).toISOString(), amounts: { alpha: 900, cash: 60 } };
const SECOND: BalanceCheckIn = { id: "r2", at: new Date(2026, 11, 30, 20).toISOString(), amounts: { alpha: 1000, cash: 80 } };
const goalMoney = { isGoalTransaction: true, contributionType: "deposit", goalId: "g" } as const;
const RECORDS = [
  tx("Trip", 300, new Date(2026, 11, 10), goalMoney),
  tx("Gift", 162.4, new Date(2026, 11, 24), { type: "income" }),
  tx("Supermarket", 25.9, new Date(2026, 11, 31)),
  tx("Alpha → Cash", 100, new Date(2027, 0, 2), { transferId: "x", transferPart: "out" }),
  tx("Alpha → Cash", 100, new Date(2027, 0, 2), { transferId: "x", transferPart: "in", type: "income", accountId: "cash" }),
  tx("Trip", 150, new Date(2027, 0, 3), goalMoney),
  tx("Coffee", 3.5, new Date(2027, 0, 4), { accountId: "cash" }),
];

/** The page, on a document holding these; what it saves is read back off the same document. */
function open({ accounts = ACCOUNTS, checkIns = [FIRST, SECOND] }: { accounts?: MoneyAccount[]; checkIns?: BalanceCheckIn[] } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (store.user) client.setQueryData(workspaceKeys.all("u1"), (store.user.workspace = { [ACCOUNTS_KEY]: accounts, [CHECK_INS_KEY]: checkIns }));
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/accounts"]}>
        <AccountsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const held = <T,>(key: string) => client.getQueryData<Record<string, T>>(workspaceKeys.all("u1"))![key];
  return { ...view, accounts: () => held<MoneyAccount[]>(ACCOUNTS_KEY), checkIns: () => held<BalanceCheckIn[]>(CHECK_INS_KEY) };
}
const press = (name: string | RegExp, within_?: HTMLElement) => userEvent.click((within_ ? within(within_) : screen).getByRole("button", { name }));
const card = (name: string) => screen.getByRole("button", { name: `Open ${name}` });
/** A line of a sum («Of which set aside…  −€450.00»), by its words. */
const line = (words: string | RegExp) => screen.getByText(words, { selector: "dt" }).nextElementSibling?.textContent;
const history = () => [...document.querySelectorAll("[class*=_history_]")].map((row) => row.textContent);
const retype = async (box: HTMLElement, text: string) => {
  await userEvent.clear(box);
  await userEvent.type(box, text);
};

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  resetWorkspaceDeviceCache();
  store.user = { workspace: {} };
  store.transactions = RECORDS;
  store.goals = [];
  store.contributions = [];
  placed.calls = [];
  placed.answer = undefined;
  refreshed.answer = undefined;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => vi.useRealTimers());

describe("the figures", () => {
  it("the banks' sum is the last reading and what was written since, and the cards add up to it", () => {
    open();
    // 1.080 − 25,90 − 3,50; the transfer and the goal's money are still in there.
    expect(1080 - 25.9 - 3.5).toBeCloseTo(1050.6, 10);
    expect(line("Banks & cash")).toBe("€1050.60");
    expect(card("Alpha")).toHaveTextContent("€874.10");
    expect(card("Cash")).toHaveTextContent("€176.50");
    expect(874.1 + 176.5).toBeCloseTo(1050.6, 10);
    // The transfer is one thing that happened: supermarket, transfer, goal, coffee.
    expect(screen.getByText("From the update on Wed 30 Dec, plus 4 records since")).toBeInTheDocument();
  });

  it("money set aside in goals is in the banks and not to spend", () => {
    open();
    expect(line("Of which set aside in goals")).toBe("−€450.00");
    // From the reading's own free money: (1.080 − 300) − 25,90 − 150 − 3,50, as 1.050,60 − 450.
    expect(780 - 25.9 - 150 - 3.5).toBeCloseTo(1050.6 - 450, 10);
    expect(hero()).toHaveTextContent(/^Available to spend€600\.60/);
    expect(heroFigure()).toBe("€600.60");
    // The bar: what can be spent out of what is there, 57,17%.
    expect(heroBar()).toBeCloseTo(100 - (450 / 1050.6) * 100, 6);
  });

  it("no goal money: all of it can be spent, with no sum and no bar", () => {
    store.transactions = RECORDS.filter((r) => !r.isGoalTransaction);
    open();
    expect(heroFigure()).toBe("€1050.60");
    expect(hero()).toHaveTextContent(/^Available to spend/);
    expect(within(hero()).queryByRole("term")).toBeNull();
    expect(heroBar()).toBeUndefined();
  });

  it("nothing written since: the total is as read", () => {
    store.transactions = [];
    open();
    expect(heroFigure()).toBe("€1080.00");
    expect(screen.getByText("As read on Wed 30 Dec")).toBeInTheDocument();
  });

  it("a card no reading has read says so, and adds nothing to the total", () => {
    open({ accounts: [...ACCOUNTS, { id: "rev", name: "Revolut", kind: "bank" }] });
    expect(card("Revolut")).toHaveTextContent("not read yet");
    expect(card("Alpha")).toHaveTextContent("estimate");
    expect(line("Banks & cash")).toBe("€1050.60");
  });

  it("after a week without a reading, asks for one", () => {
    open();
    expect(screen.queryByText(/time for a new one/)).toBeNull();
    vi.setSystemTime(new Date(2027, 0, 6, 20));
    open();
    expect(screen.getByText("Last update 7 days ago — time for a new one?")).toBeInTheDocument();
  });
});

describe("what the last reading found", () => {
  // 960 + 162,40 = 1.122,40 expected; 1.080 read.
  const FOUND = /The update on Wed 30 Dec found €42\.40 spent without a record/;

  it("says what went without a record, there and in the history", () => {
    open();
    expect(1122.4 - 1080).toBeCloseTo(42.4, 10);
    expect(screen.getByText(FOUND)).toBeInTheDocument();
    expect(history()).toEqual(["€1080.00Wed 30 Dec€42.40 without a record", "€960.00Sun 20 Decfirst update"]);
  });

  it("«that's right» keeps the money as gone and says it no more", async () => {
    const page = open();
    await press("That's right, keep it");
    expect(screen.queryByText(FOUND)).toBeNull();
    expect(page.checkIns()).toEqual([FIRST, { ...SECOND, acceptedGap: -42.4 }]);
    expect(history()[0]).toContain("€42.40 without a record");
    expect(line("Banks & cash")).toBe("€1050.60");
  });

  it("a figure typed wrong is corrected: the difference goes and the total moves by it", async () => {
    const page = open();
    await press("Correct this update");
    const dialog = screen.getByRole("dialog");
    await retype(within(dialog).getByLabelText(/Alpha/), "1042.40");
    await press("Save", dialog);
    expect(page.checkIns()).toEqual([FIRST, { ...SECOND, amounts: { alpha: 1042.4, cash: 80 } }]);
    expect(screen.getByText("The update on Wed 30 Dec matched what you wrote down ✓")).toBeInTheDocument();
    // 1.050,60 + 42,40.
    expect(line("Banks & cash")).toBe("€1093.00");
  });

  it("more than was written: came in unrecorded", () => {
    open({ checkIns: [FIRST, { ...SECOND, amounts: { alpha: 1050, cash: 80 } }] });
    // 1.130 − 1.122,40.
    expect(screen.getByText(/found €7\.60 more than recorded/)).toBeInTheDocument();
    expect(history()[0]).toContain("+€7.60 came in unrecorded");
  });

  it("the first reading is set against what the app had said", () => {
    open({ checkIns: [SECOND] });
    // Written down before it: 162,40 in and 300 moved into the goal, still in the bank. 1.080 − 162,40.
    expect(screen.getByText(/the app had you at €162\.40 .*differ from that by \+€917\.60/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo the last one" })).toBeNull();
  });

  it("undone, everything counts from the one before", async () => {
    const page = open();
    await press("Undo the last one");
    // Which one goes, by its day and its total: 1.000 + 80 of the second.
    expect(screen.getByText(/^Remove the update of .+ \(€[\d.]+\)\?/)).toHaveTextContent(history()[0].match(/€[\d.]+/)![0]);
    expect(page.checkIns()).toHaveLength(2);
    await press("Remove it");
    expect(page.checkIns()).toEqual([FIRST]);
    // 960 + 162,40 − 25,90 − 3,50.
    expect(line("Banks & cash")).toBe("€1093.00");
    expect(screen.getByText("From the update on Sun 20 Dec, plus 5 records since")).toBeInTheDocument();
  });

  it("shows six updates, then all", async () => {
    const seven = Array.from({ length: 7 }, (_, i) => ({ id: `w${i}`, at: new Date(2026, 10, 1 + 7 * i, 12).toISOString(), amounts: { alpha: 100 + i, cash: 0 } }));
    open({ checkIns: seven });
    expect(history()).toHaveLength(6);
    await press("Show all 7");
    expect(history()).toHaveLength(7);
    expect(history()[6]).toContain("€100.00");
  });
});

describe("what the buttons do", () => {
  it("«Update balances» opens on what each should hold; saved as it is, nothing is missing", async () => {
    const page = open();
    await press("Update balances");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: /Alpha/ })).toHaveValue("874.10");
    expect(within(dialog).getByRole("textbox", { name: /Cash/ })).toHaveValue("176.50");
    await press("Save", dialog);
    expect(page.checkIns()).toHaveLength(3);
    expect(page.checkIns()[2]).toMatchObject({ at: NOW.toISOString(), amounts: { alpha: 874.1, cash: 176.5 } });
    expect(screen.getByText("As read on Tue 5 Jan")).toBeInTheDocument();
    expect(line("Banks & cash")).toBe("€1050.60");
    expect(history()[0]).toContain("✓ all written down");
  });

  it("a new card joins with what it holds, and is not money found", async () => {
    const page = open();
    await press(/a bank or cash/);
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "Revolut");
    await press(/^Next/, dialog);
    await userEvent.type(within(dialog).getByLabelText("Holds now"), "200,25");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Debit/ }));
    await press(/^Next/, dialog);
    await press("Save", dialog);

    const added = page.accounts()[2];
    expect(added).toMatchObject({ name: "Revolut", kind: "bank", main: false, belowZero: false });
    expect(page.checkIns()[2].amounts).toEqual({ alpha: 874.1, cash: 176.5, [added.id]: 200.25 });
    // 1.050,60 + 200,25.
    expect(line("Banks & cash")).toBe("€1250.85");
    expect(history()[0]).toBe("€1250.85Tue 5 Jannew: Revolut");
    // The other cards keep their figures: the new reading starts from them.
    await waitFor(() => expect(card("Alpha")).toHaveTextContent("€874.10"));
  });

  it("a card opens on its records, and goes on to its form with its name", async () => {
    const page = open();
    await userEvent.click(card("Alpha"));
    const dialog = screen.getByRole("dialog");
    expect(line(/^At the update/)).toBe("€1000.00");
    // Supermarket 25,90, the transfer's 100, and the goal's 150 that never left: 1.000 − 125,90 = 874,10.
    expect(line("3 records since")).toBe("−€125.90");
    expect(line("Holds now (estimate)")).toBe("€874.10");
    expect(within(dialog).queryByText("Coffee")).toBeNull();

    await press("Edit", dialog);
    const name = await screen.findByLabelText("Name");
    expect(name).toHaveValue("Alpha");
    await retype(name, "Alpha Bank");
    await press(/^Next/);
    await press(/^Next/);
    await press("Save");
    expect(page.accounts()[0]).toMatchObject({ id: "alpha", name: "Alpha Bank", main: true, color: "blue" });
    expect(page.checkIns()).toEqual([FIRST, SECOND]);
  });

  it("cancelled, its form gives the card's own window back; saved, or opened from the list, nothing comes back", async () => {
    open();
    await userEvent.click(card("Alpha"));
    await press("Edit", screen.getByRole("dialog"));
    await screen.findByLabelText("Name");
    await press("Cancel");
    expect(line(/^At the update/)).toBe("€1000.00");

    await press("Edit", screen.getByRole("dialog"));
    await retype(await screen.findByLabelText("Name"), "Alpha Bank");
    await press(/^Next/);
    await press(/^Next/);
    await press("Save");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("deleting asks first, and takes the card out of every reading", async () => {
    const page = open();
    expect(screen.queryByRole("button", { name: "Delete Cash" })).toBeNull();
    await press("Edit");
    await press("Delete Cash");
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete Cash? It is removed from every balance update. Its transactions stay in your lists and statistics, and change no other card.");
    expect(page.accounts()).toHaveLength(2);
    await press("Delete", dialog);
    expect(page.accounts()).toEqual([ACCOUNTS[0]]);
    expect(page.checkIns()).toEqual([
      { ...FIRST, amounts: { alpha: 900 } },
      { ...SECOND, amounts: { alpha: 1000 } },
    ]);
    // Alpha stays where it was, 1.000 − 25,90 − 100: neither the 100 that reached Cash nor its coffee come to it.
    expect(card("Alpha")).toHaveTextContent("€874.10");
    expect(line("Banks & cash")).toBe("€874.10");
    // 450 of it in the goal.
    expect(line(/Of which set aside/)).toBe("−€450.00");
    expect(heroFigure()).toBe("€424.10");
    // Supermarket, the transfer's own half, the goal — not the coffee.
    expect(screen.getByText("From the update on Wed 30 Dec, plus 3 records since")).toBeInTheDocument();
    // 900 + 162,40 expected on Alpha, 1.000 read.
    expect(history()[0]).toContain("€62.40");
    expect(900 + 162.4 - 1000).toBeCloseTo(62.4, 10);

    await userEvent.click(card("Alpha"));
    expect(line("3 records since")).toBe("−€125.90");
    expect(within(screen.getByRole("dialog")).queryByText("Coffee")).toBeNull();
  });

  it("the card old records count on is deleted: another takes its place", async () => {
    store.transactions = RECORDS.filter((r) => !r.isGoalTransaction);
    const page = open();
    await press("Edit");
    await press("Delete Alpha");
    await press("Delete", screen.getByRole("dialog"));
    expect(page.accounts()).toEqual([{ ...ACCOUNTS[1], main: true }]);
    // Cash keeps its own 80 + 100 − 3,50: nothing of Alpha's comes to it.
    expect(card("Cash")).toHaveTextContent("€176.50");
    expect(heroFigure()).toBe("€176.50");
  });

  it("offline, nothing can be deleted or undone", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    open();
    await press("Edit");
    expect(screen.getByRole("button", { name: "Delete Cash" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Undo the last one" })).toBeDisabled();
    online.mockRestore();
  });

  it("a transfer is offered only with two places to move money between", async () => {
    const { unmount } = open();
    await press("Transfer");
    expect(screen.getByText("transfer wizard")).toBeInTheDocument();
    unmount();
    open({ accounts: [ACCOUNTS[0]] });
    expect(screen.queryByRole("button", { name: "Transfer" })).toBeNull();
  });
});

describe("deleting a card that keeps goals' money", () => {
  // In Cash: 40 for the trip and 30 for the boat; 450 for the trip in Alpha already. Cash holds its 176,50 all the same.
  const VIVA: MoneyAccount = { id: "viva", name: "Viva Wallet", kind: "bank", main: false };
  const goal = (id: string, name: string, over = {}) => ({ id, userId: "u1", name, icon: "🏝️", goalType: "targeted", targetAmount: 900, isActive: true, createdAt: new Date(2026, 10, 1), updatedAt: new Date(2026, 10, 1), ...over });
  const kept = [tx("Trip", 40, new Date(2027, 0, 3), { ...goalMoney, accountId: "cash" }), tx("Boat", 30, new Date(2027, 0, 3), { ...goalMoney, goalId: "b", accountId: "cash" })];
  const names = (dialog: HTMLElement) => within(dialog).getAllByRole("radiogroup").map((group) => group.getAttribute("aria-label"));
  const pick = (dialog: HTMLElement, of: string, answer: string) => userEvent.click(within(within(dialog).getByRole("radiogroup", { name: of })).getByRole("radio", { name: answer }));
  const ask = async (name: string, has: string | RegExp = "Where is each goal's money now?") => {
    await press("Edit");
    await press(`Delete ${name}`);
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText(has);
    return dialog;
  };

  beforeEach(() => {
    store.transactions = [...RECORDS, ...kept];
    store.goals = [goal("g", "Trip"), goal("b", "Boat"), goal("x", "Old", { ended: { how: "back", on: "2026-12-01", saved: 0, spent: 0, contributionIds: [], transactionIds: [] } })];
  });

  it("asks goal by goal, nothing chosen, and refuses until each is answered, naming the one missing", async () => {
    const page = open({ accounts: [...ACCOUNTS, VIVA] });
    const dialog = await ask("Cash");
    expect(names(dialog)).toEqual(["Trip", "Boat"]);
    expect(dialog).toHaveTextContent("🏝️ Trip€40.00");
    expect(within(dialog).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Alpha", "Viva Wallet", "I don't have it", "Alpha", "Viva Wallet", "I don't have it"]);
    expect(within(dialog).queryByRole("radio", { checked: true })).toBeNull();
    expect(within(dialog).queryByRole("status")).toBeNull();

    await pick(dialog, "Trip", "Alpha");
    await press("Delete", dialog);
    expect(within(dialog).getAllByRole("alert").map((a) => a.textContent)).toEqual(["Say where the money for “Boat” is."]);
    expect(placed.calls).toEqual([]);
    expect(page.accounts()).toHaveLength(3);
  });

  it("says what the answers do, then writes them and deletes the card", async () => {
    const page = open({ accounts: [...ACCOUNTS, VIVA] });
    const dialog = await ask("Cash");
    await pick(dialog, "Trip", "Alpha");
    await pick(dialog, "Boat", "I don't have it");
    // Alpha 874,10, with the 450 it kept and the 40: 384,10 left.
    expect(450 + 40 + 384.1).toBeCloseTo(874.1, 10);
    expect(within(dialog).getByRole("status")).toHaveTextContent("Alpha: of its €874.10, €490.00 in all is set aside for goals and €384.10 stays free.€30.00 leaves the goals. No expense is recorded.");
    await press("Delete", dialog);

    await waitFor(() => expect(page.accounts().map((a) => a.id)).toEqual(["alpha", "viva"]));
    expect(page.checkIns()[1].amounts).toEqual({ alpha: 1000 });
    expect(placed.calls).toHaveLength(1);
    expect(placed.calls[0]).toMatchObject({
      moved: { transactions: [{ id: kept[0].id, accountId: "alpha" }] },
      written: { transactions: [{ data: { amount: 30, goalId: "b", contributionType: "withdrawal", accountId: "cash", notes: "I no longer have it" } }] },
    });
    expect(toast.success).toHaveBeenCalledWith("Account “Cash” deleted", expect.objectContaining({ className: "toast-deleted" }));
  });

  it("a card nobody has read says only what is set aside; one that holds less says so", async () => {
    open({ accounts: [...ACCOUNTS, VIVA], checkIns: [{ ...SECOND, amounts: { alpha: 500, cash: 80 } }] });
    const dialog = await ask("Cash");
    await pick(dialog, "Boat", "Viva Wallet");
    expect(within(dialog).getByRole("status")).toHaveTextContent(/^Viva Wallet: €30\.00 in all is set aside for goals\.$/);
    await pick(dialog, "Trip", "Alpha");
    // 500 − 25,90 − 100 = 374,10, for 490.
    expect(within(dialog).getByRole("status")).toHaveTextContent("Alpha: €490.00 in all is set aside for goals, but it shows €374.10.");
  });

  it("the write refused: the card stays, with its readings, and the dialog with its answers", async () => {
    placed.answer = () => Promise.reject(new Error("refused"));
    const page = open();
    const dialog = await ask("Cash");
    await pick(dialog, "Trip", "Alpha");
    await pick(dialog, "Boat", "Alpha");
    await press("Delete", dialog);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Account “Cash” wasn't deleted. Check your connection and try again."));
    expect(page.accounts()).toEqual(ACCOUNTS);
    expect(page.checkIns()).toEqual([FIRST, SECOND]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole("radio", { checked: true })).toHaveLength(2);
    expect(within(dialog).getByRole("button", { name: "Delete" })).toBeEnabled();
  });

  it("until the answer comes the card is there, and nothing can be pressed twice", async () => {
    let answer = () => {};
    placed.answer = () => new Promise<void>((resolve) => (answer = resolve));
    const page = open();
    const dialog = await ask("Cash");
    await pick(dialog, "Trip", "I don't have it");
    await pick(dialog, "Boat", "Alpha");
    await press("Delete", dialog);
    expect(await within(dialog).findByRole("button", { name: "Deleting..." })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(page.accounts()).toHaveLength(2);
    await act(async () => answer());
    await waitFor(() => expect(page.accounts()).toHaveLength(1));
    expect(placed.calls).toHaveLength(1);
  });

  it("the main card, with one goal: only the place left and «I don't have it»", async () => {
    store.transactions = RECORDS;
    open();
    const dialog = await ask("Alpha", "Where is the goal's money now?");
    expect(dialog).toHaveTextContent("Trip€450.00");
    expect(within(dialog).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Cash", "I don't have it"]);
  });

  it("the last one there is: nowhere else to name, so it says the goals keep the money and asks nothing", async () => {
    store.transactions = RECORDS;
    const page = open({ accounts: [ACCOUNTS[0]] });
    const dialog = await ask("Alpha", /It keeps €450\.00 for goals/);
    expect(within(dialog).queryByRole("radio")).toBeNull();
    await press("Delete", dialog);
    expect(page.accounts()).toEqual([]);
    expect(placed.calls).toEqual([]);
  });

  it("six cards with long names: every one is offered by its whole name", async () => {
    const names = Array.from({ length: 6 }, (_, i) => `National Bank of Greece, joint household account ${i + 1}`);
    open({ accounts: [...ACCOUNTS, ...names.map((name, i): MoneyAccount => ({ id: `long${i}`, name, kind: "bank" }))] });
    const dialog = await ask("Cash");
    expect(within(within(dialog).getByRole("radiogroup", { name: "Boat" })).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Alpha", ...names, "I don't have it"]);
  });

  it("only an ended goal's record there: deleted as any other card", async () => {
    store.transactions = [tx("Old", 5, new Date(2026, 11, 1), { ...goalMoney, goalId: "x", accountId: "cash" })];
    const page = open();
    await press("Edit");
    await press("Delete Cash");
    const dialog = screen.getByRole("dialog");
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Delete" })).toBeEnabled());
    expect(within(dialog).queryByRole("radio")).toBeNull();
    await press("Delete", dialog);
    expect(page.accounts()).toHaveLength(1);
    expect(placed.calls).toEqual([]);
  });
});

// The page holds what it read; the account has moved on since. What is saved is worked out on the account's copy.
describe("the phone has written since this page read the account", () => {
  // At 9:00 it read Alpha at 814,10 (874,10 expected: 60,00 went unwritten), and Cash as expected.
  const PHONE: BalanceCheckIn = { id: "phone", at: new Date(2027, 0, 5, 9).toISOString(), amounts: { alpha: 814.1, cash: 176.5 } };
  const theirs = ({ accounts = ACCOUNTS, checkIns = [FIRST, SECOND, PHONE] } = {}) => (store.user = { workspace: { [ACCOUNTS_KEY]: accounts, [CHECK_INS_KEY]: checkIns } });
  const saved = async <T,>(key: string) => {
    const calls = () => vi.mocked(saveWorkspaceValue).mock.calls.filter(([, k]) => k === key);
    await waitFor(() => expect(calls().length).toBeGreaterThan(0), { timeout: 3000 });
    expect(calls()).toHaveLength(1);
    return calls()[0][2] as T;
  };
  beforeEach(() => vi.mocked(saveWorkspaceValue).mockClear());

  it("a card added here: the others join at what the phone read, 60 less than this page expected", async () => {
    const page = open();
    await press(/a bank or cash/);
    theirs();
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "Revolut");
    await press(/^Next/, dialog);
    await userEvent.type(within(dialog).getByLabelText("Holds now"), "200,25");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Debit/ }));
    await press(/^Next/, dialog);
    await press("Save", dialog);
    expect(line("Banks & cash")).toBe("€1250.85");

    const [, , phone, joined, ...more] = await saved<BalanceCheckIn[]>(CHECK_INS_KEY);
    const [, , added] = await saved<MoneyAccount[]>(ACCOUNTS_KEY);
    expect([phone, more]).toEqual([PHONE, []]);
    expect(joined.amounts).toEqual({ alpha: 814.1, cash: 176.5, [added.id]: 200.25 });
    // On screen too: 1.250,85 less the 60,00. The phone's reading found them, this one nothing.
    await waitFor(() => expect(line("Banks & cash")).toBe("€1190.85"));
    expect(814.1 + 176.5 + 200.25).toBeCloseTo(1250.85 - 60, 10);
    expect(history().slice(0, 2)).toEqual(["€1190.85Tue 5 Jannew: Revolut", "€990.60Tue 5 Jan€60.00 without a record"]);
    expect(page.checkIns()).toHaveLength(4);
  });

  it("a reading taken here goes beside the phone's", async () => {
    open();
    await press("Update balances");
    theirs();
    await press("Save", screen.getByRole("dialog"));
    const list = await saved<BalanceCheckIn[]>(CHECK_INS_KEY);
    expect(list.slice(0, 3)).toEqual([FIRST, SECOND, PHONE]);
    expect(list.slice(3).map((c) => c.amounts)).toEqual([{ alpha: 874.1, cash: 176.5 }]);
  });

  it("an update opened here after the phone's shows what the phone read, says so, and saves that", async () => {
    const page = open();
    theirs();
    await press("Update balances");
    const dialog = screen.getByRole("dialog");
    await waitFor(() => expect(within(dialog).getByRole("textbox", { name: /Alpha/ })).toHaveValue("814.10"));
    expect(within(dialog).getByRole("status")).toHaveTextContent("Just updated, it was €874.10");
    expect(within(dialog).getByRole("textbox", { name: /Cash/ })).toHaveValue("176.50");
    await press("Save", dialog);
    // 814,10 + 176,50, and nothing went missing since the phone read them.
    expect(line("Banks & cash")).toBe("€990.60");
    expect(page.checkIns().map((c) => c.amounts.alpha)).toEqual([900, 1000, 814.1, 814.1]);
    expect(history()[0]).toContain("✓ all written down");
  });

  it("a card added here after the phone wrote an expense: the others join without that money", async () => {
    // 30,00 out of Alpha on the phone, not here yet: 874,10 − 30 = 844,10.
    const page = open();
    refreshed.answer = () => (store.transactions = [...RECORDS, tx("Pharmacy", 30, new Date(2027, 0, 5, 10))]);
    await press(/a bank or cash/);
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "Revolut");
    await press(/^Next/, dialog);
    await userEvent.type(within(dialog).getByLabelText("Holds now"), "200,25");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Debit/ }));
    await press(/^Next/, dialog);
    await press("Save", dialog);
    expect(page.checkIns()[2].amounts).toMatchObject({ alpha: 844.1, cash: 176.5 });
    // 1.050,60 − 30 + 200,25.
    expect(line("Banks & cash")).toBe("€1220.85");
  });

  it("a figure corrected here: the phone's reading stays, and a card it deleted does not come back in it", async () => {
    open();
    theirs({ accounts: [ACCOUNTS[0]], checkIns: [{ ...FIRST, amounts: { alpha: 900 } }, { ...SECOND, amounts: { alpha: 1000 } }, { ...PHONE, amounts: { alpha: 814.1 } }] });
    await press("Correct this update");
    const dialog = screen.getByRole("dialog");
    await retype(within(dialog).getByLabelText(/^Alpha/), "1042,40");
    await press("Save", dialog);
    expect((await saved<BalanceCheckIn[]>(CHECK_INS_KEY)).map((c) => c.amounts)).toEqual([{ alpha: 900 }, { alpha: 1042.4 }, { alpha: 814.1 }]);
  });

  it("«that's right» here, and the last reading undone here, leave the phone's alone", async () => {
    const view = open();
    theirs();
    await press("That's right, keep it");
    expect(await saved<BalanceCheckIn[]>(CHECK_INS_KEY)).toEqual([FIRST, { ...SECOND, acceptedGap: -42.4 }, PHONE]);
    view.unmount();

    vi.mocked(saveWorkspaceValue).mockClear();
    open();
    theirs();
    await press("Undo the last one");
    await press("Remove it");
    expect(await saved<BalanceCheckIn[]>(CHECK_INS_KEY)).toEqual([FIRST, PHONE]);
  });

  it("a card renamed or deleted here: the one the phone added stays, and so do its figures", async () => {
    const extra: MoneyAccount = { id: "phone card", name: "Phone card", kind: "bank", main: false };
    const withExtra: BalanceCheckIn = { ...PHONE, amounts: { ...PHONE.amounts, "phone card": 500 } };
    const theirsToo = () => theirs({ accounts: [...ACCOUNTS, extra], checkIns: [FIRST, SECOND, withExtra] });
    const view = open();
    theirsToo();
    await userEvent.click(card("Cash"));
    await press("Delete", screen.getByRole("dialog"));
    await press("Delete", await screen.findByRole("dialog"));
    expect(await saved<MoneyAccount[]>(ACCOUNTS_KEY)).toEqual([ACCOUNTS[0], extra]);
    expect((await saved<BalanceCheckIn[]>(CHECK_INS_KEY)).map((c) => c.amounts)).toEqual([{ alpha: 900 }, { alpha: 1000 }, { alpha: 814.1, "phone card": 500 }]);
    view.unmount();

    vi.mocked(saveWorkspaceValue).mockClear();
    open();
    theirsToo();
    await userEvent.click(card("Cash"));
    await press("Edit", screen.getByRole("dialog"));
    const dialog = await screen.findByRole("dialog");
    await retype(within(dialog).getByLabelText("Name"), "Wallet");
    await press(/^Next/, dialog);
    await press(/^Next/, dialog);
    await press("Save", dialog);
    expect((await saved<MoneyAccount[]>(ACCOUNTS_KEY)).map((a) => a.name)).toEqual(["Alpha", "Wallet", "Phone card"]);
  });

  it("the first setup done here after the phone did its own: both are there, with one main card", async () => {
    open({ accounts: [], checkIns: [] });
    theirs();
    await userEvent.type(screen.getAllByLabelText("Name")[0], "Beta");
    const [bank, cash] = screen.getAllByLabelText("Holds now");
    await userEvent.type(bank, "300");
    await userEvent.type(cash, "20");
    await press("Save");
    const accounts = await saved<MoneyAccount[]>(ACCOUNTS_KEY);
    expect(accounts.map((a) => [a.name, !!a.main])).toEqual([["Alpha", true], ["Cash", false], ["Beta", false], ["Cash", false]]);
    const last = (await saved<BalanceCheckIn[]>(CHECK_INS_KEY)).at(-1)!;
    expect(last.amounts).toEqual({ alpha: 814.1, cash: 176.5, [accounts[2].id]: 300, [accounts[3].id]: 20 });
  });
});

describe("the first visit", () => {
  it("half filled, a refresh waits: cards from the phone would take the form's place", async () => {
    open({ accounts: [], checkIns: [] });
    const inUse = () => document.querySelector("[data-form-in-use]") !== null;
    expect(inUse()).toBe(false);
    await userEvent.type(screen.getAllByLabelText("Holds now")[0], "3");
    expect(inUse()).toBe(true);
    await userEvent.type(screen.getAllByLabelText("Name")[0], "Alpha");
    await userEvent.type(screen.getAllByLabelText("Holds now")[1], "0");
    await press("Save");
    expect(inUse()).toBe(false);
  });

  it("saves the filled rows only, the bank first in line for old records", async () => {
    const page = open({ accounts: [], checkIns: [] });
    const [bank, cash] = screen.getAllByLabelText("Holds now");
    await userEvent.type(cash, "1.250,50");
    await press("Another account");
    await userEvent.type(screen.getAllByLabelText("Name")[0], " Alpha ");
    await userEvent.type(bank, "300");
    await press("Save");

    const [alpha, wallet] = page.accounts();
    expect(page.accounts()).toHaveLength(2);
    expect(alpha).toMatchObject({ name: "Alpha", kind: "bank", main: true });
    expect(wallet).toMatchObject({ name: "Cash", kind: "cash", main: false });
    expect(page.checkIns().map((c) => c.amounts)).toEqual([{ [alpha.id]: 300, [wallet.id]: 1250.5 }]);
    expect(line("Banks & cash")).toBe("€1550.50");
  });

  it("a row with a name and no amount is not saved", async () => {
    const page = open({ accounts: [], checkIns: [] });
    await userEvent.type(screen.getAllByLabelText("Name")[0], "Alpha");
    await press("Save");
    expect(page.accounts()).toEqual([]);
    expect(screen.getAllByLabelText("Holds now")[0]).toHaveClass("is-invalid");
    expect(screen.getByText("Enter a name and an amount on every line you use.")).toBeInTheDocument();
    // Still pressable, to say it again; filled in, it saves.
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    await userEvent.type(screen.getAllByLabelText("Holds now")[0], "300");
    await userEvent.type(screen.getAllByLabelText("Holds now")[1], "0");
    expect(screen.queryByText("Enter a name and an amount on every line you use.")).toBeNull();
    await press("Save");
    expect(page.accounts()).toHaveLength(2);
  });
});

describe("while nothing has come yet", () => {
  const setup = () => screen.queryByText("Where is your money?");

  it("the skeleton, then one quiet line — never the first visit's form, which would write over the cards", async () => {
    vi.useFakeTimers();
    store.user = undefined;
    store.transactions = undefined;
    open();
    expect(document.querySelector("[aria-busy]")).toBeInTheDocument();
    expect(setup()).toBeNull();
    expect(screen.getByRole("button", { name: "New account" })).toBeDisabled();
    await act(async () => void vi.advanceTimersByTime(8_000));
    expect(document.querySelector("[aria-busy]")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Your records will appear here as soon as they arrive.");
    expect(setup()).toBeNull();
    expect(screen.getByRole("button", { name: "New account" })).toBeDisabled();
  });
});
