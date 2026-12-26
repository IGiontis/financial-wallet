import { useEffect } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { InvestmentContribution, InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { expectNoErrors } from "../../../test/noEarlyErrors";
import { GoalRefundFields } from "./GoalRefundFields";
import { useGoalRefund, type GoalRefundAsk } from "./useGoalRefund";

// «Σου τα επέστρεψαν;» — what is asked, what it says back, and what the answers write. The figures are `goalRefund.test.ts`.

const money = vi.hoisted(() => ({ rate: 1 }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convertToBase: (n: number) => n / money.rate, baseCurrency: "EUR", displayCurrency: money.rate === 1 ? "EUR" : "USD", symbol: "€" }),
}));
const store = vi.hoisted(() => ({ transactions: [] as unknown[], contributions: [] as unknown[], accounts: [] as unknown[], readAt: new Date(2026, 9, 20) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({
  useMoneyAccounts: () => ({ accounts: store.accounts, latest: { at: store.readAt, checkIn: { id: "c", at: store.readAt.toISOString(), amounts: { alpha: 1000, cash: 50 } } }, transactions: store.transactions, isLoading: false }),
}));
vi.mock("../useInvestments", () => ({ useAllContributions: () => ({ data: store.contributions, isLoading: false }) }));

const day = new Date(2026, 9, 25);
const expense = (id: string, amount: number, accountId?: string) => ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, date: day, createdAt: day, updatedAt: day, accountId, fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: amount }) as Transaction;
const withdrawal = (id: string, amount: number, paidExpenseId: string) => ({ id, userId: "u", goalId: "trip", amount, contributionType: "withdrawal", date: day, paidExpenseId, createdAt: day, updatedAt: day }) as InvestmentContribution;
const goal = { id: "trip", name: "Trip", totalSaved: 570 } as InvestmentGoalWithStats;

let ask: GoalRefundAsk;
function Host() {
  const refund = useGoalRefund(goal);
  useEffect(() => {
    ask = refund;
  });
  return <GoalRefundFields refund={refund} />;
}

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  money.rate = 1;
  store.accounts = [{ id: "alpha", name: "Alpha Bank", kind: "bank", main: true }, { id: "cash", name: "Wallet", kind: "cash" }];
  store.transactions = [expense("Hotel", 180, "alpha"), expense("Ferry", 50, "alpha")];
  store.contributions = [withdrawal("c1", 180, "Hotel"), withdrawal("c2", 50, "Ferry")];
});

const pick = (name: RegExp) => userEvent.click(screen.getByRole("radio", { name }));
const said = () => screen.getByRole("status").textContent;

describe("what had been paid, once the trip is off", () => {
  it("starts with nothing answered, says what is missing only once it is pressed", () => {
    const { container } = render(<Host />);
    expect(screen.getByText("You had already paid €230.00")).toBeInTheDocument();
    expect(screen.getAllByRole("radio").every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    expectNoErrors(container);
    expect([ask.ready, ask.records()]).toEqual([false, undefined]);
    act(() => ask.setTried(true));
    expect(screen.getByText("Say whether you got it back")).toBeInTheDocument();
  });

  it("lost: all of it stays, no day is asked and nothing is written", async () => {
    render(<Host />);
    await pick(/No, it's lost/);
    expect(said()).toBe("€230.00 stays as expenses.");
    expect(screen.queryByText("When did it come back?")).toBeNull();
    expect([ask.ready, ask.records()]).toEqual([true, undefined]);
  });

  it("all of it: no expense stays, and the goal has its money again", async () => {
    render(<Host />);
    await pick(/Yes, all of it/);
    expect(said()).toBe("€230.00 goes back to Alpha Bank. No expense stays in Transactions.");
    const refund = ask.records()!;
    expect(ask.after(refund).goal.totalSaved).toBe(570 + 230);
    expect(ask.after(refund).transactions.filter((tx) => tx.type === "expense" && !tx.refundId)).toEqual([]);
    // Deleted with the goal: only its expenses change.
    expect(ask.records({ goalGoes: true })!.contributionChanges).toEqual([]);
  });

  it("only some: the ones ticked, whole unless less is written", async () => {
    render(<Host />);
    await pick(/Only some/);
    expect(ask.ready).toBe(false);
    act(() => ask.setTried(true));
    expect(screen.getByText("Pick at least one that came back")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Hotel/ }));
    expect(said()).toBe("€180.00 goes back to Alpha Bank. €50.00 stays as expenses.");
    const amount = screen.getByRole("textbox", { name: "How much came back: Hotel" });
    await userEvent.type(amount, "100");
    expect(said()).toBe("€100.00 goes back to Alpha Bank. €130.00 stays as expenses.");
    expect(ask.after(ask.records()).goal.totalSaved).toBe(670);
    // More than was paid is no answer.
    await userEvent.type(amount, "0");
    expect(ask.ready).toBe(false);
    expect(screen.getByText("Write an amount up to €180.00")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Hotel/ }));
    expect(screen.queryByRole("textbox", { name: "How much came back: Hotel" })).toBeNull();
    expect(screen.getAllByText("didn't come back")).toHaveLength(2);
  });

  it("one payment only: asks how much, with no list, and it has to be written", async () => {
    store.transactions = [expense("Hotel", 180, "cash")];
    render(<Host />);
    await pick(/Only some/);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(ask.ready).toBe(false);
    await userEvent.type(screen.getByRole("textbox"), "100");
    expect(said()).toBe("€100.00 goes back to your cash. €80.00 stays as expenses.");
  });

  it("typed in the money on screen, kept in the user's own", async () => {
    money.rate = 2;
    store.transactions = [expense("Hotel", 180, "alpha")];
    render(<Host />);
    await pick(/Only some/);
    await userEvent.type(screen.getByRole("textbox"), "100");
    expect([ask.back, ask.lost]).toEqual([50, 130]);
  });

  it("two cards: each gets its own back; a card that is gone gives its part to the main one", async () => {
    store.transactions = [expense("Hotel", 180, "cash"), expense("Ferry", 50, "deleted")];
    render(<Host />);
    await pick(/Yes, all of it/);
    expect(said()).toContain("€180.00 goes back to your cash. €50.00 goes back to Alpha Bank.");
    expect(ask.records()!.rows.filter((r) => r.data.type === "income").map((r) => [r.data.accountId, r.data.amount])).toEqual([["cash", 180], ["alpha", 50]]);
  });

  it("back before the banks were last read: says it is counted already", async () => {
    store.readAt = new Date(2099, 0, 1);
    render(<Host />);
    await pick(/Yes, all of it/);
    expect(said()).toContain("already counted it");
    store.readAt = new Date(2026, 9, 20);
  });

  it("a goal that paid nothing is not asked", () => {
    store.transactions = [];
    render(<Host />);
    expect([ask.asked, ask.ready, ask.records()]).toEqual([false, true, undefined]);
  });
});
