import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { onSaved } from "../../../shared/feedback/saveFeedback";
import type { Bill, BillPayment, Debt, InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { expectNoErrors } from "../../../test/noEarlyErrors";
import { computeBillStatus } from "../../bills/billsUtils";
import { computeDebtStatus } from "../../debts/debtsUtils";
import type { GoalEndRecords } from "../goalEnd";
import type { Place } from "../goalElsewhere";
import { GoalEndModal } from "./GoalEndModal";
import { PLACE_ICONS } from "./GoalMove";
import { useMoveMoney } from "./useMoveMoney";

// «Πού πάνε;»: the list of places, what is asked for each, what its check says and what is sent. The figures themselves
// are `goalElsewhere.test.ts`.

const sent = vi.hoisted(() => vi.fn());
const lists = vi.hoisted(() => ({ transactions: [] as unknown[], debts: [] as unknown[], bills: [] as unknown[], goals: [] as unknown[], loading: false }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("../useInvestments", async (original) => ({
  ...(await original<typeof import("../useInvestments")>()),
  useGoalMoney: () => ({ mutateAsync: vi.fn() }),
  useUpdateGoal: () => ({ mutateAsync: vi.fn() }),
  useAllContributions: () => ({ data: [], isLoading: false }),
  useInvestmentGoals: () => ({ data: lists.goals, isLoading: false }),
}));
vi.mock("../useGoalLoans", () => ({ useGoalLoans: () => ({ debts: [], loading: false }) }));
vi.mock("../../debts/useDebts", async (original) => ({ ...(await original<typeof import("../../debts/useDebts")>()), useDebts: () => ({ data: lists.debts, isLoading: lists.loading }) }));
vi.mock("../../bills/useBills", async (original) => ({ ...(await original<typeof import("../../bills/useBills")>()), useBills: () => ({ data: lists.bills, isLoading: false }) }));
vi.mock("../../../shared/utils/saveWithoutWaiting", () => ({ saveWithoutWaiting: async (_m: unknown, vars: unknown) => void sent(vars) }));
vi.mock("react-toastify", () => ({ toast: toasts }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("../../accounts/useMoneyAccounts", () => {
  const accounts = [
    { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
    { id: "revolut", name: "Revolut", kind: "bank" },
  ];
  const latest = { at: new Date(2026, 9, 14), checkIn: { id: "c", at: new Date(2026, 9, 14).toISOString(), amounts: { eurobank: 2000, revolut: 900 } } };
  return { useMoneyAccounts: () => ({ accounts, latest, transactions: lists.transactions, isLoading: false }), useAccountList: () => accounts };
});
vi.mock("../../transactions/hooks/useRecordLocks", () => ({ useRecordLocks: () => () => ({}) }));
vi.mock("../../transactions/hooks/useTransactions", async (original) => ({ ...(await original<typeof import("../../transactions/hooks/useTransactions")>()), useCategories: () => ({ data: [] }), useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }) }));

const day = new Date(2026, 9, 15, 10);
const mirror = (id: string, goalId: string, amount: number, accountId: string, heldBy?: string) =>
  ({ id, userId: "u", type: "investment", amount, categoryId: "", description: goalId, date: day, createdAt: day, updatedAt: day, isInvestmentTransaction: true, isGoalTransaction: true, goalId, goalName: goalId, contributionType: "deposit", accountId, heldBy }) as Transaction;
const goal = (id: string, more: Partial<InvestmentGoalWithStats> = {}) =>
  ({ id, name: id, userId: "u", icon: "✈️", goalType: "targeted", targetPeriod: "custom", targetAmount: 700, totalSaved: 700, isCompleted: true, isActive: true, ...more }) as InvestmentGoalWithStats;
const trip = goal("Trip");
const debt = (id: string, amount: number, more: Partial<Debt> = {}) => computeDebtStatus({ id, userId: "u", person: id, direction: "owed_by_me", amount, date: day, createdAt: day, updatedAt: day, ...more } as Debt, []);
// Due today, whatever the day: a fixed one would be late for the rest of its month.
const bill = (id: string, amount: number, more: Partial<Bill> = {}) =>
  computeBillStatus({ id, userId: "u", name: id, amount, categoryId: "home", frequency: "monthly", dueDay: new Date().getDate(), isActive: true, createdAt: new Date(), updatedAt: new Date(), ...more } as Bill, [] as BillPayment[]);

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  sent.mockClear();
  toasts.success.mockClear();
  lists.loading = false;
  // All of the trip in Revolut, unless a test says otherwise.
  lists.transactions = [mirror("m1", "Trip", 700, "revolut")];
  lists.debts = [debt("Nikos", 500), debt("Bank", 3000, { label: "Car loan", person: "Piraeus" })];
  lists.bills = [bill("Power", 240), bill("Water", 50, { isVariableAmount: true }), bill("Insurance", 900)];
  lists.goals = [trip, goal("Car", { totalSaved: 100, targetAmount: 600, remaining: 500, isCompleted: false }), goal("Fund", { goalType: "open_ended", totalSaved: 1450, targetAmount: undefined, isCompleted: false })];
});

const press = (name: RegExp | string) => userEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.getByRole("dialog");
const toList = async () => {
  await userEvent.click(screen.getByRole("radio", { name: /It goes somewhere else/ }));
  await press(/Next/);
};
/** The step the rail is on. */
const at = () => document.querySelector("[aria-current=step]")?.textContent;
const openList = async () => {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <GoalEndModal goal={trip} onClose={onClose} />
    </MemoryRouter>,
  );
  await toList();
  return onClose;
};
const written = () => (sent.mock.calls[0][0] as { goalId: string; records: GoalEndRecords }).records;

describe("«Where does it go?»", () => {
  it("one list of every place, each with what it says of itself; back returns to the question", async () => {
    await openList();
    for (const [group, tiles] of Object.entries({
      Debts: [/Nikos.*€500\.00 left/, /Car loan.*Piraeus · €3000\.00 left/],
      "Bills coming up": [/Power.*€240\.00 · due/, /Water/, /Insurance/],
      "Other goals": [/Car.*€500\.00 missing/],
      Investments: [/Fund.*You have put in €1450\.00/],
    })) {
      const buttons = within(screen.getByRole("group", { name: group })).getAllByRole("button");
      expect(buttons).toHaveLength(tiles.length);
      tiles.forEach((words) => expect(buttons.some((b) => words.test(b.textContent ?? ""))).toBe(true));
    }
    expectNoErrors(dialog());
    await press(/Back/);
    expect(screen.getByText("What happens with the money?")).toBeInTheDocument();
    expect(sent).not.toHaveBeenCalled();
  });

  it("nowhere to go says so; still loading does not", async () => {
    lists.debts = lists.bills = [];
    lists.goals = [trip];
    lists.loading = true;
    await openList();
    expect(dialog()).not.toHaveTextContent("You have no debt");
    await press(/Back/);
    lists.loading = false;
    await toList();
    expect(dialog()).toHaveTextContent("You have no debt, bill, other goal or investment");
  });
});

describe("its check", () => {
  it("a debt, all of the money in one card: nothing to ask, the check at once, and Save sends it once", async () => {
    const onClose = await openList();
    await press(/Nikos/);
    for (const words of ["From the goal “Trip”", "Left over, back to available€200.00", "From the goal€700.00", "Owed now€500.00", "It is not spending"]) expect(dialog()).toHaveTextContent(words);
    // 900 − 500 on Revolut; 2.900 − 700 = 2.200 free before, 2.400 after.
    expect(dialog()).toHaveTextContent("€900.00 → €400.00");
    expect(dialog()).toHaveTextContent("€2200.00 → €2400.00");
    expect(at()).toContain("Check");
    await press("Save");
    expect(sent).toHaveBeenCalledOnce();
    expect(written().ended).toMatchObject({ how: "moved", saved: 700, to: { kind: "debt", id: "Nikos", amount: 500 } });
    expect(written().debtPayments).toMatchObject([{ data: { debtId: "Nikos", amount: 500, accountId: "revolut" } }]);
    expect(toasts.success).toHaveBeenCalledWith("€500.00 went to “Nikos”");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("money in two places: asks which card, unanswered, and goes no further without one", async () => {
    lists.transactions = [mirror("m1", "Trip", 500, "eurobank", "Athanasia"), mirror("m2", "Trip", 200, "revolut")];
    await openList();
    await press(/Nikos/);
    expect(dialog()).toHaveTextContent("Where does it leave from?");
    expectNoErrors(dialog());
    await press(/Next/);
    expect(dialog()).toHaveTextContent("Where does it leave from?");
    await userEvent.click(screen.getByRole("button", { name: /Eurobank/ }));
    await press(/Next/);
    // Her 500 comes back to the card it left and pays the debt: Eurobank stays at 1.500.
    expect(dialog()).toHaveTextContent("Athanasia gives €500.00 back to Eurobank.");
    await press("Save");
    expect(written().debtPayments![0].data.accountId).toBe("eurobank");
  });

  it("a bill whose amount changes asks what it came to", async () => {
    await openList();
    await press(/Water/);
    const price = screen.getByLabelText(/How much did it come to/);
    expect(price).toHaveValue("50");
    await userEvent.clear(price);
    await press(/Next/);
    expect(sent).not.toHaveBeenCalled();
    expect(price).toBeInTheDocument();
    await userEvent.type(price, "63.2");
    await press(/Next/);
    expect(dialog()).toHaveTextContent("“Water” is marked as paid, €63.20.");
    await press("Save");
    expect(written().billPayments).toMatchObject([{ data: { billId: "Water", amount: 63.2 } }]);
  });

  it("a bill dearer than the goal says what you add, and a card that has not got it is refused", async () => {
    await openList();
    await press(/Insurance/);
    expect(dialog()).toHaveTextContent("The goal pays €700.00 and the other €200.00 comes out of available.");
    lists.bills = [bill("Insurance", 3000)];
    await press(/Back/);
    expect(at()).toContain("Details");
    await press(/Insurance/);
    await userEvent.click(screen.getByRole("button", { name: /Eurobank/ }));
    await press(/Next/);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });

  it("another goal: no card is asked or changes, and the other hears of it", async () => {
    const heard = vi.fn();
    const stop = onSaved("investmentGoals", heard);
    await openList();
    await press(/Car.*missing/);
    expect(dialog()).toHaveTextContent("It is neither income nor spending. No card changes.");
    expect(dialog()).toHaveTextContent("€100.00 → €600.00");
    await press("Save");
    stop();
    expect(written().ended.to).toMatchObject({ kind: "goal", id: "Car", amount: 500 });
    expect(heard.mock.calls.flat()).toContain("Car");
  });

  it("an investment takes all of it", async () => {
    await openList();
    await press(/Fund/);
    expect(dialog()).toHaveTextContent("€1450.00 → €2150.00");
    expect(dialog()).not.toHaveTextContent("Left over");
    await press("Save");
    expect(written().ended.to).toMatchObject({ kind: "invest", id: "Fund", amount: 700 });
  });
});

describe("what is left over when it is done", () => {
  it("can go elsewhere too, from the same list; back returns to the account", async () => {
    lists.transactions = [...lists.transactions, { ...mirror("w", "Trip", 200, "revolut"), contributionType: "withdrawal", paidExpenseId: "h" } as Transaction];
    render(
      <MemoryRouter>
        <GoalEndModal goal={goal("Trip", { totalSaved: 500, spentSoFar: 200 })} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    await toList();
    expect(screen.getByRole("group", { name: "Debts" })).toBeInTheDocument();
    await press(/Back/);
    expect(dialog()).toHaveTextContent("What happens with the €500.00?");
    await toList();
    await press(/Nikos/);
    // The rail's own way back, from the check to the list.
    await press(/Details/);
    expect(screen.getByRole("group", { name: "Debts" })).toBeInTheDocument();
    await press(/Nikos/);
    await press("Save");
    expect(written().ended).toMatchObject({ how: "moved", saved: 500, to: { amount: 500 } });
  });
});

describe("what it does to the cards and to what is available", () => {
  const nikos = (): Place => ({ kind: "debt", id: "Nikos", name: "Nikos", debt: lists.debts[0] as Extract<Place, { kind: "debt" }>["debt"] });
  const moving = (place: Place) => renderHook(() => useMoveMoney(trip, place)).result;

  it("only what really leaves the card is checked: money someone gives back to it does not", () => {
    lists.transactions = [mirror("m1", "Trip", 700, "eurobank", "Athanasia")];
    const result = moving(nikos());
    expect([result.current.cardMissing, result.current.ready]).toEqual([true, false]);
    act(() => result.current.setAccount("eurobank"));
    // 2.000 − 700 = 1.300 now; her 700 comes back and 500 leaves: 1.500. Nothing was set aside there.
    expect([result.current.before.eurobank, result.current.after.eurobank]).toEqual([1300, 1500]);
    expect(result.current.spendable).toEqual({ before: 2200, after: 2400 });
    expect(result.current.ready).toBe(true);
  });

  it("each kind of place has its own icon", () => {
    expect(new Set(Object.values(PLACE_ICONS)).size).toBe(4);
  });
});
