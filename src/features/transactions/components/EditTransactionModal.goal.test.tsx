import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import type { Transaction, UpdateTransactionDTO } from "../../../shared/types/IndexTypes";
import type { LockState } from "../hooks/useRecordLocks";
import EditTransactionModal from "./EditTransactionModal";

// An expense a goal still open paid, corrected: its money opens, the goal's records go with it, and the check says what the goal
// pays now. The figures themselves are `goalExpenseEdit.test.ts`; the trip has 620 left after the hotel's 180.

vi.mock("../hooks/usePayees", () => ({ usePayees: () => ({ payees: [] }) }));
vi.mock("../hooks/useTransactions", () => ({ useTransactions: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, baseCurrency: "EUR", displayCurrency: "EUR", convert: (n: number) => n, convertToBase: (n: number) => n }),
}));
const held = vi.hoisted(() => ({ checkIns: [] as { id: string; at: string; amounts: Record<string, number> }[] }));
const accounts = [
  { id: "eb", name: "Eurobank", kind: "bank", main: true },
  { id: "rv", name: "Revolut", kind: "bank" },
];
vi.mock("../../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ accounts, checkIns: held.checkIns, transactions: [] }), useAccountList: () => accounts }));
vi.mock("../../accounts/useSpendCheck", () => ({ useSpendCheck: () => ({ blocked: false }) }));
vi.mock("../../accounts/AccountPicker", () => ({ default: ({ onChoose }: { onChoose: (id: string) => void }) => <button onClick={() => onChoose("rv")}>use Revolut</button> }));
vi.mock("../../accounts/ReviewCard", () => ({
  default: ({ adjust }: { adjust: { onChange: (on: boolean) => void } }) => (
    <>
      <p>card effect</p>
      <button onClick={() => adjust.onChange(false)}>leave the reading</button>
    </>
  ),
}));
vi.mock("../../categories/CategoryPicker", () => ({ default: () => null }));
const goal = vi.hoisted(() => ({ state: {} as Record<string, unknown>, save: vi.fn() }));
vi.mock("../../budget/useGoalExpenseEdit", () => ({ useGoalExpenseEdit: () => goal.state }));

const when = new Date(2026, 9, 14);
const hotel = { id: "hotel", userId: "u", amount: 180, type: "expense", categoryId: "travel", date: when, description: "Hotel", accountId: "eb", fromGoalId: "trip", fromGoalName: "Trip", fromGoalAmount: 180, createdAt: when, updatedAt: when } as Transaction;
const lock: LockState = { lock: { kind: "goalPaid", goal: "Trip", goalOpen: true, ownMoney: true, payeeLocked: false }, pending: false };

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  goal.save.mockClear();
  held.checkIns = [];
  goal.state = {
    loading: false,
    open: true,
    goal: { id: "trip", name: "Trip" },
    byHolder: false,
    edit: (data: UpdateTransactionDTO) => ({ records: data, before: 180, pays: Math.min(data.amount!, 800), left: 800 - Math.min(data.amount!, 800), moved: [] }),
    save: goal.save,
  };
});

function open(state: LockState = lock) {
  const onSubmit = vi.fn(async () => {});
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <EditTransactionModal transaction={hotel} isOpen onClose={onClose} categories={[{ id: "travel", name: "Travel", type: "expense", isDefault: true, userId: null } as never]} onSubmit={onSubmit} lock={state} />
    </MemoryRouter>,
  );
  return { onSubmit, onClose };
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const amount = () => screen.getByPlaceholderText("0,00");
const type = async (text: string) => {
  await userEvent.clear(amount());
  await userEvent.type(amount(), text);
};

describe("an expense a goal paid, while the goal is open", () => {
  it("its amount changes, the check says what the goal pays now, and the goal's own save writes it", async () => {
    const { onSubmit, onClose } = open();
    await press(/^Next/);
    await press(/^Next/);
    expect(screen.getByRole("note")).toHaveTextContent("What you correct changes in the goal too.");
    expect(amount()).toBeEnabled();
    await type("150");
    await press(i18n.t("transactions.reviewChanges"));
    // 620 + 180 = 800 in it without the hotel; 800 − 150 = 650.
    expect(screen.getByRole("group", { name: "Goal “Trip”" })).toHaveTextContent("It has€800.00It pays−€150.00Left in the goal€650.00");
    await press(i18n.t("transactions.confirmAndSave"));
    expect(goal.save).toHaveBeenCalledOnce();
    expect(goal.save.mock.calls[0][0].records).toMatchObject({ amount: 150 });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("refused for want of a connection: the form stays open with what was typed", async () => {
    goal.save.mockImplementationOnce(() => {
      throw new Error("This action needs a connection: delete");
    });
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    const { onClose } = open();
    await press(/^Next/);
    await press(/^Next/);
    await type("150");
    await press(i18n.t("transactions.reviewChanges"));
    await press(i18n.t("transactions.confirmAndSave"));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Goal “Trip”" })).toHaveTextContent("€150.00");
  });

  it("only its words change: an ordinary save, and nothing said of the goal", async () => {
    const { onSubmit } = open();
    await press(/^Next/);
    await press(/^Next/);
    await userEvent.type(screen.getByPlaceholderText(i18n.t("common.optionalNote")), "two nights");
    await press(i18n.t("transactions.reviewChanges"));
    expect(screen.queryByRole("group", { name: "Goal “Trip”" })).toBeNull();
    await press(i18n.t("transactions.confirmAndSave"));
    expect(goal.save).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("someone who held the money paid it: no card is asked", async () => {
    goal.state = { ...goal.state, byHolder: true };
    open();
    await press(/^Next/);
    expect(screen.queryByText("use Revolut")).toBeNull();
    expect(amount()).toBeEnabled();
  });

  it("nothing can be saved before the goals are in, and a closed goal keeps its money as written", async () => {
    goal.state = { ...goal.state, loading: true, open: false };
    const { onClose } = open();
    expect(onClose).not.toHaveBeenCalled();
    await press(/^Next/);
    expect(screen.getByRole("button", { name: i18n.t("transactions.reviewChanges") })).toBeDisabled();
  });

  it("closed: the amount stays, and it says how to change it", async () => {
    goal.state = { ...goal.state, open: false };
    open({ lock: { ...lock.lock!, goalOpen: false } as LockState["lock"], pending: false });
    await press(/^Next/);
    expect(amount()).toBeDisabled();
    expect(screen.getByRole("note")).toHaveTextContent(/The goal is closed\..*open it again from Goals/);
  });
});

describe("the bank readings a corrected expense goes with", () => {
  /** Two days after the hotel's 180: the reading had counted it. */
  const counted = { id: "r", at: new Date(2026, 9, 16).toISOString(), amounts: { eb: 1000 } };
  const correct = async (state: LockState | undefined, leave = false) => {
    if (!state) goal.state = { ...goal.state, open: false };
    const { onSubmit } = open(state ?? { lock: undefined, pending: false });
    await press(/^Next/);
    await press(/^Next/);
    await type("150");
    await press(i18n.t("transactions.reviewChanges"));
    if (leave) await press("leave the reading");
    await press(i18n.t("transactions.confirmAndSave"));
    return (state ? goal.save.mock.calls[0][2] : (onSubmit.mock.calls as unknown[][])[0][2]) as { moves: { was: Transaction; is: Transaction }[] } | undefined;
  };

  it.each([["its own save", undefined], ["the goal's save", lock]])("one had counted it: %s carries what it was and what it is", async (_name, state) => {
    held.checkIns = [counted];
    const change = await correct(state);
    expect(change?.moves.map(({ was, is }) => [was.amount, is.amount, is.accountId])).toEqual([[180, 150, "eb"]]);
  });

  it("none had counted it: nothing to carry, and no read", async () => {
    held.checkIns = [{ ...counted, at: new Date(2026, 9, 10).toISOString() }];
    expect(await correct(undefined)).toBeUndefined();
  });

  it("switched off on the check step: the reading stays", async () => {
    held.checkIns = [counted];
    expect(await correct(undefined, true)).toBeUndefined();
  });
});
