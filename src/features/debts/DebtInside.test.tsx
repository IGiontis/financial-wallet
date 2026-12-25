import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import { DebtInside } from "./DebtInside";
import { computeDebtStatus } from "./debtsUtils";
import { markPending, resetPendingRecords } from "../../shared/utils/pendingRecords";
import type { Debt, DebtPayment } from "../../shared/types/IndexTypes";

// One debt, whole: what is left, the one thing to do, how the amount comes out
// and, closed, how it closed. (Its payments are DebtPersonPage's tests.)

vi.mock("./DebtPayments", () => ({ DebtPayments: () => null }));
const accounts = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => accounts.list }));
vi.mock("./useDebts", () => ({ useUpdateDebt: () => ({ mutateAsync: vi.fn(), isPending: false }) }));

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 9);
const euro = (n: number) => `€${n.toFixed(2)}`;
const pay = (amount: number, date: Date, accountId?: string): DebtPayment => ({ id: `p${date.getTime()}`, userId: "u", debtId: "d1", amount, date, createdAt: date, ...(accountId !== undefined ? { accountId } : {}) });
const base = { id: "d1", userId: "u", person: "Nikos", direction: "owed_by_me", label: "Rent", amount: 500, date: new Date(2026, 2, 3), createdAt: NOW, updatedAt: NOW } as Debt;

function open(over: Partial<Debt> = {}, payments: DebtPayment[] = [], named = false) {
  const debt = computeDebtStatus({ ...base, ...over }, payments, NOW);
  const said = { onRecord: vi.fn(), onActions: vi.fn() };
  render(<DebtInside debt={debt} formatCurrency={euro} locale="en" named={named} {...said} />);
  return { debt, ...said };
}
const cents = (words: string) => (words.trim().startsWith("−") ? -1 : 1) * Math.round(Number(words.replace(/[^\d.]/g, "")) * 100);
/** The receipt's rows as [label, signed cents]; its last is the total. */
const receipt = () => {
  const total = screen.getAllByText(/^Left to (pay|get) back$/).at(-1)!.parentElement!;
  return [...total.parentElement!.children].map((r) => [r.children[0].textContent!, cents(r.children[1].textContent!)] as const);
};
/** The receipt's lines add up to its total, whatever they are. */
const addsUp = () => {
  const rows = receipt();
  expect(rows.slice(0, -1).reduce((sum, [, n]) => sum + n, 0)).toBe(rows.at(-1)![1]);
  return rows;
};
const tile = (label: string) => screen.getAllByText(label)[0].parentElement!;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  accounts.list = [{ id: "rev", name: "Revolut", kind: "bank" }];
});
afterEach(() => act(() => resetPendingRecords()));

describe("money between people", () => {
  it("what is left, how much is gone and by when — and a repayment opens on what is left", async () => {
    const { onRecord, onActions } = open({ dueDate: new Date(2026, 11, 24) }, [pay(120, new Date(2026, 3, 10)), pay(80, new Date(2026, 4, 2))]);
    const debt = screen.getByRole("article", { name: "Rent" });
    expect(debt).toHaveTextContent("€300.00");
    // 200 of 500.
    expect(debt).toHaveTextContent("40% cleared");
    expect(debt).toHaveTextContent("by 24 Dec 2026");
    await userEvent.click(screen.getByRole("button", { name: "Pay back" }));
    expect(onRecord).toHaveBeenCalledExactlyOnceWith(300);
    await userEvent.click(screen.getByRole("button", { name: "Actions — Rent" }));
    expect(onActions).toHaveBeenCalledTimes(1);
  });

  it("the receipt adds up to it, with no interest and no terms", () => {
    open({}, [pay(120.1, new Date(2026, 3, 10)), pay(79.95, new Date(2026, 4, 2))]);
    expect(addsUp()).toEqual([["You took, 3 Mar 2026", 50000], ["You paid back", -20005], ["Left to pay back", 29995]]);
    expect(screen.queryByText("Paid over")).not.toBeInTheDocument();
    expect(screen.queryByText("Payments left")).not.toBeInTheDocument();
  });

  it("money I lent is said the other way round, and goes by who gave it when it has no name", () => {
    open({ direction: "owed_to_me", label: undefined });
    expect(screen.getByRole("article", { name: "I lent them" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Came in" })).toBeInTheDocument();
    expect(receipt()).toEqual([["You gave, 3 Mar 2026", 50000], ["You got back", -0], ["Left to get back", 50000]]);
  });

  it("nearly all is not all: 499.99 of 500 is 99% cleared", () => {
    open({}, [pay(499.99, new Date(2026, 4, 2))]);
    expect(screen.getByRole("article")).toHaveTextContent("99% cleared");
    expect(screen.getByRole("article")).not.toHaveTextContent("100%");
  });

  it("29 of 100 is 29% cleared", () => {
    open({ amount: 100 }, [pay(29, new Date(2026, 4, 2))]);
    expect(screen.getByRole("article")).toHaveTextContent("29% cleared");
  });
});

describe("a bank's loan", () => {
  // 6,000 at 6% over 12 months: 6000 × 0.005 / (1 − 1.005^−12) = 516.40 a month.
  const LOAN: Partial<Debt> = { person: "Bank", label: "Car", amount: 6000, interestRate: 6, termMonths: 12, date: NOW };

  it("the month's payment is what is due, with what is left of it and its rate", async () => {
    const { onRecord } = open(LOAN);
    const exact = (6000 * 0.005) / (1 - 1.005 ** -12);
    expect(exact.toFixed(2)).toBe("516.40");
    expect(tile("Payment")).toHaveTextContent("€516.40");
    expect(tile("Payments left")).toHaveTextContent("12");
    expect(tile("Rate")).toHaveTextContent("6%Fixed");
    // A year on.
    expect(screen.getByRole("article")).toHaveTextContent("ends Sept 2027");
    await userEvent.click(screen.getByRole("button", { name: "Pay back €516.40" }));
    expect(onRecord).toHaveBeenCalledExactlyOnceWith(516.4);
  });

  it("the last payment is what is left, not a whole one", async () => {
    // Borrowed today, 5,900 handed straight back: no day of interest, 100 left.
    const { onRecord } = open(LOAN, [pay(5900, NOW)]);
    await userEvent.click(screen.getByRole("button", { name: "Pay back €100.00" }));
    expect(onRecord).toHaveBeenCalledExactlyOnceWith(100);
  });

  it("the interest is a line of the receipt, and it still adds up", () => {
    const { debt } = open({ ...LOAN, date: new Date(2026, 5, 9) }, [pay(516.4, new Date(2026, 6, 9))]);
    const rows = addsUp();
    expect(rows.map(([label]) => label)).toEqual(["You took, 9 Jun 2026", "You paid back", "Interest so far", "Left to pay back"]);
    // By the day: 6,000 × 6% × 30/365 = 29.59; then 6,000 − (516.40 − 29.59) = 5,513.19, × 6% × 62/365 = 56.19.
    expect(rows[2][1]).toBe(2959 + 5619);
    expect(rows[3][1]).toBe(Math.round(debt.remaining * 100));
  });

  it("a floating one names its two parts, and the months with no interest", () => {
    open({ ...LOAN, rateType: "floating", baseRate: 2.35, margin: 1.4, interestRate: 3.75, interestFreeMonths: 3 });
    expect(tile("Rate")).toHaveTextContent("3.75%Floating");
    expect(screen.getByText("Paid over").nextSibling).toHaveTextContent("12 months");
    expect(screen.getByText("Interest-free").nextSibling).toHaveTextContent("3 months");
    expect(screen.getByText("Yearly interest").nextSibling).toHaveTextContent("2.35% index + 1.4% margin");
  });

  it("paid off, there is no payment due and nothing to ask of it", () => {
    open(LOAN, [pay(6000, NOW, "rev")]);
    expect(screen.queryByRole("button", { name: /Pay back/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Payments left")).not.toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.getByText("Settled")).toBeInTheDocument();
    expect(screen.getByText("9 Sept 2026 · Revolut")).toBeInTheDocument();
  });
});

describe("closed", () => {
  it("paid back beyond the amount: settled, and the extra has its own line", () => {
    open({}, [pay(520.5, new Date(2026, 4, 2), "rev")]);
    expect(screen.getByText("2 May 2026 · Revolut")).toBeInTheDocument();
    expect(addsUp()).toEqual([["You took, 3 Mar 2026", 50000], ["You paid back", -52050], ["Beyond the amount", 2050], ["Left to pay back", 0]]);
  });

  it("forgiven: how much, when and why, and the receipt lands on zero", () => {
    open({ forgiven: { date: new Date(2026, 7, 15), amount: 299.95, note: "a birthday present" } }, [pay(200.05, new Date(2026, 4, 2))]);
    const debt = within(screen.getByRole("article"));
    expect(debt.getAllByText("Forgiven")).toHaveLength(2);
    expect(debt.getByText(/€299\.95 forgiven · 15 Aug 2026/)).toHaveTextContent("«a birthday present»");
    expect(debt.queryByText("Settled")).not.toBeInTheDocument();
    expect(debt.queryByRole("button", { name: /Pay back/ })).not.toBeInTheDocument();
    expect(debt.getByRole("button", { name: "Actions — Rent" })).toBeEnabled();
    expect(addsUp().slice(-2)).toEqual([["Forgiven", -29995], ["Left to pay back", 0]]);
  });

  it("called off with a refund is «Cancelled», never «Forgiven»", () => {
    open({ forgiven: { date: new Date(2026, 7, 15), amount: 500, refund: true } });
    expect(screen.getAllByText("Cancelled")).toHaveLength(2);
    expect(screen.getByText("Cancelled on 15 Aug 2026: the €500.00 was refunded to them, so nothing is owed.")).toBeInTheDocument();
    expect(screen.queryByText("Forgiven")).not.toBeInTheDocument();
  });
});

it.each([
  ["owed_by_me", "expense"],
  ["owed_to_me", "income"],
] as const)("the hero of money %s wears the %s colour", (direction, tone) => {
  open({ direction });
  const hero = screen.getAllByText(/^Left to (pay|get) back$/)[0].closest("[class*=_hero_]")!;
  expect(hero.className).toMatch(new RegExp(`_${tone}_`));
  expect(hero.className).not.toMatch(tone === "income" ? /_expense_/ : /_income_/);
});

it("says what it is for on the hero only under a person's name", () => {
  open({}, [], true);
  expect(screen.getByText(/· Rent/)).toBeInTheDocument();
});

it("while it is being changed or deleted elsewhere, nothing on it can be pressed", () => {
  open();
  let release!: () => void;
  act(() => void (release = markPending([["debts", "d1"]], "action")));
  expect(screen.getByRole("button", { name: "Pay back" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Actions — Rent" })).toBeDisabled();
  act(() => release());
  expect(screen.getByRole("button", { name: "Pay back" })).toBeEnabled();
});
