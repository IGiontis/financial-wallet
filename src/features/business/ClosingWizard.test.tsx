import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { checkChanges, checkLines, checkRows, checkText } from "../../test/formCheck";
import ClosingWizard from "./ClosingWizard";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";

// «Κλείσιμο ημέρας», WHERE before HOW MUCH (owner, 2026-11-12): the card the
// day's money goes to — or comes out of — is asked before the lines' amounts.

const spies = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("./useBusiness", () => ({ useSaveClosing: () => ({ mutate: spies.save, mutateAsync: (vars: unknown) => (spies.save(vars), new Promise(() => {})) }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: [] }) }));
const TWO_PLACES = [
  { id: "eb", name: "Eurobank", kind: "bank", main: true },
  { id: "rev", name: "Revolut", kind: "bank" },
];
// `useMoneyAccounts` too: a closing that ends in a loss asks whether the card
// can carry it (`useSpendCheck`, rule 22). No reading here, so no refusal.
vi.mock("../accounts/useMoneyAccounts", () => ({
  useAccountList: () => TWO_PLACES,
  useMoneyAccounts: () => ({ accounts: TWO_PLACES, latest: undefined, transactions: [], checkIns: [], setCheckIns: vi.fn() }),
}));
// The picker stands in as one button for Revolut; its own error shows when the step was tried.
vi.mock("../accounts/AccountPicker", () => ({
  default: ({ onChoose, invalid }: { onChoose: (id: string) => void; invalid?: boolean }) => (
    <>
      <button type="button" onClick={() => onChoose("rev")}>
        pick Revolut
      </button>
      {invalid && <p>card required</p>}
    </>
  ),
}));
vi.mock("../accounts/ReviewCard", () => ({ default: () => null }));

const SHOP: Business = { id: "shop", name: "Shop", incomeLines: [{ id: "till", name: "Till" }], expenseLines: [{ id: "stock", name: "Stock" }] };

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => spies.save.mockClear());

const next = () => userEvent.click(screen.getByRole("button", { name: /^Next/ }));
const current = () => document.querySelector("[aria-current=step]")?.textContent;

describe("closing a day: the card before the amounts", () => {
  it("asks where the money goes on the second step, before any line's amount, and will not go on without it", async () => {
    render(<ClosingWizard businesses={[SHOP]} onClose={() => {}} />);
    expect(current()).toMatch(/Day/);
    await next();
    expect(current()).toMatch(/Where/);
    expect(screen.getByText("Where does the day's profit go?")).toBeInTheDocument();
    // No amount asked yet.
    expect(screen.queryByLabelText("Till")).toBeNull();
    expect(screen.queryByText("card required")).toBeNull();
    await next();
    expect(current()).toMatch(/Where/);
    expect(screen.getByText("card required")).toBeInTheDocument();
  });

  it("then the amounts; the check lists the card before them, and the profit goes into it", async () => {
    render(<ClosingWizard businesses={[SHOP]} onClose={() => {}} />);
    await next();
    await userEvent.click(screen.getByRole("button", { name: "pick Revolut" }));
    await next();
    expect(current()).toMatch(/Income/);
    await userEvent.type(screen.getByLabelText("Till"), "300");
    await next();
    expect(current()).toMatch(/Expenses/);
    await userEvent.type(screen.getByLabelText("Stock"), "120");
    await next();
    expect(current()).toMatch(/Check/);

    // By hand: 300 in − 120 out = 180 profit.
    expect(checkText()).toMatch(/^.+Shop\+€180\.00Profit · /);
    expect(checkRows()[1]).toEqual(["Revolut", "Into your money"]);
    expect(checkLines(screen.getByRole("group", { name: "Income lines" }))).toEqual([["Till", "+€300.00"], ["Turnover", "+€300.00"]]);
    expect(checkLines(screen.getByRole("group", { name: "Expense lines" }))).toEqual([["Stock", "−€120.00"], ["Expenses", "−€120.00"]]);
    expect(checkLines(screen.getByRole("group", { name: "In your own money" }))[0]).toEqual(["Into your money", "+€180.00 · Revolut"]);
    // Where before any figure's lines, as the steps ask them.
    expect(screen.getByRole("button", { name: /^Revolut/ }).compareDocumentPosition(screen.getByRole("group", { name: "Income lines" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /^Save/ }));
    const [vars] = spies.save.mock.calls[0];
    expect(vars.closing).toMatchObject({ businessId: "shop", accountId: "rev" });
    expect(vars.closing.incomes).toEqual([{ lineId: "till", amount: 300 }]);
    expect(vars.closing.expenses).toEqual([{ lineId: "stock", amount: 120 }]);
  });

  it("a correction lists what changes: the line, and every figure that moves with it", async () => {
    const entry = {
      id: "e1", userId: "u", businessId: "shop", date: new Date(2026, 10, 30), accountId: "rev", linkedTransactionId: "t1",
      incomes: [{ lineId: "till", amount: 300 }], expenses: [{ lineId: "stock", amount: 120 }, { name: "Repair", amount: 30 }],
      createdAt: new Date(2026, 10, 30), updatedAt: new Date(2026, 10, 30),
    } as unknown as BusinessEntry;
    render(<ClosingWizard businesses={[SHOP]} entry={entry} onClose={() => {}} />);
    expect(current()).toMatch(/Check/);
    expect(checkChanges()).toEqual([]);
    expect(screen.getByRole("button", { name: /^Save/ })).toBeDisabled();

    await userEvent.click(within(screen.getByRole("group", { name: "Expense lines" })).getByRole("button", { name: /Change/ }));
    expect(current()).toMatch(/Expenses/);
    await userEvent.clear(screen.getByLabelText("Stock"));
    await userEvent.type(screen.getByLabelText("Stock"), "350");
    await userEvent.click(screen.getByRole("button", { name: /^\d?\s*Check/ }));
    // 300 − 120 − 30 = 150 profit; 300 − 350 − 30 = −80, a loss.
    expect(checkChanges()).toEqual([
      ["Stock", "−€120.00", "−€350.00"],
      ["Expenses", "−€150.00", "−€380.00"],
      ["Loss", "+€150.00", "−€80.00"],
      ["Out of your money", "+€150.00 · Revolut", "−€80.00 · Revolut"],
    ]);
    expect(screen.getByRole("button", { name: /^Save/ })).toBeEnabled();
  });
});
