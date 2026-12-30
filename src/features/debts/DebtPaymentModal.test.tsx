import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { DebtPayments } from "./DebtPayments";
import { DebtPaymentForm } from "./DebtPaymentForm";
import { DebtPaymentModal } from "./DebtPaymentModal";
import type { DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";

// One repayment opened from the list: what it shows, what it saves, and what its delete asks.

const update = vi.hoisted(() => vi.fn(async (_vars: unknown) => {}));
const remove = vi.hoisted(() => vi.fn(async (_vars: unknown) => {}));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => [], useMoneyAccounts: () => ({ accounts: [], transactions: [], isLoading: false }) }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("./useDebts", () => ({ useUpdateRepayment: () => ({ mutateAsync: update }), useDeleteRepayment: () => ({ mutateAsync: remove }) }));

const pay = (id: string, amount: number, date: Date, more: Partial<DebtPayment> = {}): DebtPayment => ({ id, userId: "u", debtId: "d", amount, date, createdAt: date, ...more });
const debtOf = (payments: DebtPayment[]) => ({ id: "d", userId: "u", person: "Nikos", label: "Trip", direction: "owed_by_me", amount: 100, date: new Date(2024, 0, 1), payments, remaining: 40, paid: 60 }) as unknown as DebtWithStatus;
const euro = (n: number) => `€${n.toFixed(2)}`;
const onClose = vi.fn();
const open = (payment: DebtPayment) => render(<DebtPaymentModal debt={debtOf([payment])} payment={payment} formatCurrency={euro} locale="en" onClose={onClose} />);
const correct = (payment: DebtPayment) => render(<DebtPaymentForm debt={debtOf([payment])} payment={payment} onCancel={onClose} onClose={onClose} />);
const saveButton = () => screen.getByRole("button", { name: "Save" });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 28, 12));
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never;
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => vi.clearAllMocks());

it("a tap on a payment opens it in a window, and nothing under its row", async () => {
  render(<DebtPayments debt={debtOf([pay("p2", 20, new Date(2026, 8, 6)), pay("p1", 10, new Date(2026, 7, 5))])} formatCurrency={euro} locale="en" />);
  await userEvent.click(screen.getByRole("button", { name: /€10\.00/ }));
  const box = screen.getByRole("dialog");
  expect(box).toHaveTextContent("Payment of 5 Aug");
  expect(within(box).getByText("Nikos")).toBeInTheDocument();
  expect(within(box).getByText("Trip")).toBeInTheDocument();
  expect(box).toHaveTextContent("€10.00");
  expect(box).toHaveTextContent("No money moved");
  expect(screen.queryByLabelText("Amount")).toBeNull();
  await userEvent.click(within(box).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(update).not.toHaveBeenCalled();
});

it("«Edit» turns the same window to the form, and Cancel back to the payment", async () => {
  open(pay("p1", 10, new Date(2026, 7, 5), { notes: "by hand" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("by hand");
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.getByLabelText("Amount")).toHaveValue("10");
  // The delete stands with the payment, not in the form.
  expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByLabelText("Amount")).toBeNull();
  expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
});

it.each([
  ["owed_by_me", "eb", "−€20.00", "Came out of"],
  ["owed_to_me", "eb", "+€20.00", "Went into"],
  ["owed_by_me", undefined, "€20.00", "No money moved"],
] as const)("%s with card %s reads %s", (direction, accountId, figure, words) => {
  const payment = pay("p1", 20, new Date(2026, 7, 5), accountId ? { accountId } : {});
  render(<DebtPaymentModal debt={{ ...debtOf([payment]), direction }} payment={payment} formatCurrency={euro} locale="en" onClose={onClose} />);
  expect(screen.getByText(figure)).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toHaveTextContent(words);
});

it("saves what was changed and keeps the rest of the payment as it was", async () => {
  correct(pay("p1", 10, new Date(2026, 7, 5), { accountId: "eb", notes: "by hand" }));
  expect(saveButton()).toBeDisabled();
  await userEvent.clear(screen.getByLabelText("Amount"));
  await userEvent.type(screen.getByLabelText("Amount"), "12.5");
  await userEvent.click(saveButton());
  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0][0]).toMatchObject({ paymentId: "p1", debtId: "d", amount: 12.5, accountId: "eb", notes: "by hand", storedDate: new Date(2026, 7, 5) });
  expect((update.mock.calls[0][0] as { date: Date }).date.toDateString()).toBe(new Date(2026, 7, 5).toDateString());
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("«no money moved» takes the card off instead of keeping it", async () => {
  correct(pay("p1", 10, new Date(2026, 7, 5), { accountId: "eb" }));
  await userEvent.click(screen.getByRole("radio", { name: /^No/ }));
  await userEvent.click(saveButton());
  expect(update.mock.calls[0][0]).toMatchObject({ amount: 10, accountId: null });
});

it.each(["", "0"])("with «%s» for an amount it stays open, says so and saves nothing", async (typed) => {
  correct(pay("p1", 10, new Date(2026, 7, 5)));
  await userEvent.clear(screen.getByLabelText("Amount"));
  if (typed) await userEvent.type(screen.getByLabelText("Amount"), typed);
  await userEvent.click(saveButton());
  expect(screen.getByLabelText("Amount")).toBeInvalid();
  expect(update).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it.each([
  ["eb", "The €20.00 payment of 6 Sep 2025 will be deleted, with its movement on the card. This can't be undone."],
  [undefined, "The €20.00 payment of 6 Sep 2025 will be deleted. This can't be undone."],
])("its delete (card %s) says how much and of when, and then deletes that one", async (accountId, words) => {
  open(pay("p2", 20, new Date(2025, 8, 6), accountId ? { accountId } : {}));
  await userEvent.click(screen.getByRole("button", { name: "Delete" }));
  const asked = screen.getByText(/will be deleted/);
  expect(asked).toHaveTextContent(words);
  expect(remove).not.toHaveBeenCalled();
  await userEvent.click(within(asked.closest<HTMLElement>("[role=dialog], [role=alertdialog]")!).getByRole("button", { name: /Delete/ }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(remove).toHaveBeenCalledWith({ paymentId: "p2", debtId: "d" });
});
