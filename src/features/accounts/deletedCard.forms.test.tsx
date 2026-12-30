import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import EditTransactionModal from "../transactions/components/EditTransactionModal";
import TransferSheet from "../transactions/components/TransferSheet";
import TransferWizard from "../transactions/components/TransferWizard";
import AddDebtModal from "../debts/AddDebtModal";
import ClosingWizard from "../business/ClosingWizard";
import { DebtPayments } from "../debts/DebtPayments";
import { computeDebtStatus } from "../debts/debtsUtils";
import { transferRecords, type TransferRecord } from "../transactions/transfers";
import { expectedByAccount, readCheckIns, withCounted, type BalanceCheckIn, type CountedChange, type MoneyAccount } from "./accountsUtils";
import type { Business, BusinessEntry, Category, Debt, DebtPayment, Transaction, UpdateTransactionDTO } from "../../shared/types/IndexTypes";

// An old record whose card was deleted, corrected: it keeps that card unless another is chosen, so no living card's
// balance moves. Alpha was read at 500 on 12 October; «cash» is the card that is gone.

const ALPHA: MoneyAccount = { id: "alpha", name: "Alpha", kind: "bank", main: true };
const REV: MoneyAccount = { id: "rev", name: "Revolut", kind: "bank" };
const state = vi.hoisted(() => ({ accounts: [] as unknown[], checkIns: [] as unknown[], transactions: [] as unknown[], setCheckIns: vi.fn() }));
vi.mock("./useMoneyAccounts", async () => {
  const { readCheckIns: read } = await import("./accountsUtils");
  return {
    useAccountList: () => state.accounts,
    useMoneyAccounts: () => {
      const readings = read(state.checkIns as BalanceCheckIn[], state.accounts as MoneyAccount[], state.transactions as Transaction[]);
      return { ...state, readings, latest: readings.at(-1), isLoading: false };
    },
  };
});
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("../transactions/hooks/usePayees", () => ({ usePayees: () => ({ payees: [] }) }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: state.transactions }), useCategories: () => ({ data: [] }) }));
vi.mock("../budget/useInvestments", () => ({ useInvestmentGoals: () => ({ data: [] }) }));
vi.mock("../budget/useGoalExpenseEdit", () => ({ useGoalExpenseEdit: () => ({ loading: false, open: false, byHolder: false }) }));
vi.mock("../budget/useCoveredFunding", () => ({ useCoveredFunding: () => ({ mutate: vi.fn() }) }));
vi.mock("../budget/useCoveredLink", () => ({ useCoveredLink: () => ({ link: undefined, goalName: undefined, ready: true }) }));
const saved = vi.hoisted(() => ({ transfer: vi.fn(), payment: vi.fn(), debt: vi.fn(), closing: vi.fn() }));
const mutation = (spy: (vars: unknown) => void) => () => ({ mutateAsync: async (vars: unknown) => spy(vars), isPending: false });
vi.mock("../transactions/hooks/useTransfers", () => ({ useSaveTransfer: () => mutation(saved.transfer)() }));
vi.mock("../debts/useDebts", () => ({
  useUpdateRepayment: () => mutation(saved.payment)(),
  useDeleteRepayment: () => mutation(vi.fn())(),
  useEditDebt: () => mutation(saved.debt)(),
  useCreateDebt: () => mutation(vi.fn())(),
}));
vi.mock("../business/useBusiness", () => ({ useSaveClosing: () => mutation(saved.closing)() }));
vi.mock("../../firebase/firestore", () => ({ newDocId: () => "new" }));

const food = { id: "food", name: "Groceries", icon: "🛒", type: "expense" } as unknown as Category;
const DAY = new Date(2026, 9, 10);
const coffee = { id: "t1", userId: "u", amount: 30, type: "expense", categoryId: "food", date: DAY, description: "Coffee", createdAt: DAY, updatedAt: DAY, accountId: "cash" } as Transaction;

const KEEPS = "Its card was deleted. It stays that way unless you choose another.";
const button = (name: string | RegExp) => within(screen.getByRole("dialog")).getByRole("button", { name });
const press = (name: string | RegExp) => userEvent.click(button(name));
const type = async (box: HTMLElement, text: string) => {
  await userEvent.clear(box);
  await userEvent.type(box, text);
};
/** What the cards hold with these records, from the readings as they stand. */
const cards = (rows: Transaction[]) => {
  const accounts = state.accounts as MoneyAccount[];
  return expectedByAccount(accounts, readCheckIns(state.checkIns as BalanceCheckIn[], accounts, rows).at(-1), rows);
};

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  state.accounts = [ALPHA, REV];
  state.checkIns = [{ id: "r", at: new Date(2026, 9, 12, 18).toISOString(), amounts: { alpha: 500, rev: 250 } }];
  state.transactions = [coffee];
  [state.setCheckIns, ...Object.values(saved)].forEach((spy) => spy.mockReset());
});

describe("a transaction", () => {
  const edit = () => {
    const onSubmit = vi.fn<(id: string, data: UpdateTransactionDTO, counted?: CountedChange) => Promise<void>>(async () => {});
    render(
      <MemoryRouter>
        <EditTransactionModal transaction={coffee} isOpen onClose={() => {}} categories={[food]} onSubmit={onSubmit} />
      </MemoryRouter>,
    );
    return onSubmit;
  };

  // One place left: it must not take the record over by itself.
  it.each([["two cards left", [ALPHA, REV]], ["only Alpha left", [ALPHA]]])("30 made 45 keeps the deleted card and corrects no reading — %s", async (_, accounts) => {
    state.accounts = accounts;
    const onSubmit = edit();
    await press("Next");
    expect(screen.getByText(KEEPS)).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).queryAllByRole("button", { pressed: true })).toHaveLength(0);
    await press("Next");
    await type(screen.getByPlaceholderText("0,00"), "45");
    await press(i18n.t("transactions.reviewChanges"));
    expect(screen.getByRole("dialog")).toHaveTextContent("Paid fromDeleted cardNo balance changes.");
    expect(screen.queryByRole("switch")).toBeNull();
    await press(i18n.t("transactions.confirmAndSave"));

    expect(onSubmit.mock.calls[0][1]).toMatchObject({ amount: 45, accountId: "cash" });
    expect(onSubmit.mock.calls[0][2]).toBeUndefined();
    // The other way: the cards, worked out with the record as it was and as it was saved.
    expect(cards([{ ...coffee, amount: 45 }])).toEqual(cards([coffee]));
    expect(cards([coffee]).alpha).toBe(500);
  });

  it("moved to Alpha, Alpha's reading takes it: 500 − 30", async () => {
    const onSubmit = edit();
    await press("Next");
    await press(/^Alpha/);
    await press(i18n.t("transactions.reviewChanges"));
    expect(screen.getByRole("dialog")).toHaveTextContent("€470.00");
    await press(i18n.t("transactions.confirmAndSave"));
    expect(onSubmit.mock.calls[0][1]).toMatchObject({ amount: 30, accountId: "alpha" });
    // The reading goes with the record, in its write.
    const counted = onSubmit.mock.calls[0][2]!;
    expect(withCounted(counted, state.checkIns as BalanceCheckIn[])[0].amounts).toEqual({ alpha: 470, rev: 250 });
    expect(state.setCheckIns).not.toHaveBeenCalled();
  });
});

describe("a transfer", () => {
  // 100 from Alpha to the deleted card, after the reading: Alpha 500 − 100 = 400.
  const day = new Date(2026, 9, 13);
  const halves = transferRecords({ id: "x", from: "alpha", to: "cash", amount: 100, date: day, label: "Alpha → Wallet" }).map((half) => ({ ...half, userId: "u", createdAt: day, updatedAt: day }) as Transaction);
  beforeEach(() => {
    state.accounts = [ALPHA];
    state.transactions = halves;
  });
  const correct = () =>
    render(
      <MemoryRouter>
        <TransferWizard initial={{ id: "x", from: "alpha", to: "cash", amount: 100, date: day, label: "Alpha → Wallet", createdAt: day }} onClose={() => {}} />
      </MemoryRouter>,
    );

  it("opened, says the other end was deleted", () => {
    render(<TransferSheet out={halves[0]} inn={halves[1]} formatCurrency={(n) => `€${n.toFixed(2)}`} onEdit={() => {}} onDelete={() => {}} onClose={() => {}} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("Deleted cardTo");
  });

  it("100 made 120 moves Alpha by 20 more, and keeps the deleted card and its name", async () => {
    correct();
    // The 100 has already left: 500 − 100 = 400, and nothing moves until something changes.
    expect(screen.getByRole("dialog")).toHaveTextContent("From · €400.00");
    expect(screen.getByRole("dialog")).toHaveTextContent("Alpha → Deleted card");
    await press(/^2/);
    expect(screen.getByText(KEEPS)).toBeInTheDocument();
    await press(/^3/);
    await type(screen.getByLabelText("Amount"), "120");
    await press(/Next/);
    expect(screen.getByRole("dialog")).toHaveTextContent("€400.00 → €380.00");
    await press(i18n.t("transactions.confirmAndSave"));
    const { records } = saved.transfer.mock.calls[0][0] as { records: TransferRecord[] };
    expect(records.map((r) => [r.accountId, r.amount, r.description])).toEqual([
      ["alpha", 120, "Alpha → Wallet"],
      ["cash", 120, "Alpha → Wallet"],
    ]);
    expect(cards(records.map((r) => ({ ...r, createdAt: day }) as unknown as Transaction))).toEqual({ alpha: 380 });
  });
});

describe("a debt and its repayment", () => {
  const lent = { id: "d", userId: "u", person: "Nikos", direction: "owed_by_me", amount: 300, date: DAY, createdAt: DAY, updatedAt: DAY, accountId: "cash" } as Debt;
  const paid = { id: "p", userId: "u", debtId: "d", amount: 40, date: DAY, createdAt: DAY, accountId: "cash" } as DebtPayment;

  it("a repayment of 40 made 50 stays on the deleted card", async () => {
    state.accounts = [ALPHA];
    render(<DebtPayments debt={computeDebtStatus(lent, [paid])} formatCurrency={(n) => `€${n.toFixed(2)}`} locale="en" />);
    const row = screen.getByRole("button", { name: /€40\.00/ });
    expect(row).toHaveTextContent("Deleted card");
    await userEvent.click(row);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByText(KEEPS)).toBeInTheDocument();
    await type(screen.getByLabelText("Amount"), "50");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved.payment).toHaveBeenCalledWith(expect.objectContaining({ paymentId: "p", amount: 50, accountId: "cash" }));
  });

  it("a debt of 300 made 350 does too, and its review says so", async () => {
    render(<AddDebtModal debt={lent} knownPeople={["Nikos"]} onClose={() => {}} />);
    // An edit walks its steps like a new one; the money step has the amount.
    while (!screen.queryByLabelText(/^Amount/)) await press(/^Next/);
    await type(screen.getByLabelText(/^Amount/), "350");
    while (!screen.queryByRole("button", { name: "Save" })) await press(/^Next/);
    expect(screen.getByRole("dialog")).toHaveTextContent("Deleted card");
    await press("Save");
    expect(JSON.stringify(saved.debt.mock.calls[0][0])).toContain('"accountId":"cash"');
    expect(JSON.stringify(saved.debt.mock.calls[0][0])).toContain('"amount":350');
  });
});

describe("a closing of the shop", () => {
  it("180 of profit made 190 stays on the deleted card", async () => {
    const shop: Business = { id: "shop", name: "Shop", incomeLines: [{ id: "till", name: "Till" }], expenseLines: [{ id: "stock", name: "Stock" }] };
    const entry = { id: "e", userId: "u", businessId: "shop", date: DAY, incomes: [{ lineId: "till", amount: 300 }], expenses: [{ lineId: "stock", amount: 120 }], linkedTransactionId: "t9", accountId: "cash", createdAt: DAY, updatedAt: DAY } as BusinessEntry;
    render(<ClosingWizard entry={entry} businesses={[shop]} onClose={() => {}} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("+€180.00 · Deleted card");
    await press(/^\d?\s*Income/);
    await type(screen.getByLabelText("Till"), "310");
    while (!screen.queryByRole("button", { name: /^Save/ })) await press(/^Next/);
    // 310 − 120.
    expect(screen.getByRole("dialog")).toHaveTextContent("+€190.00 · Deleted card");
    await press(/^Save/);
    const { closing, personal } = saved.closing.mock.calls[0][0] as { closing: { accountId?: string }; personal: { accountId?: string; amount: number } };
    expect(closing.accountId).toBe("cash");
    expect(personal).toMatchObject({ accountId: "cash", amount: 190 });
  });
});
