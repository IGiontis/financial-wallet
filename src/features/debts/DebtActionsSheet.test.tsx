import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import { DebtActionsSheet } from "./DebtActionsSheet";
import { computeDebtStatus } from "./debtsUtils";
import { resetPendingRecords } from "../../shared/utils/pendingRecords";
import type { Debt, DebtPayment } from "../../shared/types/IndexTypes";

// «Actions» of one debt: change it, let it go or take that back, and delete
// it — an open one with its money, a closed one without. (The open debt's
// ordinary delete, card by card, is in DebtPersonPage's tests.)

const api = vi.hoisted(() => ({ update: vi.fn(), remove: vi.fn(), removeClosed: vi.fn() }));
vi.mock("./useDebts", () => ({
  useUpdateDebt: () => ({ mutateAsync: api.update, isPending: false }),
  useDeleteDebt: () => ({ mutateAsync: api.remove, isPending: false }),
  useDeleteClosedDebts: () => ({ mutateAsync: api.removeClosed, isPending: false }),
}));
const held = vi.hoisted(() => ({ transactions: [] as unknown[] | undefined, accounts: [] as unknown[], covered: {} as Record<string, unknown> }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: held.transactions }) }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => held.accounts }));
vi.mock("../budget/useCoveredLink", () => ({ useCoveredLink: (debt: unknown) => (debt ? held.covered : { link: undefined, goalName: undefined, ready: true }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("react-toastify", () => ({ toast }));
// The loan form has its own tests; here, only what it hands back.
vi.mock("./AddDebtModal", () => ({
  default: ({ onSaved, onDelete, onClose }: { onSaved: (saved: { person: string }) => void; onDelete: () => void; onClose: () => void }) => (
    <>
      <p>the loan form</p>
      <button onClick={() => onSaved({ person: " Nikos " })}>save as it was</button>
      <button onClick={() => onSaved({ person: "Maria" })}>save as Maria</button>
      <button onClick={onDelete}>its bin</button>
      <button onClick={onClose}>its cancel</button>
    </>
  ),
}));

const userEvent = userEventBase.setup({ delay: null });
const AT = new Date(2026, 2, 3);
const rent = { id: "d1", userId: "u", person: "Nikos", direction: "owed_by_me", label: "Rent", amount: 500, date: AT, createdAt: AT, updatedAt: AT } as Debt;
const pay = (id: string, amount: number): DebtPayment => ({ id, userId: "u", debtId: "d1", amount, date: new Date(2026, 3, 10), createdAt: AT });
const cash = (id: string, type: "income" | "expense", amount: number, accountId: string | undefined, over: object = {}) => ({ id, userId: "u", type, amount, accountId, debtId: "d1", debtPart: "principal", date: AT, createdAt: AT, updatedAt: AT, categoryId: "debt", description: "", ...over });

const online = (value: boolean) => Object.defineProperty(navigator, "onLine", { value, configurable: true });
beforeAll(async () => {
  // jsdom has no matchMedia; the date field asks it whether the screen is narrow.
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  api.update.mockReset().mockResolvedValue(undefined);
  api.remove.mockReset().mockResolvedValue(undefined);
  api.removeClosed.mockReset().mockResolvedValue({ debtIds: ["d1"] });
  Object.values(toast).forEach((t) => t.mockReset());
  held.transactions = [];
  held.accounts = [{ id: "rev", name: "Revolut", kind: "bank" }];
  held.covered = { link: undefined, goalName: undefined, ready: true };
});
afterEach(() => {
  online(true);
  act(() => resetPendingRecords());
});

function open(over: Partial<Debt> = {}, payments: DebtPayment[] = []) {
  const said = { onClose: vi.fn(), onRenamed: vi.fn(), onDeleted: vi.fn() };
  render(<DebtActionsSheet debt={computeDebtStatus({ ...rent, ...over }, payments)} knownPeople={[]} formatCurrency={(n) => `€${n.toFixed(2)}`} {...said} />);
  return said;
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const toDelete = () => press(/Delete loan/);
const FORGIVEN = { date: new Date(2026, 4, 1), amount: 300 };

describe("what the menu offers", () => {
  it("an open debt can be let go; there is nothing to take back", () => {
    open({ label: undefined });
    expect(screen.getByText("Actions · They lent me")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Forgiven…/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Take back/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/kept in the Archive/)).not.toBeInTheDocument();
  });

  it("a paid-off one says where it is kept, and cannot be let go", () => {
    open({}, [pay("p1", 500)]);
    expect(screen.getByText("Closed: kept in the Archive with its full history.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Forgiven…|Take back/ })).not.toBeInTheDocument();
  });

  it("a refunded one cannot be taken back: its goal and its expense went with it", () => {
    open({ forgiven: { ...FORGIVEN, refund: true } });
    expect(screen.queryByRole("button", { name: /Take back/ })).not.toBeInTheDocument();
  });

  it("offline it cannot be deleted, and says why", () => {
    online(false);
    open();
    expect(screen.getByRole("button", { name: /Delete loan/ })).toBeDisabled();
    expect(screen.getByText(/Deleting waits for a connection/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Change details/ })).toBeEnabled();
  });
});

describe("letting it go, and taking that back", () => {
  it("forgives what is left, closing the sheet; Cancel comes back to the menu", async () => {
    const { onClose } = open({}, [pay("p1", 200)]);
    await press(/Forgiven…/);
    await press("Cancel");
    expect(screen.getByText("Actions · Rent")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await press(/Forgiven…/);
    await press("Forgive €300.00");
    expect(api.update).toHaveBeenCalledExactlyOnceWith({ debtId: "d1", data: { forgiven: expect.objectContaining({ amount: 300 }) } });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("takes it back whole, once, without waiting for the server", async () => {
    api.update.mockReturnValue(new Promise(() => {}));
    const { onClose } = open({ forgiven: FORGIVEN });
    await userEvent.dblClick(screen.getByRole("button", { name: "Take back the forgiveness" }));
    expect(api.update).toHaveBeenCalledExactlyOnceWith({ debtId: "d1", data: { forgiven: null } });
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("“Forgiven” taken back for “Nikos”");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("changing its details", () => {
  it("saved under another name it says so; under the same one, spaces aside, it does not", async () => {
    const { onClose, onRenamed } = open();
    await press(/Change details/);
    await press("save as it was");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onRenamed).not.toHaveBeenCalled();
    await press("save as Maria");
    expect(onRenamed).toHaveBeenCalledExactlyOnceWith("Maria");
  });

  it("the form's bin leads to the question, not to a delete", async () => {
    open();
    await press(/Change details/);
    await press("its bin");
    expect(screen.queryByText("the loan form")).not.toBeInTheDocument();
    expect(screen.getByText(/every repayment against it\?/)).toBeInTheDocument();
    expect(api.remove).not.toHaveBeenCalled();
  });
});

describe("deleting an open debt", () => {
  it("one that moved money with no card named says so", async () => {
    held.accounts = [];
    held.transactions = [cash("debt_d1", "income", 500, undefined)];
    open();
    await toDelete();
    expect(within(screen.getByRole("alert")).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["No card: came in +€500.00 · 1 record"]);
  });

  it("money of a deleted card has its own line, apart from the main card's", async () => {
    held.transactions = [cash("debt_d1", "income", 500, "gone"), cash("debtpay_p1", "expense", 120, undefined)];
    open({}, [pay("p1", 120)]);
    await toDelete();
    // Only the 120 come back to Revolut.
    expect(within(screen.getByRole("alert")).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Revolut: went out −€120.00 · 1 record", "Deleted card: came in +€500.00 · 1 record"]);
  });

  it("waits until the records are here, rather than say there are none", async () => {
    held.transactions = undefined;
    open();
    await toDelete();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("one that paid part of a goal waits for the goal, then names what goes with it", async () => {
    held.covered = { link: undefined, goalName: undefined, ready: false };
    open({ forGoalId: "g1" });
    await toDelete();
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for the goal and the expense");
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("takes the goal's deposit and its expense along, the expense counted on its card", async () => {
    held.covered = { link: { contribution: { id: "c1", amount: 550 }, expense: { id: "x1", amount: 550 } }, goalName: "Holiday", ready: true };
    held.transactions = [cash("x1", "expense", 550, "rev", { debtId: undefined, debtPart: undefined }), cash("coffee", "expense", 3, "rev", { debtId: undefined, debtPart: undefined })];
    open({ forGoalId: "g1", amount: 550 }, [pay("p1", 50)]);
    await toDelete();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("The €550.00 deposit in «Holiday» goes with it.");
    expect(dialog).toHaveTextContent("So does the €550.00 expense written when they paid.");
    expect(within(screen.getByRole("alert")).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Revolut: went out −€550.00 · 1 record"]);
    await press("Delete");
    expect(api.remove).toHaveBeenCalledExactlyOnceWith({ debtId: "d1", paymentIds: ["p1"], covered: { contributionId: "c1", expenseId: "x1" } });
  });

  it("done: said, closed, and the page told", async () => {
    const { onClose, onDeleted } = open();
    await toDelete();
    await press("Delete");
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Debt with “Nikos” deleted");
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.removeClosed).not.toHaveBeenCalled();
  });

  it("refused: the debt stays in front, nothing is said to have gone, and it can be tried again", async () => {
    api.remove.mockRejectedValueOnce(new Error("refused"));
    const { onClose, onDeleted } = open();
    await toDelete();
    await press("Delete");
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled());
    expect(toast.success).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("runs once, and until it answers there is no way back or out", async () => {
    let answer!: () => void;
    api.remove.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    const { onClose } = open();
    await toDelete();
    await userEvent.dblClick(screen.getByRole("button", { name: "Delete" }));
    expect(api.remove).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Deleting..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByText(/every repayment against it\?/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => answer());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("deleting a closed debt", () => {
  it("counts its repayments and the records that stay, and deletes the debt alone", async () => {
    // Two repayments; three of its records are in Transactions, a fourth already cut loose, a coffee not its own.
    held.transactions = [cash("debt_d1", "income", 500, "rev"), cash("debtpay_p1", "expense", 300, "rev"), cash("debtpay_p2", "expense", 200, "rev"), cash("old", "expense", 9, "rev", { debtKept: true }), cash("coffee", "expense", 3, "rev", { debtId: undefined })];
    const { onClose, onDeleted } = open({}, [pay("p1", 300), pay("p2", 200)]);
    await toDelete();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("1 debt and its repayment records (2) are deleted.");
    expect(dialog).toHaveTextContent("Their money stays in Transactions (3): no card balance and no total changes.");
    expect(dialog).not.toHaveTextContent("paid part of a goal");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await press("Delete");
    expect(api.removeClosed).toHaveBeenCalledExactlyOnceWith(["d1"]);
    expect(api.remove).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("1 debt deleted — its money stayed in Transactions.");
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("one that paid part of a goal says the deposit and the expense stay", async () => {
    open({ forGoalId: "g1" }, [pay("p1", 500)]);
    await toDelete();
    expect(screen.getByRole("dialog")).toHaveTextContent("the goal deposit and the expense stay, no longer linked to the debt");
  });

  it("Cancel goes back to the menu and deletes nothing", async () => {
    const { onClose } = open({}, [pay("p1", 500)]);
    await toDelete();
    await press("Cancel");
    expect(screen.getByText("Actions · Rent")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(api.removeClosed).not.toHaveBeenCalled();
  });
});
