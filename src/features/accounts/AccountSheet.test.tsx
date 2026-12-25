import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import AccountSheet from "./AccountSheet";
import type { MoneyAccount } from "./accountsUtils";
import type { Transaction } from "../../shared/types/IndexTypes";
import { dateFormat } from "../../shared/utils/dates";

// One card opened: Alpha, read at 1.000,00 on 31 December 2026 at 20:00.

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ displayCurrency: "EUR" }) }));

const ALPHA: MoneyAccount = { id: "alpha", name: "Alpha", kind: "bank" };
const READ_AT = new Date(2026, 11, 31, 20);

let n = 0;
const tx = (description: string, amount: number, date: Date, over: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", amount, categoryId: "c", description, date, createdAt: date, updatedAt: date, accountId: "alpha", ...over }) as Transaction;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function open(movements: Transaction[], over: Partial<Parameters<typeof AccountSheet>[0]> = {}) {
  const calls = { onEdit: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() };
  render(
    <AccountSheet
      account={ALPHA}
      finish="blue"
      holds={1000}
      isMain={false}
      readAt={READ_AT}
      readAmount={1000}
      movements={movements}
      formatCurrency={(v) => `€${v.toFixed(2)}`}
      dateFmt={dateFormat("dayShort", "en")}
      deleteLocked={false}
      {...calls}
      {...over}
    />,
  );
  return calls;
}
/** The rows and the reading's mark, in the order they read. */
const lines = () => [...document.querySelectorAll("[class*=_history_], [class*=_readingMark_]")].map((row) => row.textContent);
/** What stands beside a label at the top. */
const figure = (label: string | RegExp) => screen.queryByText(label, { selector: "dt" })?.nextElementSibling?.textContent;

const MARK = "Updated 31 Dec€1000.00";

describe("what moved the card since it was read", () => {
  it("newest first with the reading in its place, and the rows above it add up to the change", () => {
    open(
      [
        tx("Rent", 400, new Date(2026, 11, 1)),
        // The reading's own day: lunch was written before it, dinner after.
        tx("Lunch", 12, new Date(2026, 11, 31), { createdAt: new Date(2026, 11, 31, 15) }),
        tx("Dinner", 30.2, new Date(2026, 11, 31), { createdAt: new Date(2026, 11, 31, 23) }),
        tx("Salary", 1200, new Date(2027, 0, 2), { type: "income" }),
        tx("Alpha → Cash", 100, new Date(2027, 0, 3), { transferId: "x", transferPart: "out" }),
        tx("Nikos", 50, new Date(2027, 0, 4), { type: "income", debtId: "d", debtPart: "loan" }),
      ],
      { holds: 2119.8 },
    );
    expect(lines()).toEqual(["Nikos4 Jan+€50.00", "Alpha → Cash3 Jan−€100.00", "Salary2 Jan+€1200.00", "Dinner31 Dec−€30.20", MARK, "Lunch31 Dec−€12.00", "Rent1 Dec−€400.00"]);
    // 50 − 100 + 1.200 − 30,20; and from the other side, 2.119,80 − 1.000.
    expect(50 - 100 + 1200 - 30.2).toBeCloseTo(2119.8 - 1000, 10);
    expect(figure("4 records since")).toBe("+€1119.80");
    expect(figure("At the update, 31 Dec")).toBe("€1000.00");
    expect(figure("Holds now (estimate)")).toBe("€2119.80");
  });

  it("money set aside in a goal has not left the card: no sign, and nothing in the change", () => {
    open([tx("Trip", 150, new Date(2027, 0, 3), { isGoalTransaction: true, contributionType: "deposit" }), tx("Bread", 2.5, new Date(2027, 0, 3))], { holds: 997.5 });
    expect(lines()).toContain("Trip3 Jan€150.00");
    expect(figure("2 records since")).toBe("−€2.50");
  });

  it("goal money handed to someone to keep has left it", () => {
    open([tx("Trip", 150, new Date(2027, 0, 3), { isGoalTransaction: true, contributionType: "deposit", heldBy: "Maria" })], { holds: 850 });
    expect(lines()).toContain("Trip3 Jan−€150.00");
    expect(figure("1 record since")).toBe("−€150.00");
  });

  it("an expense a goal paid is one row: from this card's money it takes it, from Maria's hands nothing", () => {
    const day = new Date(2027, 0, 5);
    const spent = (name: string, amount: number, heldBy?: string) => {
      const expense = tx(name, amount, day, { fromGoalId: "g", fromGoalAmount: amount });
      return [expense, tx("Trip", amount, day, { type: "income", isGoalTransaction: true, contributionType: "withdrawal", paidExpenseId: expense.id, heldBy })];
    };
    open([...spent("Tickets", 80), ...spent("Hotel", 60, "Maria")], { holds: 920 });
    expect(lines()).toEqual(expect.arrayContaining(["Tickets5 Jan−€80.00", "Hotel5 Jan€60.00"]));
    expect(screen.queryByText("Trip")).toBeNull();
    // 1.000 − 80.
    expect(figure("2 records since")).toBe("−€80.00");
  });

  it("a transfer it received is a row, with its plus", () => {
    open([tx("Eurobank → Alpha", 100, new Date(2027, 0, 2), { type: "income", transferId: "x", transferPart: "in" })], { holds: 1100 });
    expect(lines()).toEqual(["Eurobank → Alpha2 Jan+€100.00", MARK]);
    // 1.100 − 1.000.
    expect(figure("1 record since")).toBe("+€100.00");
  });

  it("both ends of a transfer on it, the other card deleted: one row that moved nothing", () => {
    const pair = { transferId: "x", accountId: undefined };
    open([tx("Alpha → Old", 100, new Date(2027, 0, 2), { ...pair, transferPart: "out" }), tx("Alpha → Old", 100, new Date(2027, 0, 2), { ...pair, type: "income", transferPart: "in" })]);
    expect(lines()).toEqual(["Alpha → Old2 Jan€100.00", MARK]);
    expect(figure("1 record since")).toBe("€0.00");
  });

  it("an expense partly paid from Maria's hands says what left this card", () => {
    const day = new Date(2027, 0, 5);
    const hotel = tx("Hotel", 100, day, { fromGoalId: "g", fromGoalAmount: 80 });
    open([hotel, tx("Trip", 80, day, { isGoalTransaction: true, contributionType: "withdrawal", paidExpenseId: hotel.id, heldBy: "Maria" })], { holds: 980 });
    // 100 − 80, and 1.000 − 980.
    expect(lines()).toEqual(["Hotel5 Jan−€20.00", MARK]);
    expect(figure("1 record since")).toBe("−€20.00");
  });

  it("amounts that cancel leave a plain zero", () => {
    // 0,1 + 0,2 − 0,3 is a hair above nothing to a computer.
    open([tx("a", 0.1, new Date(2027, 0, 2), { type: "income" }), tx("b", 0.2, new Date(2027, 0, 2), { type: "income" }), tx("c", 0.3, new Date(2027, 0, 2))]);
    expect(figure("3 records since")).toBe("€0.00");
  });
});

describe("what there is to say", () => {
  it("a card no reading has read: its records, and no figure «at the update»", () => {
    open([tx("Bread", 2.5, new Date(2027, 0, 3))], { readAt: undefined, readAmount: undefined, holds: 0 });
    expect(lines()).toEqual(["Bread3 Jan−€2.50"]);
    expect(screen.queryByText(/At the update|since/)).toBeNull();
  });

  it("no records: says so, with the reading still marked", () => {
    open([]);
    expect(lines()).toEqual([MARK]);
    expect(screen.getByText("No records yet.")).toBeInTheDocument();
    expect(figure("0 records since")).toBe("€0.00");
  });

  it("lists 25 and counts the rest, in the change too", () => {
    open(Array.from({ length: 27 }, (_, i) => tx(`r${i}`, 1.1, new Date(2027, 0, 1 + i))));
    expect(lines().filter((l) => l !== MARK)).toHaveLength(25);
    expect(lines()[0]).toContain("r26");
    expect(screen.getByText("+ 2 older")).toBeInTheDocument();
    // 27 × 1,10.
    expect(figure("27 records since")).toBe("−€29.70");
  });

  it("only the card that takes the records with no card says that it does", () => {
    const hint = "Records without a card since the last update count here too.";
    open([]);
    expect(screen.queryByText(hint)).toBeNull();
    open([], { isMain: true });
    expect(screen.getByText(hint)).toBeInTheDocument();
  });
});

describe("its buttons", () => {
  it("«Edit», «Delete» and the ✕ each do their own", async () => {
    const calls = open([]);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(calls.onEdit).toHaveBeenCalledOnce();
    expect(calls.onDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Delete/ }));
    expect(calls.onDelete).toHaveBeenCalledOnce();
    await userEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    expect(calls.onClose).toHaveBeenCalledOnce();
  });

  it("offline, it cannot be deleted", () => {
    open([], { deleteLocked: true });
    expect(screen.getByRole("button", { name: /Delete/ })).toBeDisabled();
  });
});
