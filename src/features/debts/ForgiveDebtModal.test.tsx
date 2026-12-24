import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import { ForgiveDebtModal } from "./ForgiveDebtModal";
import { computeDebtStatus } from "./debtsUtils";
import { expectNoErrors } from "../../test/noEarlyErrors";
import type { Debt, DebtForgiveness, DebtPayment } from "../../shared/types/IndexTypes";

// «Forgiven…»: what is still owed is let go of whole, with the day and, if
// given, why.

const update = vi.hoisted(() => vi.fn(async (vars: unknown) => void vars));
vi.mock("./useDebts", () => ({ useUpdateDebt: () => ({ mutateAsync: update, isPending: false }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-toastify", () => ({ toast }));
vi.mock("../../shared/components/DateField", () => ({
  DateField: ({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const euro = (n: number) => `€${n.toFixed(2)}`;
const pay = (id: string, amount: number, date: Date): DebtPayment => ({ id, userId: "u", debtId: "d1", amount, date, createdAt: date });

const rent = { id: "d1", userId: "u", person: "Nikos", direction: "owed_by_me", label: "Rent", amount: 500, date: new Date(2026, 2, 3), createdAt: NOW, updatedAt: NOW } as Debt;
// 120.10 and 79.95 came back: 299.95 of the 500 is left.
const PAID = [pay("p1", 120.1, new Date(2026, 3, 10)), pay("p2", 79.95, new Date(2026, 4, 2))];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  update.mockClear();
  toast.success.mockClear();
});

function open(over: Partial<Debt> = {}, props: { embedded?: boolean; onSaved?: () => void } = {}) {
  const debt = computeDebtStatus({ ...rent, ...over }, PAID, NOW);
  const onClose = vi.fn();
  render(<ForgiveDebtModal debt={debt} formatCurrency={euro} onClose={onClose} {...props} />);
  return { debt, onClose };
}
const forgive = () => screen.getByRole("button", { name: /^Forgive €/ });
const day = () => screen.getByLabelText(/^When/);
const written = () => (update.mock.calls[0][0] as { debtId: string; data: { forgiven: DebtForgiveness } });

describe("what it says first", () => {
  it("who lets go of how much — what is left, not what was lent", () => {
    open();
    expect(screen.getByText("Nikos lets go of the €299.95 still owed. You won't pay it.")).toBeInTheDocument();
    expect(forgive()).toHaveTextContent("Forgive €299.95");
    expect(screen.getByText("No card moves and no transaction is written.")).toBeInTheDocument();
    expect(day()).toHaveValue("2026-09-24");
    expectNoErrors();
  });

  it("turned round for money I lent", () => {
    open({ direction: "owed_to_me" });
    expect(screen.getByText("You let Nikos off the €299.95 still owed. You won't get it.")).toBeInTheDocument();
  });
});

describe("what it writes", () => {
  it("the amount left, the day and the reason — which closes the debt with nothing over", async () => {
    const { debt, onClose } = open();
    await userEvent.clear(day());
    await userEvent.type(day(), "2026-09-20");
    await userEvent.type(screen.getByLabelText("Why (optional)"), "  a birthday present ");
    await userEvent.click(forgive());

    expect(update).toHaveBeenCalledTimes(1);
    expect(written()).toEqual({ debtId: "d1", data: { forgiven: { date: new Date(2026, 8, 20), amount: 299.95, note: "a birthday present" } } });
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Debt with “Nikos” forgiven");
    expect(onClose).toHaveBeenCalledTimes(1);

    // The second way: with it on the debt nothing is owed, and paid back + let go is the 500 lent.
    const after = computeDebtStatus({ ...rent, forgiven: written().data.forgiven }, PAID, NOW);
    expect(after).toMatchObject({ remaining: 0, isSettled: true, paid: debt.paid });
    expect(Math.round((after.paid + written().data.forgiven.amount) * 100)).toBe(50000);
  });

  it("no reason given leaves none, spaces included", async () => {
    open();
    await userEvent.type(screen.getByLabelText("Why (optional)"), "   ");
    await userEvent.click(forgive());
    expect(written().data.forgiven).toEqual({ date: new Date(2026, 8, 24), amount: 299.95 });
  });

  it("a double press forgives once", async () => {
    open();
    await userEvent.dblClick(forgive());
    expect(update).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("closes without waiting for the server", async () => {
    update.mockImplementationOnce(() => new Promise(() => {}));
    const { onClose } = open();
    await userEvent.click(forgive());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("what it refuses", () => {
  it("a day still to come, said at once", async () => {
    const { onClose } = open();
    await userEvent.clear(day());
    await userEvent.type(day(), "2026-09-25");
    expect(screen.getByText(/can't be dated in the future/)).toBeInTheDocument();
    await userEvent.click(forgive());
    expect(update).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("no day, said once it is pressed — and goes on when there is one", async () => {
    const { onClose } = open();
    await userEvent.clear(day());
    expect(screen.queryByText("Date is required")).not.toBeInTheDocument();
    await userEvent.click(forgive());
    expect(screen.getByText("Date is required")).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.type(day(), "2026-09-24");
    await userEvent.click(forgive());
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("Cancel writes nothing", async () => {
    const { onClose } = open();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
  });
});

it("as a step of another dialog it opens none of its own, and a save is told apart from Cancel", async () => {
  const onSaved = vi.fn();
  const { onClose } = open({}, { embedded: true, onSaved });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(forgive());
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});
