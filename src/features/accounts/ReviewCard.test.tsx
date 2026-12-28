import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../i18n";
import type { Transaction } from "../../shared/types/IndexTypes";
import ReviewCard from "./ReviewCard";

// The card on the review step, for a new record and for an edited one. Read at
// 1.000 on Revolut yesterday evening; a 100 expense from it today.

const READ_AT = new Date(2026, 9, 5, 20, 0);
const spent = { id: "t1", userId: "u", type: "expense", amount: 100, categoryId: "c", description: "Shop", date: new Date(2026, 9, 6), createdAt: new Date(2026, 9, 6, 10), updatedAt: new Date(2026, 9, 6, 10), accountId: "revolut" } as Transaction;
const state = vi.hoisted(() => ({ transactions: [] as Transaction[], checkIn: {} as { letGo?: string[]; amounts?: Record<string, number> } }));

vi.mock("./useMoneyAccounts", () => ({
  useMoneyAccounts: () => ({
    accounts: [
      { id: "revolut", name: "Revolut", kind: "bank" },
      { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
    ],
    latest: { at: READ_AT, total: 3000, checkIn: { id: "r1", at: READ_AT.toISOString(), amounts: { revolut: 1000, eurobank: 2000 }, ...state.checkIn } },
    transactions: state.transactions,
  }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the review card", () => {
  it("for a new record: what the card holds, and that less the new amount", () => {
    state.transactions = [spent];
    render(<ReviewCard accountId="revolut" income={false} delta={-50} />);
    // 1.000 − 100 = 900 now; − 50 = 850.
    expect(screen.getByText("€850.00")).toBeInTheDocument();
  });

  it("for an edit: 100 changed to 110 takes 10 more, not 110 more", () => {
    state.transactions = [spent];
    render(<ReviewCard accountId="revolut" income={false} editing={{ original: spent, changed: { ...spent, amount: 110 } }} />);
    expect(screen.getByText("After the change:")).toBeInTheDocument();
    // 1.000 − 110 = 890 — not 900 − 110 = 790.
    expect(screen.getByText("€890.00")).toBeInTheDocument();
    expect(screen.queryByText("€790.00")).toBeNull();
  });

  it("for an edit that moves the record to another card: this one gets its 100 back", () => {
    state.transactions = [spent];
    render(<ReviewCard accountId="revolut" income={false} editing={{ original: spent, changed: { ...spent, accountId: "eurobank" } }} />);
    expect(screen.getByText("€1000.00")).toBeInTheDocument();
  });

  it("for an edit of a record the last reading already holds: corrects that reading too, unless switched off", () => {
    const before = { ...spent, date: new Date(2026, 9, 4), createdAt: new Date(2026, 9, 4, 10) };
    state.transactions = [before];
    const editing = { original: before, changed: { ...before, amount: 80 } };
    const { unmount } = render(<ReviewCard accountId="revolut" income={false} editing={editing} adjust={{ on: true, onChange: () => {} }} />);
    // The reading said 1.000 with the 100 in it: with 80 instead, 1.020.
    expect(screen.getByText("€1020.00")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Correct the .* bank update too/ })).toBeChecked();
    unmount();

    render(<ReviewCard accountId="revolut" income={false} editing={editing} adjust={{ on: false, onChange: () => {} }} />);
    expect(screen.getByText(/the balance doesn’t move/)).toBeInTheDocument();
  });

  it("for an edit that brings back a day once moved past the reading: the reading takes it again", () => {
    // Read at 1.000 with the 100 in it; moved past it, the reading became 1.100 and the card still has 1.000.
    state.checkIn = { amounts: { revolut: 1100, eurobank: 2000 }, letGo: ["t1"] };
    state.transactions = [spent];
    const editing = { original: spent, changed: { ...spent, amount: 80, date: new Date(2026, 9, 4) } };
    const { unmount } = render(<ReviewCard accountId="revolut" income={false} editing={editing} adjust={{ on: true, onChange: () => {} }} />);
    expect(screen.getByText("€1020.00")).toBeInTheDocument();
    unmount();
    // The reading left alone holds 1.100, with nothing taken after it.
    render(<ReviewCard accountId="revolut" income={false} editing={editing} adjust={{ on: false, onChange: () => {} }} />);
    expect(screen.getByText("€1100.00")).toBeInTheDocument();
    state.checkIn = {};
  });
});
