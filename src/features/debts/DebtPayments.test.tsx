import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { DebtPayments } from "./DebtPayments";
import type { DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";

// The list of a debt's payments: a loan's go back years.

vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], transactions: [], isLoading: false }) }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("./useDebts", () => ({ useUpdateRepayment: () => ({ mutateAsync: vi.fn() }), useDeleteRepayment: () => ({ mutateAsync: vi.fn() }) }));

const pay = (id: string, amount: number, date: Date): DebtPayment => ({ id, userId: "u", debtId: "d", amount, date, createdAt: date }) as DebtPayment;
const debtOf = (payments: DebtPayment[]) => ({ id: "d", userId: "u", person: "Nikos", direction: "owed_by_me", amount: 100, date: new Date(2024, 0, 1), payments, remaining: 40, paid: 60 }) as unknown as DebtWithStatus;
const euro = (n: number) => `€${n.toFixed(2)}`;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 28, 12));
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never;
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

it("its delete says how much, of when, and whether money on a card goes too", async () => {
  const payments = [{ ...pay("p2", 20, new Date(2025, 8, 6)), accountId: "eb" }, pay("p1", 10, new Date(2024, 8, 6))];
  render(<DebtPayments debt={debtOf(payments)} formatCurrency={euro} locale="en" />);
  const ask = async (amount: RegExp) => {
    await userEvent.click(screen.getByRole("button", { name: amount }));
    // Typed but not saved: the question is about the payment as it stands.
    await userEvent.clear(screen.getByRole("textbox", { name: "Amount" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    const words = screen.getByText(/will be deleted/).textContent;
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    return words;
  };
  expect(await ask(/€20\.00/)).toBe("The €20.00 payment of 6 Sep 2025 will be deleted, with its movement on the card. This can't be undone.");
  expect(await ask(/€10\.00/)).toBe("The €10.00 payment of 6 Sep 2024 will be deleted. This can't be undone.");
});

it("a payment of another year says which, one of this year only its day", () => {
  const payments = [pay("p3", 30, new Date(2026, 8, 6)), pay("p2", 20, new Date(2025, 8, 6)), pay("p1", 10, new Date(2024, 8, 6))];
  render(<DebtPayments debt={debtOf(payments)} formatCurrency={euro} locale="en" />);
  expect(screen.getAllByText(/^6 Sep/).map((day) => day.textContent)).toEqual(["6 Sep", "6 Sep 2025", "6 Sep 2024"]);
});
