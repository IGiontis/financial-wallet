import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { GoalEndModal } from "./GoalEndModal";
import { PUT_ASIDE } from "../goalCategory";
import type { GoalEndRecords } from "../goalEnd";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { expectNoErrors } from "../../../test/noEarlyErrors";

// The trip of 700: 500 handed to Athanasia from Eurobank, 200 kept in Revolut. The figures themselves are
// `goalEnd.test.ts`; here, what is asked, what it says, and what is sent.

const sent = vi.hoisted(() => ({ end: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("../useInvestments", async (original) => ({
  ...(await original<typeof import("../useInvestments")>()),
  useGoalMoney: () => ({ mutateAsync: (vars: unknown) => (sent.end(vars), new Promise(() => {})), mutate: sent.end }),
  useUpdateGoal: () => ({ mutateAsync: vi.fn(), mutate: vi.fn() }),
  useAllContributions: () => ({ data: store.contributions, isLoading: false }),
}));
vi.mock("../../../shared/utils/saveWithoutWaiting", () => ({ saveWithoutWaiting: async (_m: unknown, vars: unknown) => void sent.end(vars) }));
vi.mock("react-toastify", () => ({ toast: toasts }));
vi.mock("../EditGoalModal", () => ({
  default: ({ startAt, onClose, onSubmit }: { startAt: string; onClose: () => void; onSubmit: (id: string, data: object) => void }) => (
    <>
      <p>edit opens on {startAt}</p>
      <button onClick={onClose}>cancel the edit</button>
      <button onClick={() => (onSubmit("trip", { targetAmount: 900 }), onClose())}>save the edit</button>
    </>
  ),
}));
vi.mock("../useGoalLoans", () => ({ useGoalLoans: () => ({ debts: store.debts, loading: false }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
const store = vi.hoisted(() => ({ transactions: [] as unknown[], contributions: [] as unknown[], debts: [] as unknown[] }));
vi.mock("../../accounts/useMoneyAccounts", () => {
  const accounts = [
    { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
    { id: "revolut", name: "Revolut", kind: "bank" },
  ];
  const latest = { at: new Date(2026, 9, 14), checkIn: { id: "c", at: new Date(2026, 9, 14).toISOString(), amounts: { eurobank: 2000, revolut: 900 } } };
  return { useMoneyAccounts: () => ({ accounts, latest, transactions: store.transactions, isLoading: false }), useAccountList: () => accounts };
});
vi.mock("../../transactions/hooks/useRecordLocks", () => ({ useRecordLocks: () => () => ({}) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({
  useCategories: () => ({ data: [{ id: "travel", name: "Travel", type: "expense", icon: "✈️", isDefault: true, userId: null }] }),
  useCreateCategoryScope: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

const day = new Date(2026, 9, 15, 10);
const mirror = (id: string, amount: number, accountId: string, heldBy?: string) =>
  ({ id, userId: "u", type: "investment", amount, categoryId: "", description: "Trip", date: day, createdAt: day, updatedAt: day, isInvestmentTransaction: true, isGoalTransaction: true, goalId: "trip", goalName: "Trip", contributionType: "deposit", accountId, heldBy }) as Transaction;
const paid = (id: string, amount: number) => ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, date: day, createdAt: day, updatedAt: day, accountId: "revolut" }) as Transaction;
const trip = (more: Partial<InvestmentGoalWithStats> = {}) =>
  ({ id: "trip", name: "Trip", icon: "✈️", goalType: "targeted", targetPeriod: "custom", targetAmount: 700, totalSaved: 700, isCompleted: true, isActive: true, categoryId: "travel", ...more }) as InvestmentGoalWithStats;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  sent.end.mockClear();
  toasts.success.mockClear();
  store.debts = [];
  store.transactions = [mirror("m1", 500, "eurobank", "Athanasia"), mirror("m2", 200, "revolut")];
});

function open(goal = trip(), justFilled = false) {
  const onClose = vi.fn();
  const shown = () => (
    <MemoryRouter>
      <GoalEndModal goal={goal} justFilled={justFilled} onClose={onClose} />
    </MemoryRouter>
  );
  const view = render(shown());
  redraw = () => view.rerender(shown());
  return onClose;
}
/** The same window over whatever `store` holds now: something changed on another device. */
let redraw = () => {};
const press = (name: RegExp | string) => userEvent.click(screen.getByRole("button", { name }));
const next = () => press(/Next/);
/** An answer of the first step, and on to what it needs. */
const answer = async (name: RegExp) => {
  await userEvent.click(screen.getByRole("radio", { name }));
  await next();
};
const check = () => document.querySelector("[data-form-check]") as HTMLElement;
/** The check's sum: each line's figure, and what they come to. */
const sum = () => [...within(check()).getByRole("group", { name: "The goal's money" }).querySelectorAll("[class*=line]")].map((row) => [...row.children].map((c) => c.textContent).join(": "));
const save = () => press("Save");
const saved = () => sent.end.mock.calls[0][0] as { goalId: string; records: GoalEndRecords };
const yesNo = (name: RegExp) => userEvent.click(within(screen.getByRole("radiogroup", { name: /already in Transactions/ })).getByRole("radio", { name }));

describe("a goal that filled", () => {
  it("asks in steps, with all it gathered and four answers, none picked; «Not yet» writes nothing", async () => {
    const onClose = open();
    expect(screen.getByRole("dialog")).toHaveTextContent("The goal is full");
    expect(screen.getByRole("dialog")).toHaveTextContent("You saved€700.00Still put aside€700.00");
    const answers = within(screen.getByRole("radiogroup", { name: /What happens with the money/ })).getAllByRole("radio");
    expect(answers).toHaveLength(4);
    expect(answers.filter((a) => a.getAttribute("aria-checked") === "true")).toEqual([]);
    expectNoErrors(screen.getByRole("dialog"));
    await next();
    expect(screen.getByText("Pick what happens with the money")).toBeInTheDocument();
    await press("Not yet");
    expect(onClose).toHaveBeenCalledOnce();
    expect(sent.end).not.toHaveBeenCalled();
  });

  it("not full yet: it does not offer to leave the money where it is", () => {
    open(trip({ isCompleted: false, targetAmount: 900 }));
    expect(screen.queryByText("It stays put aside")).toBeNull();
    expect(screen.getByRole("dialog")).toHaveTextContent("What became of the money?");
  });

  describe("a friend had paid 180 of it, 114 are the user's own", () => {
    const covered = () => trip({ totalSaved: 294, targetAmount: 294, totalCovered: 180, covered: [{ person: "Keki", amount: 180, debtIds: ["d"] }] });
    const debt = (paid: number, more = {}) => ({ id: "d", person: "Keki", amount: 180, paid, remaining: 180 - paid, isSettled: paid >= 180, ...more });
    const dialog = () => screen.getByRole("dialog");
    beforeEach(() => void (store.transactions = [mirror("m2", 114, "revolut")]));

    it("still owed: says who paid it", () => {
      store.debts = [debt(0)];
      open(covered());
      expect(dialog()).toHaveTextContent("You saved€114.00Paid for you: Keki€180.00Total€294.00Still put aside€114.00");
    });

    it("the loan paid back: it is the user's money, no one else is named", () => {
      store.debts = [debt(180)];
      open(covered());
      expect(dialog()).toHaveTextContent("You saved€114.00You paid back a loan for it, in full€180.00Total€294.00Still put aside€114.00");
      expect(dialog()).not.toHaveTextContent("Keki");
    });

    it("only the 114 are given back", async () => {
      store.debts = [debt(180)];
      open(covered());
      await answer(/Back to available/);
      expect(sum()).toEqual(["You had put aside: €114.00", "Back to available: €114.00"]);
      await save();
      expect(saved().records.ended).toMatchObject({ how: "back", saved: 114 });
    });
  });

  it("back from a later step asks again: nothing is picked, what was filled in stays", async () => {
    open();
    await answer(/I spent it/);
    await yesNo(/^No/);
    await userEvent.type(screen.getByLabelText(/How much did you pay/), "620");
    await press(/Back/);
    expect(screen.getAllByRole("radio").filter((a) => a.getAttribute("aria-checked") === "true")).toEqual([]);
    await answer(/I spent it/);
    expect(screen.getByLabelText(/How much did you pay/)).toHaveValue("620");
  });
});

describe("«I spent it»", () => {
  it("a new expense: says what leaves the card and what had left already, then sends it once", async () => {
    const onClose = open();
    await answer(/I spent it/);
    expect(screen.queryByLabelText(/How much did you pay/)).toBeNull();
    // Next with nothing answered says what is missing.
    await next();
    expect(screen.getByText("Pick Yes or No")).toBeInTheDocument();
    await yesNo(/^No/);
    expectNoErrors(screen.getByRole("dialog"));
    await next();
    expect(screen.getByText("Write how much you paid")).toBeInTheDocument();
    expect(sent.end).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /Revolut/ }));
    await press("What I saved: €700.00");
    await next();
    expect(sum()).toEqual(["You had put aside: €700.00", "You spent: −€700.00", "Back to available: €0.00"]);
    for (const words of ["Revolut", "Travel"]) expect(check()).toHaveTextContent(words);
    // Hers is written on her card, the rest on Revolut.
    expect(screen.getByRole("status")).toHaveTextContent("2 expenses are recorded in Transactions, €700.00 together. The goal closes as “Done”.");
    expect(sent.end).not.toHaveBeenCalled();
    // 700 less the 500 Athanasia had.
    expect(screen.getByRole("status")).toHaveTextContent("€200.00 leaves Revolut. Another €500.00 had already left.");
    await save();
    expect(sent.end).toHaveBeenCalledOnce();
    expect(saved().goalId).toBe("trip");
    expect(saved().records.transactions.filter((r) => r.data.type === "expense").map((r) => [r.data.amount, r.data.accountId, r.data.categoryId])).toEqual([[500, "eurobank", "travel"], [200, "revolut", "travel"]]);
    expect(saved().records.ended).toMatchObject({ how: "spent", saved: 700, spent: 700 });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("less or more than was saved: says where the difference goes", async () => {
    open();
    await answer(/I spent it/);
    await yesNo(/^No/);
    await userEvent.click(screen.getByRole("button", { name: /Revolut/ }));
    await userEvent.type(screen.getByLabelText(/How much did you pay/), "620,50");
    await next();
    // 700 − 620,50.
    expect(sum()).toEqual(["You had put aside: €700.00", "You spent: −€620.50", "Back to available: €79.50"]);
    expect(screen.getByRole("status")).toHaveTextContent("The €79.50 left over goes back to available.");
    await press(/Back/);
    await userEvent.clear(screen.getByLabelText(/How much did you pay/));
    await userEvent.type(screen.getByLabelText(/How much did you pay/), "710");
    await next();
    // 700 + 10 − 710.
    expect(sum()).toEqual(["You had put aside: €700.00", "You add, outside the goal: €10.00", "You spent: −€710.00", "Back to available: €0.00"]);
    expect(screen.getByRole("status")).toHaveTextContent("The €10.00 above the goal comes out of available.");
  });

  it("already recorded: several can be picked, no new expense is written", async () => {
    store.transactions = [mirror("m2", 700, "revolut"), paid("Hotel", 400), paid("Flights", 250)];
    open();
    await answer(/I spent it/);
    await yesNo(/^Yes/);
    await next();
    expect(screen.getByText("Pick at least one expense")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Hotel/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Flights/ }));
    await next();
    expect(check()).toHaveTextContent("Hotel, Flights");
    expect(screen.getByRole("status")).not.toHaveTextContent("recorded in Transactions");
    expect(screen.getByRole("status")).toHaveTextContent("The goal paid €650.00.");
    expect(screen.getByRole("status")).toHaveTextContent("The €50.00 left over");
    await save();
    expect(saved().records.transactions.some((r) => r.data.type === "expense")).toBe(false);
    expect(saved().records.ties.map((tie) => [tie.id, tie.fromGoalAmount]).sort()).toEqual([["Flights", 250], ["Hotel", 400]]);
  });

  it("the expense is gone while its check is open: Save asks again and closes nothing", async () => {
    store.transactions = [mirror("m2", 700, "revolut"), paid("Hotel", 400)];
    const onClose = open();
    await answer(/I spent it/);
    await yesNo(/^Yes/);
    await userEvent.click(screen.getByRole("checkbox", { name: /Hotel/ }));
    await next();
    store.transactions = [mirror("m2", 700, "revolut")];
    redraw();
    await save();
    expect([sent.end.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 0]);
    expect(check()).toBeNull();
    expect(screen.getByRole("radiogroup", { name: /already in Transactions/ })).toBeInTheDocument();
  });

  it("already recorded on another card than the holder's: asks whose money paid it, says what each card does, and will not save unanswered", async () => {
    store.transactions = [...store.transactions, paid("Hotel", 700)];
    open();
    await answer(/I spent it/);
    await yesNo(/^Yes/);
    await userEvent.click(screen.getByRole("checkbox", { name: /Hotel/ }));
    const asks = () => screen.getByRole("radiogroup", { name: /“Hotel”, €700\.00: was it paid with the money Athanasia held/ });
    const says = () => screen.getByRole("status");
    await next();
    expect(sent.end).not.toHaveBeenCalled();
    expect(screen.getByText("Pick Yes or No")).toBeInTheDocument();

    await userEvent.click(within(asks()).getByRole("radio", { name: "No, from Revolut" }));
    await next();
    expect(says()).not.toHaveTextContent("No card changes");
    expect(says()).toHaveTextContent("The €500.00 that Athanasia held goes back on Eurobank.");
    await press(/Back/);
    await userEvent.click(within(asks()).getByRole("radio", { name: "Yes" }));
    await next();
    expect(says()).toHaveTextContent("The €500.00 that Athanasia held is not counted a second time on Revolut.");
    expect(says()).not.toHaveTextContent("Eurobank");
    await save();
    // Her 500 is made good on Revolut, where the hotel is; Revolut's own 200 was set aside.
    expect(saved().records.transactions.map((r) => [r.data.heldBy, r.data.accountId, r.data.amount])).toEqual([["Athanasia", "revolut", 500], [undefined, "revolut", 200]]);
  });

  it("already recorded on the holder's own card: nothing more to ask", async () => {
    store.transactions = [...store.transactions, { ...paid("Hotel", 700), accountId: "eurobank" }];
    open();
    await answer(/I spent it/);
    await yesNo(/^Yes/);
    await userEvent.click(screen.getByRole("checkbox", { name: /Hotel/ }));
    expect(screen.queryByRole("radiogroup", { name: /Athanasia held/ })).not.toBeInTheDocument();
    await next();
    expect(screen.getByRole("status")).toHaveTextContent("is not counted a second time on Eurobank");
    await save();
    expect(sent.end).toHaveBeenCalledTimes(1);
  });
});

describe("the other answers", () => {
  it("«Back to available» shows the figures first, and only then writes", async () => {
    open();
    await answer(/Back to available/);
    expect(screen.getByRole("status")).toHaveTextContent("€200.00 is in your bank and becomes available again. Athanasia gives €500.00 back to Eurobank. The goal stays among the completed ones as “Didn't happen”.");
    expect(sent.end).not.toHaveBeenCalled();
    await save();
    expect(saved().records.ended).toMatchObject({ how: "back", saved: 700, spent: 0 });
  });

  it("«It stays»: later closes with nothing written; saving more opens the goal's amount, and cancelled there the question is back", async () => {
    const onClose = open();
    await answer(/It stays put aside/);
    await press(/I'm saving more/);
    expect(await screen.findByText("edit opens on target")).toBeInTheDocument();
    await press("cancel the edit");
    expect(onClose).not.toHaveBeenCalled();
    expect(sent.end).not.toHaveBeenCalled();
    await press(/I'm saving more/);
    await press("save the edit");
    expect(sent.end).toHaveBeenCalledWith({ goalId: "trip", data: { targetAmount: 900 } });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("a goal spent from already", () => {
  // 200 of Revolut's went on a hotel of 230: 700 put together, 500 left, all with Athanasia.
  const out = { ...mirror("w", 200, "revolut"), contributionType: "withdrawal", paidExpenseId: "Hotel" } as Transaction;
  const hotel = { ...paid("Hotel", 230), fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 200 };
  const begun = (more: Partial<InvestmentGoalWithStats> = {}) => trip({ totalSaved: 500, spentSoFar: 200, ...more });
  beforeEach(() => {
    store.transactions = [...store.transactions, out, hotel];
  });

  it("opens on its account, and closing it gives back what is left", async () => {
    const onClose = open(begun());
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Is it over?");
    // 700 − 230 = 470 less; 30 of the hotel were the card's. What comes back is the 500 she holds.
    for (const words of ["You saved€700.00", "You spent, 1 expense€230.00", "Still put aside€500.00", "You spent less€470.00", "The goal did not pay €30.00", "What happens with the €500.00?"]) expect(dialog).toHaveTextContent(words);
    expectNoErrors(dialog);
    // Nothing is picked for the reader.
    await next();
    expect(dialog).toHaveTextContent("Pick what happens with the money");
    expect(sent.end).not.toHaveBeenCalled();
    await answer(/Back to available/);
    expect(dialog).toHaveTextContent("Athanasia gives €500.00 back to Eurobank. The goal closes as “Done”.");
    await save();
    const { records } = saved();
    expect(records.ended).toMatchObject({ how: "spent", saved: 500, spent: 0 });
    expect(records.transactions.map((r) => [r.data.type, r.data.amount, r.data.heldBy, r.data.accountId, r.data.paidExpenseId])).toEqual([["investment", 500, "Athanasia", "eurobank", undefined]]);
    expect(toasts.success).toHaveBeenCalledWith("“Trip” is closed");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("«Not yet» leaves it as it is", async () => {
    const onClose = open(begun());
    await press("Not yet");
    expect([onClose.mock.calls.length, sent.end.mock.calls.length]).toEqual([1, 0]);
  });

  it("nothing left in it: no money to give back, and it still closes", async () => {
    store.transactions = [mirror("m2", 200, "revolut"), out, hotel];
    open(begun({ targetAmount: 200, totalSaved: 0 }));
    expect(screen.getByRole("dialog")).toHaveTextContent("You spent more€30.00");
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/becomes available again|gives/);
    await press("Close it");
    expect(saved().records).toMatchObject({ contributions: [], transactions: [], ended: { how: "spent", saved: 0 } });
  });

  it("just filled, or not full: asks first; giving the rest back closes it as a trip that was made", async () => {
    open(begun(), true);
    expect(screen.getByText("What happens with the money?")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).not.toHaveTextContent("You spent less");
    await answer(/Back to available/);
    await save();
    expect(saved().records.ended.how).toBe("spent");
  });
});

describe("«It's a safety cushion»", () => {
  it("keeps the goal, for a time of need", async () => {
    const onClose = open();
    await answer(/It stays put aside/);
    await press(/It's a safety cushion/);
    expect(sent.end).toHaveBeenCalledWith({ goalId: "trip", data: { categoryId: PUT_ASIDE } });
    expect(toasts.success).toHaveBeenCalledWith("“Trip” stays for a time of need");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("not offered to one that is a cushion already", async () => {
    open(trip({ categoryId: PUT_ASIDE }));
    await answer(/It stays put aside/);
    expect(screen.queryByRole("button", { name: /safety cushion/ })).toBeNull();
  });
});

describe("«It didn't happen», once it had paid something", () => {
  const spentOne = { ...mirror("w", 180, "revolut"), contributionType: "withdrawal", paidExpenseId: "Hotel" } as Transaction;
  beforeEach(() => {
    store.transactions = [mirror("m2", 800, "revolut"), { ...paid("Hotel", 180), fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 180 }, spentOne];
    store.contributions = [{ id: "c", userId: "u", goalId: "trip", amount: 180, contributionType: "withdrawal", date: day, paidExpenseId: "Hotel" }];
  });
  const begun = (more: Partial<InvestmentGoalWithStats> = {}) => trip({ totalSaved: 620, spentSoFar: 180, targetAmount: 1200, isCompleted: false, ...more });

  it("is one of the answers, and asks before it closes", async () => {
    open(begun());
    await answer(/It didn't happen/);
    await next();
    expect(screen.getByText("Say whether you got it back")).toBeInTheDocument();
    expect(sent.end).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: /Yes, all of it/ }));
    await next();
    // 620 + 180.
    expect(sum()).toEqual(["You had put aside: €620.00", "You got back: €180.00", "Back to available: €800.00"]);
    await save();
    const { records } = saved();
    // 620 it kept and the 180 back: the whole 800 is free.
    expect(records.ended).toMatchObject({ how: "back", saved: 800, spent: 0 });
    expect(records.refund!.contributionChanges).toEqual([{ id: "c", data: { refundId: expect.any(String) } }]);
    expect(toasts.success).toHaveBeenCalledWith("€800.00 is available again");
  });

  it("a card had paid part of it: the check and the message say the same, all that comes back", async () => {
    // A hotel of 230, 180 from the goal and 50 from the card: 620 + 230.
    store.transactions = [mirror("m2", 800, "revolut"), { ...paid("Hotel", 230), fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 180 }, spentOne];
    open(begun());
    await answer(/It didn't happen/);
    await userEvent.click(screen.getByRole("radio", { name: /Yes, all of it/ }));
    await next();
    expect(sum()).toEqual(["You had put aside: €620.00", "You got back: €230.00", "Back to available: €850.00"]);
    // The day it came back is on the check, and leads back to its question.
    await userEvent.click(within(check()).getByRole("button", { name: /Money given back/ }));
    expect(screen.getByText("Did you get it back?")).toBeInTheDocument();
    await next();
    await save();
    expect(toasts.success).toHaveBeenCalledWith("€850.00 is available again");
    // The goal's own part: 620 and the 180 it had paid.
    expect(saved().records.ended.saved).toBe(800);
  });

  it("what it had paid is gone while its check is open: Save asks again", async () => {
    open(begun());
    await answer(/It didn't happen/);
    await userEvent.click(screen.getByRole("radio", { name: /Yes, all of it/ }));
    await next();
    store.transactions = [mirror("m2", 800, "revolut"), { ...paid("Hotel", 180), fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 180, amount: 0 }, spentOne];
    redraw();
    await save();
    expect(sent.end).not.toHaveBeenCalled();
    expect(screen.getByText("Did you get it back?")).toBeInTheDocument();
  });

  it("lost: closes with what it kept, and writes no refund", async () => {
    open(begun());
    await answer(/It didn't happen/);
    await userEvent.click(screen.getByRole("radio", { name: /No, it's lost/ }));
    await next();
    expect(sum()).toEqual(["You had put aside: €620.00", "Back to available: €620.00"]);
    await save();
    expect(saved().records.ended).toMatchObject({ how: "back", saved: 620 });
    expect(saved().records.refund).toBeUndefined();
  });

  it("full, it opens on its account, which leads there too; Back returns to it", async () => {
    open(begun({ targetAmount: 800, isCompleted: true }));
    await answer(/It didn't happen/);
    expect(screen.getByText("Did you get it back?")).toBeInTheDocument();
    await press(/Back/);
    expect(screen.getByRole("dialog")).toHaveTextContent("What happens with the €620.00?");
  });

  it("nothing left in it: a line under its account leads there", async () => {
    open(begun({ targetAmount: 180, totalSaved: 0, isCompleted: true }));
    expect(screen.queryByRole("radio")).toBeNull();
    await press("Didn't it happen after all?");
    expect(screen.getByText("Did you get it back?")).toBeInTheDocument();
    await press(/Back/);
    expect(screen.getByRole("button", { name: "Close it" })).toBeInTheDocument();
  });

  it("a goal that paid nothing has no such answer", () => {
    store.transactions = [mirror("m2", 200, "revolut")];
    open(trip({ totalSaved: 200 }));
    expect(screen.queryByText("It didn't happen")).toBeNull();
  });
});
