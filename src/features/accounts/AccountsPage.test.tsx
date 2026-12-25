import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { AccountsPage } from "./AccountsPage";
import { ACCOUNTS_KEY, CHECK_INS_KEY, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";
import { workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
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
}));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../firebase/firestore", () => ({
  // No user set: the account never answers.
  getUser: () => (store.user ? Promise.resolve(store.user) : new Promise(() => {})),
  saveWorkspaceValue: vi.fn(async () => {}),
}));
vi.mock("../transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: store.transactions, isLoading: store.transactions === undefined }),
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
  if (store.user) client.setQueryData(workspaceKeys.all("u1"), { [ACCOUNTS_KEY]: accounts, [CHECK_INS_KEY]: checkIns });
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
/** The big figure at the top. */
const total = () => document.querySelector("[class*=_total_]")?.textContent;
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
  store.user = { workspace: {} };
  store.transactions = RECORDS;
});
afterEach(() => vi.useRealTimers());

describe("the figures", () => {
  it("the total is the last reading and what was written since, and the cards add up to it", () => {
    open();
    // 1.080 − 25,90 − 3,50; the transfer and the goal's money are still in there.
    expect(1080 - 25.9 - 3.5).toBeCloseTo(1050.6, 10);
    expect(total()).toBe("€1050.60");
    expect(card("Alpha")).toHaveTextContent("€874.10");
    expect(card("Cash")).toHaveTextContent("€176.50");
    expect(874.1 + 176.5).toBeCloseTo(1050.6, 10);
    // The transfer is one thing that happened: supermarket, transfer, goal, coffee.
    expect(screen.getByText("From the update on Wed 30 Dec, plus 4 records since")).toBeInTheDocument();
  });

  it("money set aside in goals is in the banks and not to spend", () => {
    open();
    expect(line("Banks & cash")).toBe("€1050.60");
    expect(line("Of which set aside in goals")).toBe("−€450.00");
    // From the reading's own free money: (1.080 − 300) − 25,90 − 150 − 3,50, as 1.050,60 − 450.
    expect(780 - 25.9 - 150 - 3.5).toBeCloseTo(1050.6 - 450, 10);
    expect(line("Available to spend")).toBe("€600.60");
  });

  it("no goal money: no sum, there is nothing to take off", () => {
    store.transactions = RECORDS.filter((r) => !r.isGoalTransaction);
    open();
    expect(total()).toBe("€1050.60");
    expect(screen.queryByText("Available to spend")).toBeNull();
  });

  it("nothing written since: the total is as read", () => {
    store.transactions = [];
    open();
    expect(total()).toBe("€1080.00");
    expect(screen.getByText("As read on Wed 30 Dec")).toBeInTheDocument();
    expect(screen.getByText("Nothing written down since")).toBeInTheDocument();
  });

  it("a card no reading has read says so, and adds nothing to the total", () => {
    open({ accounts: [...ACCOUNTS, { id: "rev", name: "Revolut", kind: "bank" }] });
    expect(card("Revolut")).toHaveTextContent("not read yet");
    expect(card("Alpha")).toHaveTextContent("estimate");
    expect(total()).toBe("€1050.60");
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
    expect(total()).toBe("€1050.60");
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
    expect(total()).toBe("€1093.00");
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
    expect(page.checkIns()).toHaveLength(2);
    await press("Remove it");
    expect(page.checkIns()).toEqual([FIRST]);
    // 960 + 162,40 − 25,90 − 3,50.
    expect(total()).toBe("€1093.00");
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
    expect(total()).toBe("€1050.60");
    expect(history()[0]).toContain("✓ all written down");
  });

  it("a new card joins with what it holds, and is not money found", async () => {
    const page = open();
    await press(/a bank or cash/);
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "Revolut");
    await press(/^Next/, dialog);
    await userEvent.type(within(dialog).getByLabelText("Holds now"), "200,25");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^No/ }));
    await press(/^Next/, dialog);
    await press("Save", dialog);

    const added = page.accounts()[2];
    expect(added).toMatchObject({ name: "Revolut", kind: "bank", main: false, belowZero: false });
    expect(page.checkIns()[2].amounts).toEqual({ alpha: 874.1, cash: 176.5, [added.id]: 200.25 });
    // 1.050,60 + 200,25.
    expect(total()).toBe("€1250.85");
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
    expect(total()).toBe("€874.10");
    // 450 of it in the goal.
    expect(line(/Of which set aside/)).toBe("−€450.00");
    expect(screen.getByText("€424.10")).toBeInTheDocument();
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
    const page = open();
    await press("Edit");
    await press("Delete Alpha");
    await press("Delete", screen.getByRole("dialog"));
    expect(page.accounts()).toEqual([{ ...ACCOUNTS[1], main: true }]);
    // Cash keeps its own 80 + 100 − 3,50: nothing of Alpha's comes to it.
    expect(card("Cash")).toHaveTextContent("€176.50");
    expect(total()).toBe("€176.50");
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

describe("the first visit", () => {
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
    expect(total()).toBe("€1550.50");
  });

  it("a row with a name and no amount is not saved", async () => {
    const page = open({ accounts: [], checkIns: [] });
    await userEvent.type(screen.getAllByLabelText("Name")[0], "Alpha");
    await press("Save");
    expect(page.accounts()).toEqual([]);
    expect(screen.getAllByLabelText("Holds now")[0]).toHaveClass("is-invalid");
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
