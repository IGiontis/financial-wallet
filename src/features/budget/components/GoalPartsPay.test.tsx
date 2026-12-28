import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import type { GoalMoneyRecords } from "../goalEnd";
import { GoalPartsPay } from "./GoalPartsPay";
import { GoalPartsSheet } from "./GoalPartsSheet";

// The trip of 1.200, all in Revolut. The ship, 120–160, was paid whole (138); of the food, 200–440, 90 so far;
// the rooms, 600–760, not yet. 1.200 − 138 − 90 = 972 left, for up to 760 + 350 = 1.110.

const sent = vi.hoisted(() => ({ write: vi.fn(), toast: vi.fn() }));
vi.mock("../useInvestments", () => ({ useGoalMoney: () => ({}), useUpdateGoal: () => ({}), useContributions: () => ({ data: [] }) }));
vi.mock("../../../shared/utils/saveWithoutWaiting", () => ({ saveWithoutWaiting: async (_m: unknown, vars: unknown) => void sent.write(vars) }));
vi.mock("react-toastify", () => ({ toast: { success: sent.toast, error: vi.fn() } }));
const money = (n: number) => `€${n.toFixed(2)}`;
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
const store = vi.hoisted(() => ({ transactions: [] as unknown[] }));
vi.mock("../../accounts/useMoneyAccounts", () => {
  const accounts = [
    { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
    { id: "revolut", name: "Revolut", kind: "bank" },
  ];
  const latest = { at: new Date(2026, 9, 14), checkIn: { id: "c", at: new Date(2026, 9, 14).toISOString(), amounts: { eurobank: 2000, revolut: 1500 } } };
  return { useMoneyAccounts: () => ({ accounts, latest, transactions: store.transactions, isLoading: false }), useAccountList: () => accounts };
});
const debts = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock("../useGoalLoans", () => ({ useGoalLoans: () => ({ debts: debts.data, loading: false }) }));
vi.mock("../../transactions/hooks/useRecordLocks", () => ({ useRecordLocks: () => () => ({}) }));
vi.mock("../../transactions/hooks/usePayees", () => ({ usePayees: () => ({ payees: [] }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: store.transactions }),
  useCategories: () => ({ data: [{ id: "travel", name: "Travel", type: "expense", icon: "✈️", isDefault: true, userId: null }] }),
  useCreateCategoryScope: () => ({ mutate: vi.fn() }),
  useUpdateTransaction: () => ({}),
  useDeleteTransaction: () => ({}),
}));

const day = new Date(2026, 9, 15, 10);
const base = { userId: "u", date: day, createdAt: day, updatedAt: day, accountId: "revolut" };
const mirror = (id: string, amount: number, contributionType: "deposit" | "withdrawal", paidExpenseId?: string) =>
  ({ ...base, id, type: "investment", amount, categoryId: "", description: "Trip", isInvestmentTransaction: true, isGoalTransaction: true, goalId: "trip", goalName: "Trip", contributionType, paidExpenseId }) as Transaction;
const expense = (id: string, amount: number, more: Partial<Transaction> = {}) => ({ ...base, id, type: "expense", amount, categoryId: "travel", description: id, ...more }) as Transaction;
const paid = (id: string, amount: number, goalPartId?: string) => [mirror(`w-${id}`, amount, "withdrawal", id), expense(id, amount, { fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: amount, goalPartId })];

const PARTS = [
  { id: "ship", label: "Ship", min: 120, max: 160, done: true },
  { id: "rooms", label: "Rooms", min: 600, max: 760 },
  { id: "food", label: "Food", min: 200, max: 440 },
];
const trip = { id: "trip", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 1200, totalSaved: 972, spentSoFar: 228, isCompleted: true, isActive: true, categoryId: "travel", parts: PARTS } as unknown as InvestmentGoalWithStats;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  sent.write.mockClear();
  sent.toast.mockClear();
  debts.data = [];
  store.transactions = [mirror("d", 1200, "deposit"), ...paid("ferry", 138, "ship"), ...paid("tavern", 90, "food")];
});

const open = (goal = trip, pays = true) =>
  render(
    <MemoryRouter>
      <GoalPartsSheet goal={goal} saved={goal.isCompleted ? 1200 : 800} pays={pays} formatCurrency={money} onClose={() => {}} />
    </MemoryRouter>,
  );
const row = (name: string) => screen.getByText(name).closest("li")!;
const tick = (name: string) => screen.getByRole("button", { name: `Paid: ${name}` });
const press = (name: RegExp | string) => userEvent.click(screen.getByRole("button", { name }));
const price = () => screen.getByRole("textbox", { name: /How much did you pay/ });
/** The form of a part, from its first question: a new expense, or one from the list. */
const answer = (question: RegExp, name: RegExp) => userEvent.click(within(screen.getByRole("radiogroup", { name: question })).getByRole("radio", { name }));
const fresh = () => answer(/already in Transactions/, /^No/);
const fromList = () => answer(/already in Transactions/, /^Yes/);
const all = (yes: boolean) => answer(/Is this all of it/, yes ? /^Yes/ : /^No/);
const save = async () => {
  await press(/^Next/);
  await press("Save");
};
const written = () => (sent.write.mock.calls[0][0] as { records: GoalMoneyRecords }).records;
const stands = () => screen.getAllByRole("status").at(-1)!;

describe("a goal still filling, with money that can pay something", () => {
  // 800 of 1.200 put together, the ferry's 138 and a tavern's 90 paid: 572 in it.
  const filling = { ...trip, totalSaved: 572, remaining: 400, isCompleted: false } as InvestmentGoalWithStats;

  it("opens on what is being saved; «Paying» shows what was paid and takes a payment", async () => {
    open(filling);
    expect(screen.getByText("In the goal").parentElement).toHaveTextContent("€800.00 / €1360.00");
    expect(screen.queryByRole("button", { name: "Paid: Rooms" })).toBeNull();
    await press("Paying");
    expect(row("Ship")).toHaveTextContent("€138.00as you planned");
    // 1.360 up to, less the ferry's 160 and the 90 of the food: 1.110. 1.110 − 572 = 538.
    expect(stands()).toHaveTextContent("€572.00 left in the goal. For what is not paid yet you expect up to €1110.00: €538.00 short.");
    await userEvent.click(tick("Rooms"));
    await fresh();
    await press(/^Revolut/);
    await userEvent.type(price(), "180");
    await all(false);
    await save();
    expect(written().transactions.filter((r) => r.data.type === "expense").map((r) => r.data)).toMatchObject([{ amount: 180, goalPartId: "rooms", fromGoalAmount: 180 }]);
  });

  it("«Cancel» on a payment comes back to the parts, still on «Paying»", async () => {
    open(filling);
    await press("Paying");
    await userEvent.click(tick("Rooms"));
    expect(screen.queryByRole("button", { name: "Paying" })).toBeNull();
    await press("Cancel");
    expect(tick("Rooms")).toBeInTheDocument();
    expect(sent.write).not.toHaveBeenCalled();
  });

  it("with nothing to pay from, only what is being saved", () => {
    open(filling, false);
    expect(screen.queryByRole("button", { name: "Paying" })).toBeNull();
  });
});

describe("a goal's parts while its money is spent", () => {
  it("says of each what it was thought to cost and what was paid, and whether the rest is enough", () => {
    open();
    expect(row("Ship")).toHaveTextContent("from €120.00 to €160.00€138.00as you planned");
    expect(row("Rooms")).toHaveTextContent("–not paid");
    expect(row("Food")).toHaveTextContent("€90.00so far");
    expect(["Ship", "Rooms", "Food"].map((n) => tick(n).getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    expect(stands()).toHaveTextContent("€972.00 left in the goal. For what is not paid yet you expect up to €1110.00: €138.00 short.");
  });

  it("a tap asks how much; paid whole writes the expense and the ✓ together", async () => {
    open();
    await userEvent.click(tick("Rooms"));
    await fresh();
    expect(price()).toHaveAttribute("aria-invalid", "false");
    await press(/^Next/);
    expect(price()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Pick Yes or No")).toBeInTheDocument();
    await press(/^Revolut/);
    await userEvent.type(price(), "640,50");
    await all(true);
    await press(/^Next/);
    expect(sent.write).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("All paidRooms");
    expect(screen.getByRole("group", { name: "Goal “Trip”" })).toHaveTextContent("It has€972.00It pays−€640.50Left in the goal€331.50");
    await press("Save");
    expect(written().transactions.filter((r) => r.data.type === "expense").map((r) => r.data)).toMatchObject([{ description: "Rooms", amount: 640.5, accountId: "revolut", goalPartId: "rooms", fromGoalId: "trip", fromGoalAmount: 640.5 }]);
    expect(written().contributions.map((c) => c.data.amount)).toEqual([640.5]);
    expect(written().parts?.map((p) => !!p.done)).toEqual([true, true, false]);
    expect(sent.toast).toHaveBeenCalledWith("«Rooms» is paid");
    // The question is over.
    expect(screen.queryByRole("textbox", { name: /How much did you pay/ })).toBeNull();
  });

  it("paid in part: the expense alone, no ✓", async () => {
    open();
    await userEvent.click(tick("Rooms"));
    await fresh();
    await press(/^Revolut/);
    await userEvent.type(price(), "200");
    await all(false);
    await save();
    expect(written().parts).toBeUndefined();
    expect(written().transactions.some((r) => r.data.goalPartId === "rooms")).toBe(true);
    expect(sent.toast).toHaveBeenCalledWith("Expense of €200.00 recorded for “Rooms”");
  });

  it("nothing more to give: only the ✓ — and a ✓ pressed again asks before it goes", async () => {
    open();
    await userEvent.click(tick("Food"));
    expect(screen.getByRole("dialog")).toHaveTextContent("You have already paid €90.00.");
    await press("That was all, put the ✓");
    await userEvent.click(tick("Ship"));
    expect(screen.getByRole("dialog")).toHaveTextContent("All paid: €138.00");
    expect(sent.write).toHaveBeenCalledTimes(1);
    await press(/I will pay more for it/);
    const parts = sent.write.mock.calls.map(([vars]) => (vars as { data: { parts: { id: string; done?: boolean }[] } }).data.parts.filter((p) => p.done).map((p) => p.id));
    expect(parts).toEqual([["ship", "food"], []]);
  });

  it("written already as the goal's: it is picked, and no money moves", async () => {
    store.transactions = [expense("coffee", 3), ...store.transactions, ...paid("hostel", 100)];
    open({ ...trip, totalSaved: 872, spentSoFar: 328 } as InvestmentGoalWithStats);
    expect(screen.getByText("Other expenses of the goal").parentElement).toHaveTextContent("€100.00");
    await userEvent.click(tick("Rooms"));
    await fromList();
    // The goal's own come first, with the part of those that have one.
    expect(screen.getAllByRole("checkbox").map((c) => c.textContent)).toEqual([expect.stringContaining("hostel"), expect.stringMatching(/ferry.*in “Ship”/), expect.stringMatching(/tavern.*in “Food”/), expect.stringContaining("coffee")]);
    await userEvent.click(screen.getByRole("checkbox", { name: /hostel/ }));
    await all(false);
    await press(/^Next/);
    expect(screen.getByText(/The €100.00 already counted in the goal/)).toBeInTheDocument();
    // No sum of the goal's money: none of it moves.
    expect(screen.queryByRole("group", { name: "Goal “Trip”" })).toBeNull();
    await press("Save");
    expect([written().contributions, written().transactions]).toEqual([[], []]);
    expect(written().ties).toEqual([{ id: "hostel", goalPartId: "rooms" }]);
  });

  it("what someone else paid: apart until its part is said, then in it — and no money of mine moves", async () => {
    // Nikos paid 160 of the 1.200 for the rooms: 1.040 were mine, 812 left after the ferry and the tavern.
    const goal = { ...trip, totalSaved: 972, totalCovered: 160, spentSoFar: 228, covered: [{ person: "Nikos", amount: 160, debtIds: ["d1"] }] } as unknown as InvestmentGoalWithStats;
    debts.data = [{ id: "d1", person: "Nikos", direction: "owed_by_me", label: "Trip", amount: 160, date: day, payments: [], paid: 0, remaining: 160, coveredExpenseId: "nikos" }];
    store.transactions = [mirror("d", 1040, "deposit"), ...paid("ferry", 138, "ship"), ...paid("tavern", 90, "food"), expense("nikos", 160)];
    const view = open(goal);
    expect(screen.getByText("Paid by others, for no part yet").parentElement).toHaveTextContent("€160.00");
    expect(stands()).toHaveTextContent("€812.00 left in the goal");
    // 60 of it paid back since: those are mine, 100 are still his.
    view.unmount();
    debts.data = [{ ...(debts.data[0] as object), paid: 60, remaining: 100 }];
    const again = open(goal);
    expect(screen.getByText("You paid back a loan for it, for no part yet").parentElement).toHaveTextContent("€60.00");
    expect(screen.getByText("Paid by others, for no part yet").parentElement).toHaveTextContent("€100.00");
    await userEvent.click(tick("Rooms"));
    await fromList();
    await userEvent.click(screen.getByRole("checkbox", { name: /nikos/ }));
    await all(false);
    await save();
    expect(written()).toEqual({ contributions: [], transactions: [], ties: [{ id: "nikos", goalPartId: "rooms" }] });
    again.unmount();
    store.transactions = store.transactions.map((tx) => ((tx as Transaction).id === "nikos" ? { ...(tx as Transaction), goalPartId: "rooms" } : tx));
    open(goal);
    expect(row("Rooms")).toHaveTextContent("€160.00so far");
    expect(screen.queryByText(/for no part yet/)).toBeNull();
    // Up to 760 − 160 for the rooms and 440 − 90 for the food.
    expect(stands()).toHaveTextContent("you expect up to €950.00: €138.00 short");
  });

  it("all paid: what is left over, or what it cost above what was saved", () => {
    const all = PARTS.map((p) => ({ ...p, done: true }));
    store.transactions = [mirror("d", 1200, "deposit"), ...paid("ferry", 138, "ship"), ...paid("hotel", 780, "rooms"), ...paid("tavern", 190, "food")];
    const view = open({ ...trip, parts: all, totalSaved: 92, spentSoFar: 1108 } as InvestmentGoalWithStats);
    expect(row("Rooms")).toHaveTextContent("€20.00 over");
    expect(row("Food")).toHaveTextContent("€10.00 less");
    expect(stands()).toHaveTextContent("All paid. €92.00 left over.");
    view.unmount();
    store.transactions = [...store.transactions, expense("taxi", 40, { fromGoalId: "trip", fromGoalAmount: 0, goalPartId: "food" })];
    open({ ...trip, parts: all, totalSaved: 0, spentSoFar: 1108 } as InvestmentGoalWithStats);
    expect(stands()).toHaveTextContent("All paid, €40.00 more than you collected.");
  });

  it("all paid, a part of it by someone else: their money is not said to be over what was saved", () => {
    const all = PARTS.map((p) => ({ ...p, done: true }));
    debts.data = [{ id: "d1", person: "Nikos", direction: "owed_by_me", label: "Trip", amount: 160, date: day, payments: [], paid: 0, remaining: 160, coveredExpenseId: "nikos" }];
    store.transactions = [mirror("d", 1040, "deposit"), ...paid("ferry", 160, "ship"), ...paid("hotel", 600, "rooms"), ...paid("tavern", 280, "food"), expense("nikos", 160, { goalPartId: "rooms" })];
    open({ ...trip, parts: all, totalSaved: 160, totalCovered: 160, spentSoFar: 1040, covered: [{ person: "Nikos", amount: 160, debtIds: ["d1"] }] } as unknown as InvestmentGoalWithStats);
    expect(row("Rooms")).toHaveTextContent("€760.00as you planned");
    expect(stands()).toHaveTextContent("All paid, exactly what you collected.");
  });

  it("closed: what was paid is there to read, nothing to press", () => {
    const ended = { how: "spent", on: "2026-10-20", saved: 972, spent: 0, contributionIds: [], transactionIds: [] };
    const closed = { ...trip, totalSaved: 0, ended } as unknown as InvestmentGoalWithStats;
    const view = open(closed, false);
    expect(row("Ship")).toHaveTextContent("€138.00");
    expect(within(screen.getByRole("list", { name: "The parts" })).queryAllByRole("button")).toEqual([]);
    view.unmount();
    // The same on its own, without the window: no line about what is left either.
    render(<GoalPartsPay goal={closed} formatCurrency={money} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(within(screen.getByRole("list", { name: "The parts" })).queryAllByRole("button")).toEqual([]);
  });
});
