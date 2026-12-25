import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { GoalSpentFields } from "./GoalSpentFields";
import { ME, useGoalSpent } from "./useGoalSpent";

// The same answers on a goal that closes and on one that goes on. The trip of
// 700: 500 with Athanasia from Eurobank, 200 in Revolut. Pounds are shown, two
// to a euro, and euros are kept.

vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `£${(n * 2).toFixed(2)}`, convert: (n: number) => n * 2, convertToBase: (n: number) => n / 2, baseCurrency: "EUR", displayCurrency: "GBP" }),
}));
const store = vi.hoisted(() => ({ transactions: [] as unknown[], payees: vi.fn(() => ({ payees: [] })) }));
vi.mock("../../accounts/useMoneyAccounts", () => {
  const accounts = [
    { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
    { id: "revolut", name: "Revolut", kind: "bank" },
  ];
  return { useMoneyAccounts: () => ({ accounts, latest: undefined, transactions: store.transactions, isLoading: false }), useAccountList: () => accounts };
});
vi.mock("../../accounts/useSpendCheck", () => ({ useSpendCheck: () => ({ kind: "ok", blocked: false }) }));
vi.mock("../../transactions/hooks/useRecordLocks", () => ({ useRecordLocks: () => () => ({}) }));
vi.mock("../../transactions/hooks/usePayees", () => ({ usePayees: store.payees }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [{ id: "travel", name: "Travel", type: "expense", icon: "✈️", isDefault: true, userId: null }] }), useCreateCategoryScope: () => ({ mutate: vi.fn() }) }));
vi.mock("../../../firebase/firestore", () => ({ newDocId: () => `id-${Math.random()}` }));

const day = new Date(2026, 9, 15, 10);
const base = { userId: "u", date: day, createdAt: day, updatedAt: day };
const mirror = (id: string, amount: number, accountId: string, heldBy?: string) =>
  ({ ...base, id, type: "investment", amount, categoryId: "", description: "Trip", isInvestmentTransaction: true, isGoalTransaction: true, goalId: "trip", goalName: "Trip", contributionType: "deposit", accountId, heldBy }) as Transaction;
const paid = (id: string, amount: number, accountId: string) => ({ ...base, id, type: "expense", amount, categoryId: "travel", description: id, accountId }) as Transaction;
const trip = { id: "trip", name: "Trip", goalType: "targeted", targetPeriod: "custom", targetAmount: 700, totalSaved: 700, isCompleted: true, isActive: true, categoryId: "travel" } as InvestmentGoalWithStats;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  store.payees.mockClear();
  store.transactions = [mirror("m1", 500, "eurobank", "Athanasia"), mirror("m2", 200, "revolut"), paid("Ferry", 80, "eurobank"), paid("Hotel", 300, "revolut")];
});

const mount = (goesOn: boolean) => renderHook(() => useGoalSpent(trip, { goesOn }), { wrapper: MemoryRouter }).result;
type Hook = ReturnType<typeof mount>;
/** Answered as a new expense of £`price`. */
const answer = (hook: Hook, price: string, more: (spent: Hook["current"]) => void = () => {}) =>
  act(() => {
    hook.current.setWritten(false);
    hook.current.setPrice(price);
    hook.current.setAccount("revolut");
    more(hook.current);
  });

describe("a new expense", () => {
  it("closing: what she held had left already, so 600 takes only 100 from the card", () => {
    const hook = mount(false);
    answer(hook, "1200");
    expect([hook.current.total, hook.current.fromCard, hook.current.asksPayer, hook.current.canSave]).toEqual([600, 100, false, true]);
    expect(hook.current.closeRecords().ended).toMatchObject({ saved: 700, spent: 600 });
  });

  it("going on: all of it is whoever's paid it", () => {
    const hook = mount(true);
    answer(hook, "300", (spent) => spent.setWhat("Museum"));
    expect([hook.current.asksPayer, hook.current.asksCard, hook.current.canSave]).toEqual([true, false, false]);
    act(() => hook.current.setPayer(ME));
    expect([hook.current.asksCard, hook.current.fromCard, hook.current.canSave]).toEqual([true, 150, true]);
    act(() => hook.current.setPayer("Athanasia"));
    expect([hook.current.asksCard, hook.current.fromCard, hook.current.canSave]).toEqual([false, 0, true]);
    // £300 is 150 of hers.
    expect(hook.current.payRecords().contributions.map((c) => [c.data.heldBy, c.data.amount])).toEqual([["Athanasia", 150]]);
  });

  it("up to what they hold, £1000, and not a cent more", () => {
    const hook = mount(true);
    answer(hook, "1000", (spent) => (spent.setWhat("Museum"), spent.setPayer("Athanasia")));
    expect(hook.current.canSave).toBe(true);
    act(() => hook.current.setPrice("1000.02"));
    expect([hook.current.canSave, hook.current.priceError]).toEqual([false, { key: "goalEnd.moreThanHeld", amount: 500 }]);
  });

  it.each(["", "0", "-5", "20000002"])("an amount of «%s» is refused", (price) => {
    const hook = mount(false);
    answer(hook, price);
    expect([hook.current.canSave, !!hook.current.priceError]).toEqual([false, true]);
  });
});

describe("expenses already written", () => {
  const pick = (hook: Hook, ...ids: string[]) => act(() => (hook.current.setWritten(true), hook.current.setPicked(ids)));

  it("whose money paid is asked, closing, only for the ones on another card than hers; going on, for all", () => {
    const [closing, goingOn] = [mount(false), mount(true)];
    for (const hook of [closing, goingOn]) pick(hook, "Ferry", "Hotel");
    expect(closing.current.asked.map((tx) => tx.id)).toEqual(["Hotel"]);
    expect(goingOn.current.asked.map((tx) => tx.id).sort()).toEqual(["Ferry", "Hotel"]);
    act(() => goingOn.current.setByHolder({ Ferry: true }));
    expect(goingOn.current.canSave).toBe(false);
    act(() => goingOn.current.setByHolder({ Ferry: true, Hotel: false }));
    expect(goingOn.current.canSave).toBe(true);
    expect(goingOn.current.heldLines()).toEqual([{ key: "heldPaid", who: "Athanasia", card: "Eurobank", amount: 80 }]);
    // The hotel, 300: the 200 kept in Revolut; the ferry 80 of hers.
    expect(goingOn.current.payRecords().ties.map((tie) => [tie.id, tie.fromGoalAmount]).sort()).toEqual([["Ferry", 80], ["Hotel", 200]]);
  });
});

describe("its fields", () => {
  const Fields = ({ goesOn }: { goesOn: boolean }) => {
    const spent = useGoalSpent(trip, { goesOn });
    return (
      <>
        <button onClick={() => spent.setWritten(false)}>new</button>
        <GoalSpentFields spent={spent} onLeave={() => {}} />
      </>
    );
  };

  it.each([
    [false, 0],
    [true, 1],
  ])("the saved names are read only when what it was for is asked (goes on: %s)", (goesOn, asked) => {
    render(<Fields goesOn={goesOn} />, { wrapper: MemoryRouter });
    expect(store.payees).not.toHaveBeenCalled();
    act(() => screen.getByRole("button", { name: "new" }).click());
    expect(screen.queryAllByText("What was it for?")).toHaveLength(asked);
    expect(store.payees.mock.calls.length > 0).toBe(asked > 0);
  });
});

describe("money someone holds that left a card since deleted", () => {
  it("is not the main card's: an expense there asks who paid it, and the card says it was deleted", () => {
    store.transactions = [mirror("m1", 500, "gone", "Athanasia"), mirror("m2", 200, "revolut"), paid("Ferry", 80, "eurobank")];
    const hook = mount(false);
    act(() => {
      hook.current.setWritten(true);
      hook.current.setPicked(["Ferry"]);
    });
    expect(hook.current.asked.map((tx) => tx.id)).toEqual(["Ferry"]);
    expect([hook.current.cardName("gone"), hook.current.cardName(undefined), hook.current.cardName("revolut")]).toEqual(["Deleted card", "Eurobank", "Revolut"]);
  });
});
