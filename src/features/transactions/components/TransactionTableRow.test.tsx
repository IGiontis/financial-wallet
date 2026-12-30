import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import type { RecordLock } from "../linkedRecords";
import { getAmountChipStyle, isMoneyIn, onlyMoved, resolveCategory } from "../rowLook";
import { TransactionTableRow } from "./TransactionTableRow";

// The desktop table's row: what it says of each kind of record, and which of its two buttons a linked one may press.

const food = { id: "food", name: "Food", icon: "🍽️", type: "expense" } as Category;
const record = (over: Partial<Transaction>) => ({ id: "t1", userId: "u1", amount: 12.5, type: "expense", categoryId: "food", description: "Lidl", date: new Date(2026, 11, 3), ...over }) as Transaction;

const show = (over: Partial<Transaction> = {}, props: { lock?: RecordLock; orphan?: boolean; locked?: boolean } = {}) => {
  const on = { onView: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
  render(
    <table>
      <tbody>
        <TransactionTableRow tx={record(over)} categories={[food]} formatCurrency={(n) => `£${n.toFixed(2)}`} flash="" lock={props.lock} orphan={!!props.orphan} guard={{ locked: !!props.locked, reason: props.locked ? "offline" : undefined }} {...on} />
      </tbody>
    </table>,
  );
  const [edit, remove] = screen.getAllByRole("button");
  return { on, edit, remove, row: screen.getByRole("row") };
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("a row of the transactions table", () => {
  it("opens on a press, and its buttons do their own work only", async () => {
    const { on, edit, remove } = show();
    await userEvent.click(edit);
    await userEvent.click(remove);
    expect([on.onEdit, on.onDelete, on.onView].map((f) => f.mock.calls.length)).toEqual([1, 1, 0]);
    await userEvent.click(screen.getByText("Lidl"));
    expect(on.onView).toHaveBeenCalledOnce();
  });

  it("signs what was spent and earned, and nothing that only changed account", () => {
    expect(show().row).toHaveTextContent("−£12.50");
    document.body.innerHTML = "";
    expect(show({ type: "income" }).row).toHaveTextContent("+£12.50");
    document.body.innerHTML = "";
    const { row } = show({ transferId: "pair" });
    expect(row).toHaveTextContent("£12.50");
    expect(row).not.toHaveTextContent(/[+−]£/);
  });

  it("keeps a loan's record from being changed here, and a covered expense from being deleted", () => {
    const loan = show({}, { lock: { kind: "debt" } as RecordLock });
    expect([loan.edit, loan.remove].map((b) => b.hasAttribute("disabled"))).toEqual([true, true]);
    document.body.innerHTML = "";
    const covered = show({}, { lock: { kind: "covered" } as RecordLock });
    expect([covered.edit, covered.remove].map((b) => b.hasAttribute("disabled"))).toEqual([false, true]);
  });

  it("lets half a transfer be deleted but not corrected, and holds every transfer while offline", () => {
    const half = show({ transferId: "pair" }, { orphan: true });
    expect([half.edit, half.remove].map((b) => b.hasAttribute("disabled"))).toEqual([true, false]);
    document.body.innerHTML = "";
    expect(show({ transferId: "pair" }, { locked: true }).remove).toBeDisabled();
  });
});

describe("how a record looks", () => {
  it("reads money taken back as money in, and only moved money as neither", () => {
    expect(isMoneyIn(record({ isInvestmentTransaction: true, contributionType: "withdrawal", type: "expense" }))).toBe(true);
    expect(isMoneyIn(record({ isGoalTransaction: true, contributionType: "deposit", type: "income" }))).toBe(false);
    expect([onlyMoved(record({ transferId: "pair" })), onlyMoved(record({}))]).toEqual([true, false]);
  });

  it("gives a goal's record the goal's name and colour whatever its category", () => {
    const goal = record({ isGoalTransaction: true, contributionType: "deposit" });
    expect(resolveCategory(goal, [food])?.id).toBe("__goal__");
    expect(resolveCategory(record({}), [food])).toBe(food);
    expect(getAmountChipStyle(goal).color).toBe("var(--figure-chip-goal)");
    expect(getAmountChipStyle(record({})).color).toBe("var(--figure-chip-expense)");
  });
});
