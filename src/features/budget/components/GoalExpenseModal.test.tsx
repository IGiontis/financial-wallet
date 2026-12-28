import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { GoalExpenseModal } from "./GoalExpenseModal";
import type { GoalMoneyRecords } from "../goalEnd";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { expectNoErrors } from "../../../test/noEarlyErrors";

// «+ Expense» on a goal that filled. The trip of 700: 500 handed to Athanasia from Eurobank, 200 kept in Revolut.
// The money itself is `goalEnd.edges.test.ts`; here, what is asked, what it says it will do, and what is sent.

const sent = vi.hoisted(() => ({ write: vi.fn(), toast: vi.fn() }));
vi.mock("../useInvestments", async (original) => ({ ...(await original<typeof import("../useInvestments")>()), useGoalMoney: () => ({}), useUpdateGoal: () => ({}) }));
vi.mock("../../../shared/utils/saveWithoutWaiting", () => ({ saveWithoutWaiting: async (_m: unknown, vars: unknown) => void sent.write(vars) }));
vi.mock("react-toastify", () => ({ toast: { success: sent.toast, error: vi.fn() } }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
const store = vi.hoisted(() => ({ transactions: [] as unknown[], isLoading: false }));
vi.mock("../../accounts/useMoneyAccounts", () => {
  const accounts = [
    { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
    { id: "revolut", name: "Revolut", kind: "bank" },
  ];
  const latest = { at: new Date(2026, 9, 14), checkIn: { id: "c", at: new Date(2026, 9, 14).toISOString(), amounts: { eurobank: 2000, revolut: 900 } } };
  return { useMoneyAccounts: () => ({ accounts, latest, transactions: store.transactions, isLoading: store.isLoading }), useAccountList: () => accounts };
});
vi.mock("../../transactions/hooks/useRecordLocks", () => ({ useRecordLocks: () => () => ({}) }));
vi.mock("../../transactions/hooks/usePayees", () => ({ usePayees: () => ({ payees: ["Booking"], isReady: true }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({
  useCategories: () => ({ data: [{ id: "travel", name: "Travel", type: "expense", icon: "✈️", isDefault: true, userId: null }] }),
  useCreateCategoryScope: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

const day = new Date(2026, 9, 15, 10);
const mirror = (id: string, amount: number, accountId: string, heldBy?: string) =>
  ({ id, userId: "u", type: "investment", amount, categoryId: "", description: "Trip", date: day, createdAt: day, updatedAt: day, isInvestmentTransaction: true, isGoalTransaction: true, goalId: "trip", goalName: "Trip", contributionType: "deposit", accountId, heldBy }) as Transaction;
const paid = (id: string, amount: number, accountId = "revolut") => ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, date: day, createdAt: day, updatedAt: day, accountId }) as Transaction;
const trip = { id: "trip", name: "Trip", icon: "✈️", goalType: "targeted", targetPeriod: "custom", targetAmount: 700, totalSaved: 700, isCompleted: true, isActive: true, categoryId: "travel" } as InvestmentGoalWithStats;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  sent.write.mockClear();
  sent.toast.mockClear();
  store.isLoading = false;
  store.transactions = [mirror("m1", 500, "eurobank", "Athanasia"), mirror("m2", 200, "revolut")];
});

function open(goal = trip) {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <GoalExpenseModal goal={goal} onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
}
const press = (name: RegExp | string) => userEvent.click(screen.getByRole("button", { name }));
const next = () => press(/^Next/);
const back = () => press(/Back/);
const records = () => (sent.write.mock.calls[0][0] as { goalId: string; records: GoalMoneyRecords }).records;
const written = (name: RegExp) => userEvent.click(within(screen.getByRole("radiogroup", { name: /already in Transactions/ })).getByRole("radio", { name }));
const says = () => screen.getByRole("status");
const what = (text: string) => fireEvent.change(screen.getByPlaceholderText(i18n.t("goalEnd.whatForExample")), { target: { value: text } });
const price = async (text: string) => {
  const field = screen.getByLabelText(/How much did you pay/);
  await userEvent.clear(field);
  await userEvent.type(field, text);
};
const who = (name: RegExp) => userEvent.click(within(screen.getByRole("radiogroup", { name: "Who paid?" })).getByRole("radio", { name }));

describe("a new expense out of the goal", () => {
  it("pressed with nothing answered, says everything that is missing — and only then", async () => {
    open();
    expect(screen.getByRole("dialog")).toHaveTextContent("€700.00 left");
    expectNoErrors(screen.getByRole("dialog"));
    await next();
    expect(screen.getByText("Pick Yes or No")).toBeInTheDocument();
    await written(/^No/);
    expectNoErrors(screen.getByRole("dialog"));
    await next();
    for (const missing of ["Write what it was for", "Pick who paid", "Write how much you paid"]) expect(screen.getByText(missing)).toBeInTheDocument();
    expect(sent.write).not.toHaveBeenCalled();
    // Closing a goal offers all that was saved; one payment does not.
    expect(screen.queryByRole("button", { name: /What I saved/ })).toBeNull();
  });

  it("I paid by card: what the goal pays, what it keeps, and the rest as my own", async () => {
    const onClose = open();
    await written(/^No/);
    what("Hostel");
    await who(/^Me/);
    await press(/Revolut/);
    await price("120,50");
    await next();
    // 700 − 120,50 = 579,50
    expect(says()).toHaveTextContent("The goal pays €120.50 and keeps €579.50. €120.50 leaves Revolut.");
    // It adds up line by line too, and nothing is written yet.
    const sum = screen.getByRole("group", { name: "Goal “Trip”" });
    expect(sum).toHaveTextContent("It has€700.00It pays−€120.50Left in the goal€579.50");
    expect(sent.write).not.toHaveBeenCalled();
    await back();
    await price("250");
    await next();
    // Revolut kept 200 of it; Athanasia's 500 are not touched.
    expect(says()).toHaveTextContent("The goal pays €200.00 and keeps €500.00. The other €50.00 is your own expense, outside the goal. €250.00 leaves Revolut.");
    expect(screen.getByRole("group", { name: "Goal “Trip”" })).toHaveTextContent("It has€700.00It pays−€200.00Left in the goal€500.00Your own money, outside the goal€50.00");
    await press("Save");
    expect(records().transactions.filter((r) => r.data.type === "expense").map((r) => r.data)).toMatchObject([{ description: "Hostel", amount: 250, accountId: "revolut", categoryId: "travel", fromGoalId: "trip", fromGoalAmount: 200 }]);
    expect("ended" in records()).toBe(false);
    expect(sent.toast).toHaveBeenCalledWith("Expense of €250.00 recorded for “Trip”");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("who holds the money paid: no card is asked, and never more than they hold", async () => {
    open();
    await written(/^No/);
    what("Museum");
    await who(/Athanasia.*Out of the €500\.00 they hold/);
    expect(screen.queryByText("What did you pay with?")).toBeNull();
    await price("500,01");
    await next();
    expect(screen.getByText("They hold €500.00: write up to that")).toBeInTheDocument();
    expect(sent.write).not.toHaveBeenCalled();
    await price("80");
    await next();
    expect(says()).toHaveTextContent("The goal pays €80.00 and keeps €620.00. No card changes: the money had already left.");
    await press("Save");
    expect(records().transactions.map((r) => [r.data.type, r.data.amount, r.data.heldBy, r.data.accountId])).toEqual([["investment", 80, "Athanasia", "eurobank"], ["expense", 80, undefined, "eurobank"]]);
  });

  it("nobody holds any of it: who paid is not asked", async () => {
    store.transactions = [mirror("m2", 700, "revolut")];
    open();
    await written(/^No/);
    expect(screen.queryByText("Who paid?")).toBeNull();
    expect(screen.getByText("What did you pay with?")).toBeInTheDocument();
  });

  it("a card that does not have it refuses, as everywhere", async () => {
    store.transactions = [mirror("m2", 700, "revolut")];
    open();
    await written(/^No/);
    what("Yacht");
    await press(/Revolut/);
    await price("5000");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: /^Next/ })).toBeDisabled();
  });
});

describe("one already recorded", () => {
  it("asks whose money paid it even on the holder's own card: who still holds what depends on it", async () => {
    store.transactions = [...store.transactions, paid("Hotel", 300, "eurobank")];
    open();
    await written(/^Yes/);
    await next();
    expect(screen.getByText("Pick at least one expense")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Hotel/ }));
    const asks = screen.getByRole("radiogroup", { name: /“Hotel”, €300\.00: was it paid with the money Athanasia held/ });
    await next();
    expect(screen.queryByRole("status")).toBeNull();
    expect(sent.write).not.toHaveBeenCalled();

    await userEvent.click(within(asks).getByRole("radio", { name: "No, from Eurobank" }));
    await next();
    // Only the 200 kept can have paid it; hers stay with her.
    expect(says()).toHaveTextContent("The goal pays €200.00 and keeps €500.00. The other €100.00 is your own expense");
    expect(says()).not.toHaveTextContent("Athanasia");
    await back();
    await userEvent.click(within(screen.getByRole("radiogroup", { name: /was it paid with the money Athanasia held/ })).getByRole("radio", { name: "Yes" }));
    await next();
    expect(says()).toHaveTextContent("The goal pays €300.00 and keeps €400.00. The €300.00 that Athanasia held is not counted a second time on Eurobank.");
    await press("Save");
    expect(records().ties).toEqual([{ id: "Hotel", fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 300 }]);
    expect(records().transactions.some((r) => r.data.type === "expense")).toBe(false);
  });

  it("the goal has nothing left: it says it pays none, and still ties it", async () => {
    store.transactions = [paid("Taxi", 12)];
    open({ ...trip, totalSaved: 0, spentSoFar: 700 });
    await written(/^Yes/);
    await userEvent.click(screen.getByRole("checkbox", { name: /Taxi/ }));
    await next();
    expect(says()).toHaveTextContent("The goal pays none of it and keeps €0.00. The other €12.00 is your own expense, outside the goal.");
    await press("Save");
    expect(records()).toMatchObject({ contributions: [], transactions: [], ties: [{ id: "Taxi", fromGoalAmount: 0 }] });
  });
});

it("nothing is asked, or saved, before the account's records are in", () => {
  store.isLoading = true;
  open();
  expect(screen.queryByRole("radiogroup")).toBeNull();
  expect(screen.getByRole("button", { name: /^Next/ })).toBeDisabled();
});
