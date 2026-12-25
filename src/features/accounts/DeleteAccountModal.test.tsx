import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// The dialog on its own: what it hands over, and what holds its delete back.
// The figures and the write are `goalPlacing.test.ts` and `AccountsPage.test.tsx`.

const CARDS = vi.hoisted(() => [{ id: "alpha", name: "Alpha", kind: "bank", main: true }, { id: "cash", name: "Cash", kind: "cash" }]);
const TRIP = vi.hoisted(() => ({ id: "g", name: "Trip", totalSaved: 40, totalCovered: 0 }));
const state = vi.hoisted(() => ({ goals: { data: [] as unknown[], missing: false }, locked: false }));

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));
vi.mock("../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: state.locked, reason: state.locked ? "No connection" : undefined }) }));
vi.mock("../budget/useInvestments", () => ({ useInvestmentGoals: () => state.goals }));
vi.mock("./useMoneyAccounts", () => {
  const kept = { id: "t", userId: "u1", type: "investment", goalId: "g", accountId: "cash", amount: 40, contributionType: "deposit", isInvestmentTransaction: true, isGoalTransaction: true, date: new Date(2027, 0, 3), categoryId: "", description: "" };
  return { useMoneyAccounts: () => ({ accounts: CARDS, checkIns: [], transactions: [kept] }) };
});

import i18n from "../../i18n";
import DeleteAccountModal from "./DeleteAccountModal";
import type { MoneyAccount } from "./accountsUtils";

const open = (account = CARDS[1]) => {
  const onConfirm = vi.fn();
  render(<DeleteAccountModal account={account as MoneyAccount} onConfirm={onConfirm} onClose={() => {}} />);
  return { onConfirm, button: screen.getByRole("button", { name: "Delete" }) };
};

beforeAll(() => i18n.changeLanguage("en"));
beforeEach(() => {
  state.goals = { data: [TRIP], missing: false };
  state.locked = false;
});

describe("DeleteAccountModal", () => {
  it("hands over each goal with its answer", async () => {
    const { onConfirm, button } = open();
    await userEvent.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "Alpha" }));
    await userEvent.click(button);
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ goals: [TRIP], places: { g: "alpha" } });
  });

  it("goals not loaded yet: no delete that would skip the question", () => {
    state.goals = { data: [], missing: true };
    expect(open().button).toBeDisabled();
  });

  it("a card that keeps nothing does not wait for the goals, and hands over no answers", async () => {
    state.goals = { data: [], missing: true };
    const { onConfirm, button } = open(CARDS[0]);
    expect(screen.queryByRole("radio")).toBeNull();
    await userEvent.click(button);
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith();
  });

  it("offline: says why and does not delete", () => {
    state.locked = true;
    expect(open().button).toBeDisabled();
    expect(screen.getByText("No connection")).toBeInTheDocument();
  });
});
