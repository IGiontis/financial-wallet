import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { GoalPartPaidModal } from "./GoalPartPaidModal";

// The ✓ of a paid part, pressed again: it shows what was paid and asks what to change. The money of a correction is
// `goalExpenseEdit.test.ts`; here, which window follows each answer, what is sent, and the way back.

const sent = vi.hoisted(() => ({ write: vi.fn(), remove: vi.fn(), toast: vi.fn() }));
vi.mock("../useInvestments", () => ({ useGoalMoney: () => ({}), useUpdateGoal: () => ({}) }));
vi.mock("../../../shared/utils/saveWithoutWaiting", () => ({ saveWithoutWaiting: async (_m: unknown, vars: unknown) => void sent.write(vars) }));
vi.mock("react-toastify", () => ({ toast: { success: sent.toast, error: vi.fn() } }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({ useAccountList: () => [{ id: "revolut", name: "Revolut", kind: "bank" }] }));
vi.mock("../../transactions/hooks/useRecordLocks", () => ({ useRecordLocks: () => () => ({}) }));
vi.mock("../../transactions/hooks/useTransactionChanges", () => ({ useTransactionChanges: () => ({ update: vi.fn(), remove: (tx: Transaction, close: () => void) => (sent.remove(tx.id), close()) }) }));
const store = vi.hoisted(() => ({ transactions: [] as unknown[] }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: store.transactions }), useCategories: () => ({ data: [] }) }));
vi.mock("../../transactions/components/EditTransactionModal", () => ({
  default: ({ transaction, onClose }: { transaction: Transaction; onClose: () => void }) => (
    <div role="dialog" aria-label="editor">
      {transaction.description}
      <button onClick={onClose}>leave</button>
      <button
        onClick={() => {
          celebrateSave({ kind: "edit", collection: "transactions", id: transaction.id });
          onClose();
        }}
      >
        store
      </button>
    </div>
  ),
}));

const expense = (id: string, amount: number, day: number, goalPartId = "ship") =>
  ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, date: new Date(2026, 9, day), accountId: "revolut", fromGoalId: "trip", fromGoalAmount: amount, goalPartId }) as Transaction;
const ship = { id: "ship", label: "Ship", min: 120, max: 160, done: true };
const trip = { id: "trip", name: "Trip", parts: [ship, { id: "rooms", label: "Rooms", min: 600, max: 760 }] } as unknown as InvestmentGoalWithStats;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.clearAllMocks();
  store.transactions = [expense("ferry", 138, 15), expense("hotel", 300, 16, "rooms")];
});

function open(done = true, paid = 138) {
  const onClose = vi.fn();
  render(<GoalPartPaidModal goal={trip} row={{ part: { ...ship, done }, paid, done }} onClose={onClose} />);
  return onClose;
}
const press = (name: RegExp | string) => userEvent.click(screen.getByRole("button", { name }));
const vars = () => sent.write.mock.calls[0][0];

describe("a ✓ pressed again", () => {
  it("shows the payment, and changes nothing by itself", async () => {
    const onClose = open();
    const paid = screen.getByRole("radiogroup", { name: "Which expense?" });
    expect(within(paid).getAllByRole("radio")).toHaveLength(1);
    expect(paid).toHaveTextContent(/ferry.*15 Oct 2026 · Revolut.*€138\.00/);
    // The window's × says it too: the one of the footer.
    await userEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(sent.write).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("«I will pay more»: only the ✓ goes", async () => {
    const onClose = open();
    await press(/I will pay more/);
    expect(vars()).toEqual({ goalId: "trip", data: { parts: [{ id: "ship", label: "Ship", min: 120, max: 160 }, trip.parts![1]] } });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("«wrong»: the expense's own editor; left, it comes back here — saved, it does not", async () => {
    const onClose = open();
    await press(/I wrote something wrong/);
    expect(await screen.findByRole("dialog", { name: "editor" })).toHaveTextContent("ferry");
    await press("leave");
    expect(onClose).not.toHaveBeenCalled();
    await press(/I wrote something wrong/);
    await userEvent.click(await screen.findByRole("button", { name: "store" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("«wasn't for this»: moves to another part, its ✓ off with the last expense, and no money with it", async () => {
    open();
    await press(/It wasn't for “Ship”/);
    // Not the part it is in.
    expect(screen.queryByRole("button", { name: "Ship" })).toBeNull();
    await press("Rooms");
    expect(vars().records).toEqual({
      contributions: [],
      transactions: [],
      ties: [],
      parts: [{ id: "ship", label: "Ship", min: 120, max: 160 }, trip.parts![1]],
      refund: { rows: [], changes: [{ id: "ferry", data: { goalPartId: "rooms" } }], contributionChanges: [] },
    });
    expect(sent.toast).toHaveBeenCalledWith("The expense moved to “Rooms”");
  });

  it("to none of the parts, and «Back» from there asks again", async () => {
    open();
    await press(/It wasn't for “Ship”/);
    await press(/Back/);
    await press(/It wasn't for “Ship”/);
    await press(/For none of the parts/);
    expect(vars().records.refund.changes).toEqual([{ id: "ferry", data: { goalPartId: null } }]);
  });

  it("«delete» asks first; cancelled, it comes back here", async () => {
    const onClose = open();
    await press(/Delete the expense/);
    await press("Cancel");
    expect(sent.remove).not.toHaveBeenCalled();
    await press(/Delete the expense/);
    await press("Delete");
    expect(sent.remove).toHaveBeenCalledWith("ferry");
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("paid in more than one go", () => {
  beforeEach(() => {
    store.transactions = [expense("deposit", 50, 10), expense("rest", 88, 15)];
  });

  it("asks which one first, the newest on top; the ✓ stays while something is still paid", async () => {
    open();
    expect(within(screen.getByRole("radiogroup")).getAllByRole("radio").map((r) => r.textContent)).toEqual([expect.stringContaining("rest"), expect.stringContaining("deposit")]);
    await press(/It wasn't for “Ship”/);
    expect(screen.getByText("Pick which expense first")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: /deposit/ }));
    await press(/It wasn't for “Ship”/);
    await press("Rooms");
    expect(vars().records.parts).toBeUndefined();
    expect(vars().records.refund.changes[0].id).toBe("deposit");
  });

  it("not all paid yet: there is no ✓ to take off", () => {
    open(false);
    expect(screen.queryByRole("button", { name: /I will pay more/ })).toBeNull();
    expect(screen.getByRole("dialog")).toHaveTextContent("You have already paid €138.00.");
  });
});
