import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { checkChanges, checkLines, checkRows, checkText } from "../../test/formCheck";
import ClosingWizard from "./ClosingWizard";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";

// WHERE before HOW MUCH: the card the day's money goes to — or comes out of — is asked before the lines' amounts.

const spies = vi.hoisted(() => ({ save: vi.fn() }));
/** What the display currency makes of 1 €, the last reading of the cards, and the records since. */
const money = vi.hoisted(() => ({ rate: 1, latest: undefined as unknown, records: [] as unknown[] }));
vi.mock("./useBusiness", () => ({ useSaveClosing: () => ({ mutate: spies.save, mutateAsync: (vars: unknown) => (spies.save(vars), new Promise(() => {})) }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => {
    const abroad = money.rate !== 1;
    return { format: (n: number) => `${abroad ? "£" : "€"}${(n * money.rate).toFixed(2)}`, convert: (n: number) => n * money.rate, convertToBase: (n: number, stored?: number) => (stored !== undefined && n === Math.round(stored * money.rate * 100) / 100 ? stored : Math.round((n / money.rate) * 100) / 100), baseCurrency: "EUR", displayCurrency: abroad ? "GBP" : "EUR" };
  },
}));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: money.records }) }));
const TWO_PLACES = [
  { id: "eb", name: "Eurobank", kind: "bank", main: true },
  { id: "rev", name: "Revolut", kind: "bank" },
];
// `useMoneyAccounts` too: a closing that ends in a loss asks whether the card
// can carry it (`useSpendCheck`, rule 22). Refused only once `money.latest` says what the cards hold.
vi.mock("../accounts/useMoneyAccounts", () => ({
  useAccountList: () => TWO_PLACES,
  useMoneyAccounts: () => ({ accounts: TWO_PLACES, latest: money.latest, transactions: money.records, checkIns: [], setCheckIns: vi.fn() }),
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
beforeEach(() => {
  spies.save.mockClear();
  Object.assign(money, { rate: 1, latest: undefined, records: [] });
});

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

const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const type = async (label: string, amount: string) => {
  await userEvent.clear(screen.getByLabelText(label));
  await userEvent.type(screen.getByLabelText(label), amount);
};
const saveButton = () => screen.getByRole("button", { name: /^Save/ });
interface Saved {
  closing: { businessId: string; accountId?: string; incomes: unknown[]; expenses: unknown[] };
  personal: { type: string; amount: number; accountId?: string; description: string } | null;
}
const saved = () => spies.save.mock.calls[0][0] as Saved;
/** The check's lines of one side. */
const side = (name: string) => checkLines(screen.getByRole("group", { name }));
/** A new closing of `business`, on Revolut, up to its amounts. */
const toAmounts = async (business: Business, asPage = false) => {
  render(<ClosingWizard businesses={[business]} onClose={() => {}} asPage={asPage} />);
  await next();
  await press("pick Revolut");
  await next();
};
const DAY = new Date(2026, 10, 30);
const stored = (incomes: BusinessEntry["incomes"], expenses: BusinessEntry["expenses"]): BusinessEntry =>
  ({ id: "e1", userId: "u", businessId: "shop", date: DAY, accountId: "rev", linkedTransactionId: "t1", incomes, expenses, createdAt: DAY, updatedAt: DAY }) as BusinessEntry;
/** The cards as read on 1 November: Revolut held this much. */
const readAt = (rev: number) => ({ at: new Date(2026, 10, 1, 9), checkIn: { id: "c", at: new Date(2026, 10, 1, 9).toISOString(), amounts: { eb: 0, rev } } });

describe("what a closing sends to the owner's money", () => {
  it("ten lines of 0,10 are exactly 1, and what is left of it is a cent", async () => {
    const lines = Array.from({ length: 10 }, (_, i) => ({ id: `in${i}`, name: `Line ${i}` }));
    await toAmounts({ ...SHOP, incomeLines: lines });
    for (const { name } of lines) await type(name, "0.1");
    await next();
    // 1,00 − 0,70 − 0,29 = 0,01.
    await type("Stock", "0.7");
    await press(/other expense/);
    await type("What it was", "Bags");
    await type("Amount", "0,29");
    await next();
    expect(side("Income lines").at(-1)).toEqual(["Turnover", "+€1.00"]);
    expect(side("Expense lines")).toEqual([["Stock", "−€0.70"], ["Bags · other expense", "−€0.29"], ["Expenses", "−€0.99"]]);
    await press(/^Save/);
    expect(saved().closing.incomes).toHaveLength(10);
    expect(saved().personal).toMatchObject({ type: "income", amount: 0.01, accountId: "rev", description: "Profit · Shop" });
  });

  it("a loss goes as an expense of its size, off the card — which must hold it, to the cent", async () => {
    // 100,10 − 250,30 = −150,20.
    money.latest = readAt(150.19);
    await toAmounts(SHOP);
    await type("Till", "100.1");
    await next();
    await type("Stock", "250.3");
    expect(screen.getByRole("alert")).toHaveTextContent("€0.01");
    // A cent less spent, and it fits.
    await type("Stock", "250.29");
    expect(screen.queryByRole("alert")).toBeNull();
    await next();
    expect(side("In your own money")[0]).toEqual(["Out of your money", "−€150.19 · Revolut"]);
    await press(/^Save/);
    expect(saved().personal).toMatchObject({ type: "expense", amount: 150.19, accountId: "rev", description: "Loss · Shop" });
  });

  it("a day at zero moves nothing and names no card, though one was picked", async () => {
    await toAmounts(SHOP);
    await type("Till", "30.4");
    await next();
    await type("Stock", "30.4");
    await next();
    expect(side("In your own money")).toEqual([["Into your money", "Nothing (zero profit)"]]);
    await press(/^Save/);
    expect(saved().personal).toBeNull();
    expect(saved().closing.accountId).toBeUndefined();
  });

  it("on its own page, what was saved is what was typed", async () => {
    await toAmounts(SHOP, true);
    await type("Till", "300.55");
    await next();
    await type("Stock", "120.6");
    await next();
    await press(/^Save/);
    // 300,55 − 120,60 = 179,95.
    expect(side("What was saved").slice(2)).toEqual([["Turnover", "+€300.55"], ["Expenses", "−€120.60"], ["Profit", "+€179.95"], ["Into your money", "+€179.95 · Revolut"]]);
    expect(saved().personal).toMatchObject({ type: "income", amount: 179.95 });
  });
});

describe("typed in another currency", () => {
  it("is stored in the account's own, and still reads as typed", async () => {
    // 1 € = £0.80: £80 is 100 €, £20.40 is 25,50 €, and the profit of £59.60 is 74,50 €.
    money.rate = 0.8;
    await toAmounts(SHOP);
    await type("Till", "80");
    await next();
    await type("Stock", "20.40");
    await next();
    expect(checkText()).toMatch(/^.+Shop\+£59\.60Profit · /);
    await press(/^Save/);
    expect(saved().closing).toMatchObject({ incomes: [{ lineId: "till", amount: 100 }], expenses: [{ lineId: "stock", amount: 25.5 }] });
    expect(saved().personal).toMatchObject({ type: "income", amount: 74.5 });
  });
});

describe("a correction's amounts", () => {
  it("a loss gives its card back what it took before the new one is weighed", async () => {
    // Read at 150,20, all of it lost on the 30th: the card holds 0, and can carry this day's 150,20 and no more.
    money.latest = readAt(150.2);
    money.records = [{ id: "t1", type: "expense", amount: 150.2, accountId: "rev", date: DAY, createdAt: DAY }];
    render(<ClosingWizard businesses={[SHOP]} entry={stored([{ lineId: "till", amount: 100.1 }], [{ lineId: "stock", amount: 250.3 }])} onClose={() => {}} />);
    await press(/^\d?\s*Expenses$/);
    await type("Stock", "250.31");
    expect(screen.getByRole("alert")).toHaveTextContent("€0.01");
    await press(/^\d?\s*Check/);
    expect(current()).toMatch(/Expenses/);
    await type("Stock", "240.3");
    expect(screen.queryByRole("alert")).toBeNull();
    await next();
    await press(/^Save/);
    expect(saved().personal).toMatchObject({ type: "expense", amount: 140.2 });
  });

  it("a line taken off the business since keeps its amount in the closings that name it", async () => {
    const shop = { ...SHOP, incomeLines: [...SHOP.incomeLines, { id: "old", name: "Catering", removed: true }], expenseLines: [...SHOP.expenseLines, { id: "gone", name: "Van", removed: true }] };
    render(<ClosingWizard businesses={[shop]} entry={stored([{ lineId: "till", amount: 300 }, { lineId: "old", amount: 45.5 }], [{ lineId: "stock", amount: 120 }, { lineId: "gone", amount: 20.25, note: "diesel" }])} onClose={() => {}} />);
    await press(/^\d?\s*Income$/);
    await type("Till", "310");
    await press(/^\d?\s*Check/);
    // 310 + 45,50 − 120 − 20,25 = 215,25.
    await press(/^Save/);
    expect(saved().closing.incomes).toEqual([{ lineId: "till", amount: 310 }, { lineId: "old", amount: 45.5 }]);
    expect(saved().closing.expenses).toEqual([{ lineId: "stock", amount: 120 }, { lineId: "gone", amount: 20.25, note: "diesel" }]);
    expect(saved().personal).toMatchObject({ type: "income", amount: 215.25 });
  });

  it("moved to another business, it takes none of the first one's lines — only the one-off", async () => {
    const kiosk: Business = { id: "kiosk", name: "Kiosk", incomeLines: [{ id: "sales", name: "Sales" }], expenseLines: [] };
    render(<ClosingWizard businesses={[SHOP, kiosk]} entry={stored([{ lineId: "till", amount: 300 }], [{ lineId: "stock", amount: 120 }, { name: "Repair", amount: 30 }])} onClose={() => {}} />);
    await press(/^\d?\s*Business & day/);
    await userEvent.click(screen.getByRole("radio", { name: "Kiosk" }));
    await press(/^\d?\s*Income$/);
    await type("Sales", "90.5");
    await press(/^\d?\s*Check/);
    // 90,50 − 30 = 60,50 where 150 was.
    expect(checkChanges().slice(1)).toEqual([["Turnover", "+€300.00", "+€90.50"], ["Expenses", "−€150.00", "−€30.00"], ["Profit", "+€150.00", "+€60.50"], ["Into your money", "+€150.00 · Revolut", "+€60.50 · Revolut"]]);
    await press(/^Save/);
    expect(saved().closing).toMatchObject({ businessId: "kiosk", incomes: [{ lineId: "sales", amount: 90.5 }], expenses: [{ name: "Repair", amount: 30 }] });
    expect(saved().personal).toMatchObject({ type: "income", amount: 60.5, description: "Profit · Kiosk" });
  });

  it("to zero: no record, and no card", async () => {
    render(<ClosingWizard businesses={[SHOP]} entry={stored([{ lineId: "till", amount: 300 }], [{ lineId: "stock", amount: 120 }])} onClose={() => {}} />);
    await press(/^\d?\s*Expenses$/);
    await type("Stock", "300");
    await next();
    await press(/^Save/);
    expect(saved().personal).toBeNull();
    expect(saved().closing.accountId).toBeUndefined();
  });
});

describe("a correction keeps what it was not asked to change", () => {
  it("in another currency, a closing opened and left alone has nothing to save", () => {
    // 10,03 € × 0,85 = £8,53, and £8,53 / 0,85 = 10,04 €: a cent out of nowhere.
    expect(Math.round((8.53 / 0.85) * 100) / 100).toBe(10.04);
    money.rate = 0.85;
    render(<ClosingWizard businesses={[SHOP]} entry={stored([{ lineId: "till", amount: 10.03 }], [{ name: "Repair", amount: 10.03 }])} onClose={() => {}} />);
    expect(checkChanges()).toEqual([]);
    expect(saveButton()).toBeDisabled();
  });

  it("in another currency, only the field that was changed is converted", async () => {
    money.rate = 0.85;
    render(<ClosingWizard businesses={[SHOP]} entry={stored([{ lineId: "till", amount: 10.03 }], [])} onClose={() => {}} />);
    await press(/^\d?\s*Expenses$/);
    await type("Stock", "8.5");
    await next();
    await userEvent.click(saveButton());
    expect(spies.save.mock.calls[0][0].closing).toMatchObject({ incomes: [{ lineId: "till", amount: 10.03 }], expenses: [{ lineId: "stock", amount: 10 }] });
  });

  it("a line the business has no trace of stays, under a name that says so, and is saved again", async () => {
    render(<ClosingWizard businesses={[SHOP]} entry={stored([{ lineId: "till", amount: 100 }, { lineId: "unknown", amount: 200 }], [])} onClose={() => {}} />);
    expect(checkChanges()).toEqual([]);
    await press(/^\d?\s*Income$/);
    expect(screen.getByLabelText("A line no longer there")).toHaveValue("200");
    await press(/^\d?\s*Expenses$/);
    await type("Stock", "50");
    await next();
    await userEvent.click(saveButton());
    expect(spies.save.mock.calls[0][0].closing.incomes).toEqual([{ lineId: "till", amount: 100 }, { lineId: "unknown", amount: 200 }]);
    // 100 + 200 − 50.
    expect(spies.save.mock.calls[0][0].personal).toMatchObject({ type: "income", amount: 250 });
  });
});

describe("what a closing asks of its card", () => {
  const PROFIT = { id: "t1", type: "income", amount: 448, accountId: "rev", date: DAY, createdAt: DAY };
  const toLoss = async (spent: string) => {
    money.latest = readAt(52);
    money.records = [PROFIT];
    render(<ClosingWizard businesses={[SHOP]} entry={stored([{ lineId: "till", amount: 448 }], [])} onClose={() => {}} />);
    await press(/^\d?\s*Expenses$/);
    await type("Stock", spent);
  };

  it("a profit corrected into a loss: the old profit leaves the card too", async () => {
    // The card holds 52 + 448 = 500. A loss of 100 leaves 500 − 448 − 100 = −48.
    await toLoss("548");
    expect(screen.getByRole("alert")).toHaveTextContent("€48.00");
    await next();
    expect(current()).toMatch(/Expenses/);
  });

  it("a loss the card can carry without the old profit goes through", async () => {
    await toLoss("500"); // 500 − 448 − 52 = 0
    expect(screen.queryByRole("alert")).toBeNull();
    await next();
    expect(saveButton()).toBeEnabled();
  });

  it("the amounts are not left while the card is short", async () => {
    money.latest = readAt(50);
    await toAmounts(SHOP);
    await next();
    await type("Stock", "60");
    await next();
    expect(current()).toMatch(/Expenses/);
    expect(screen.getByRole("alert")).toHaveTextContent("€10.00");
  });

  it("an amount that comes to no cent is no line", async () => {
    render(<ClosingWizard businesses={[SHOP]} entry={stored([{ lineId: "till", amount: 100 }], [])} onClose={() => {}} />);
    await press(/^\d?\s*Expenses$/);
    await type("Stock", "0.004");
    await next();
    expect(checkChanges()).toEqual([]);
    expect(saveButton()).toBeDisabled();
  });
});
