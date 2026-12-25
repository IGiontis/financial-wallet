import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { BusinessDeleteModal, BusinessEntryView } from "./BusinessEntryView";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";

// A closing to read, and the question before it is deleted with its record in
// the owner's own money.

const held = vi.hoisted(() => ({ accounts: [] as unknown[], transactions: [] as unknown[] | undefined }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => held.accounts }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: held.transactions }) }));

const euro = (n: number) => `€${n.toFixed(2)}`;
const pharmacy: Business = {
  id: "ph",
  name: "Pharmacy",
  incomeLines: [{ id: "till", name: "Till" }, { id: "eopyy", name: "Prescriptions" }],
  expenseLines: [{ id: "stock", name: "Stock", removed: true }],
};
// 512.30 + 88.25 = 600.55 in; 140.10 + 12.35 = 152.45 out → 448.10.
const PROFIT = {
  id: "e1",
  userId: "u",
  businessId: "ph",
  date: new Date(2026, 10, 30),
  incomes: [{ lineId: "till", amount: 512.3 }, { lineId: "eopyy", amount: 88.25 }],
  expenses: [{ lineId: "stock", amount: 140.1 }, { name: "Fridge repair", amount: 12.35, note: "the small one" }],
  notes: "Name day",
  linkedTransactionId: "t1",
  accountId: "eurobank",
  createdAt: new Date(2026, 10, 30),
  updatedAt: new Date(2026, 10, 30),
} as BusinessEntry;
// 100.10 − 250.30 = −150.20.
const LOSS: BusinessEntry = { ...PROFIT, id: "e2", incomes: [{ lineId: "till", amount: 100.1 }], expenses: [{ lineId: "stock", amount: 250.3 }], linkedTransactionId: "t2", accountId: "cash", notes: undefined };
const ZERO: BusinessEntry = { ...PROFIT, id: "e3", incomes: [{ lineId: "till", amount: 50 }], expenses: [{ lineId: "stock", amount: 50 }], linkedTransactionId: undefined, accountId: undefined, notes: undefined };

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  held.accounts = [{ id: "eurobank", name: "Eurobank", kind: "bank" }, { id: "cash", name: "Wallet", kind: "cash" }];
  held.transactions = [
    { id: "t1", accountId: "eurobank", description: "Profit · Pharmacy" },
    { id: "t2", accountId: "cash", description: "Loss · Pharmacy" },
  ];
});
const online = (value: boolean) => Object.defineProperty(navigator, "onLine", { value, configurable: true });
afterEach(() => online(true));

const view = (entry: BusinessEntry, businesses: Business[] = [pharmacy]) => {
  const said = { onClose: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
  render(<BusinessEntryView entry={entry} businesses={businesses} formatCurrency={euro} {...said} />);
  return said;
};
/** A card's rows as "label value", its heading left out. */
const rows = (name: string) => [...screen.getByRole("group", { name }).children].slice(1).map((row) => [...row.children].map((c) => c.textContent).join(" | "));
const figure = (row: string) => Math.round(Number(row.split("€")[1]) * 100);

describe("a closing, to read", () => {
  it("names the business and the day, and every line with its amount", () => {
    view(PROFIT);
    expect(screen.getByRole("dialog")).toHaveTextContent("Pharmacy · 30, Nov 2026");
    expect(rows("Income lines")).toEqual(["Till | +€512.30", "Prescriptions | +€88.25", "Turnover | +€600.55"]);
    // A line since taken off the business keeps its name; a one-off says that it is one, with its note.
    expect(rows("Expense lines")).toEqual(["Stock | −€140.10", "Fridge repair · other expense · the small one | −€12.35", "Expenses | −€152.45"]);
    expect(screen.getByText("Profit").nextSibling).toHaveTextContent("+€448.10");
    expect(screen.getByText("Name day")).toBeInTheDocument();
  });

  it("adds up as shown: the lines to their total, the totals to the profit, the profit to what reached the owner", () => {
    view(PROFIT);
    const income = rows("Income lines").map(figure);
    const costs = rows("Expense lines").map(figure);
    expect(income[0] + income[1]).toBe(income[2]);
    expect(costs[0] + costs[1]).toBe(costs[2]);
    const own = rows("In your own money");
    expect(own[0]).toBe("Into your money | +€448.10 · Eurobank");
    expect(figure(own[0].split(" · ")[0])).toBe(income[2] - costs[2]);
    expect(own[1]).toMatch(/Business$/);
    expect(own[2]).toBe("Recorded as | Profit · Pharmacy");
  });

  it("a loss is called a loss, and came out of the owner's money", () => {
    view(LOSS);
    expect(screen.getByText("Loss").nextSibling).toHaveTextContent("−€150.20");
    expect(screen.queryByText("Profit")).not.toBeInTheDocument();
    expect(rows("In your own money")[0]).toBe("Out of your money | −€150.20 · Wallet");
  });

  it("a day that came to zero moved nothing", () => {
    view(ZERO);
    expect(screen.getByText("Profit").nextSibling).toHaveTextContent(/^€0\.00$/);
    expect(rows("In your own money")).toEqual(["Into your money | Nothing (zero profit)"]);
  });

  it("says where the money is now when its record was moved to another card", () => {
    held.transactions = [{ id: "t1", accountId: "cash", description: "Profit · Pharmacy" }];
    view(PROFIT);
    expect(rows("In your own money")[0]).toBe("Into your money | +€448.10 · Wallet");
  });

  it("the record not here yet: the closing's own card", () => {
    held.transactions = undefined;
    view(PROFIT);
    expect(rows("In your own money")).toHaveLength(2);
    expect(rows("In your own money")[0]).toContain("Eurobank");
  });

  it("a card deleted since is said so, not called the main account", () => {
    held.accounts = [{ id: "cash", name: "Wallet", kind: "cash" }];
    view(PROFIT);
    expect(rows("In your own money")[0]).toBe("Into your money | +€448.10 · Deleted card");
  });

  it("with no cards at all it reads as the main account", () => {
    held.accounts = [];
    view(PROFIT);
    expect(rows("In your own money")[0]).toContain("Main account");
  });

  it("still reads when its business, or one of its lines, is gone", () => {
    view(PROFIT, []);
    expect(screen.getByRole("dialog")).toHaveTextContent("A deleted business · 30, Nov 2026");
    expect(rows("Income lines")[0]).toBe("A line no longer there | +€512.30");
    expect(rows("Income lines").at(-1)).toBe("Turnover | +€600.55");
  });

  it("changing and deleting are a step from here", async () => {
    const { onEdit, onDelete, onClose } = view(PROFIT);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offline it can be read and changed, not deleted — and says why", () => {
    online(false);
    view(PROFIT);
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete" })).toHaveAttribute("title", expect.stringContaining("waits for a connection"));
    expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
  });
});

describe("deleting a closing", () => {
  const ask = (entry: BusinessEntry, onConfirm: () => void | Promise<unknown> = vi.fn(), busy = false) => {
    const onClose = vi.fn();
    render(<BusinessDeleteModal entry={entry} businessName="Pharmacy" formatCurrency={euro} busy={busy} onConfirm={onConfirm} onClose={onClose} />);
    return { onConfirm, onClose };
  };

  it("says which closing, and the income that goes with it", async () => {
    const { onConfirm } = ask(PROFIT);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("The closing of 30, Nov 2026 (Pharmacy) will be deleted.");
    expect(dialog).toHaveTextContent("With it goes the income of €448.10 from your money (Eurobank).");
    expect(dialog).toHaveTextContent("This cannot be undone.");
    await userEvent.click(screen.getByRole("button", { name: "Delete both" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("a loss takes its expense with it", () => {
    ask(LOSS);
    expect(screen.getByRole("dialog")).toHaveTextContent("With it goes the expense of €150.20 from your money (Wallet).");
  });

  it("a zero day has nothing else to take", () => {
    ask(ZERO);
    expect(screen.getByRole("dialog")).not.toHaveTextContent("With it goes");
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("Cancel deletes nothing", async () => {
    const { onConfirm, onClose } = ask(PROFIT);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("runs once: while it deletes nothing can be pressed or closed", async () => {
    let answer!: () => void;
    const { onConfirm, onClose } = ask(PROFIT, vi.fn(() => new Promise<void>((resolve) => (answer = resolve))));
    await userEvent.dblClick(screen.getByRole("button", { name: "Delete both" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("button", { name: "Deleting..." })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(dialog.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => answer());
    expect(dialog.getByRole("button", { name: "Delete both" })).toBeEnabled();
  });

  it("cannot be confirmed offline", () => {
    online(false);
    ask(PROFIT);
    expect(screen.getByRole("button", { name: "Delete both" })).toBeDisabled();
  });
});
