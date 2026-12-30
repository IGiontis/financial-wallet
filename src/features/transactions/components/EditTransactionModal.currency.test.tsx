import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { moneyAt } from "../../../test/moneyAt";
import type { Transaction, UpdateTransactionDTO } from "../../../shared/types/IndexTypes";
import EditTransactionModal from "./EditTransactionModal";

// A fill-up written in euro, corrected by someone who now looks at pounds.

const money = vi.hoisted(() => ({ now: undefined as unknown }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => money.now }));
vi.mock("../../budget/useGoalExpenseEdit", () => ({ useGoalExpenseEdit: () => ({ loading: false, open: false, byHolder: false }) }));
vi.mock("../hooks/usePayees", () => ({ usePayees: () => ({ payees: [] }) }));
vi.mock("../hooks/useTransactions", () => ({ useTransactions: () => ({ data: [] }) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({
  useMoneyAccounts: () => ({ accounts: [], checkIns: [] }),
  useAccountList: () => [{ id: "eb", name: "Eurobank", kind: "bank", main: true }],
}));
vi.mock("../../accounts/AccountPicker", () => ({ default: () => <p>card picker</p> }));
vi.mock("../../accounts/ReviewCard", () => ({ default: () => <p>card effect</p> }));
vi.mock("../../categories/CategoryPicker", () => ({ default: () => null }));

const when = new Date(2026, 9, 14);
const fill = {
  id: "t-1", userId: "u", amount: 71.93, type: "expense", categoryId: "fuel", date: when, description: "Shell", accountId: "eb", createdAt: when, updatedAt: when,
  metadata: { fuelType: "petrol", pricePerUnit: 1.799, quantity: 39.98, totalCost: 71.93 },
} as Transaction;
const categories = [{ id: "fuel", name: "Fuel", icon: "⛽", type: "expense", isDefault: true, userId: "default" } as never];

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  money.now = moneyAt(0.85);
});

async function toDetails() {
  const onSubmit = vi.fn<(id: string, data: UpdateTransactionDTO) => Promise<void>>(async () => {});
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <EditTransactionModal transaction={fill} isOpen onClose={() => {}} categories={categories} onSubmit={onSubmit} />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: i18n.t("common.next") }));
  await user.click(screen.getByRole("button", { name: i18n.t("common.next") }));
  const save = async () => {
    await user.click(screen.getByRole("button", { name: i18n.t("transactions.reviewChanges") }));
    await user.click(screen.getByRole("button", { name: i18n.t("transactions.confirmAndSave") }));
    return onSubmit.mock.calls[0][1];
  };
  return { user, save };
}

describe("a fill-up written in euro, corrected in pounds", () => {
  it("shows the price of a litre in pounds", async () => {
    await toDetails();
    expect(screen.getByDisplayValue("1.529")).toBeInTheDocument();
  });

  it("a new note leaves the money alone, to the cent", async () => {
    const { user, save } = await toDetails();
    await user.type(screen.getByPlaceholderText(i18n.t("common.optionalNote")), "motorway");
    const saved = await save();
    expect(saved).toMatchObject({ amount: 71.93, notes: "motorway", metadata: { pricePerUnit: 1.799, quantity: 39.98, totalCost: 71.93 } });
  });

  it("another quantity is paid at the price in pounds: 50 × £1.529 = £76.45 = 89.94 €", async () => {
    const { user, save } = await toDetails();
    const quantity = screen.getByDisplayValue("39.98");
    await user.clear(quantity);
    await user.type(quantity, "50");
    const saved = await save();
    expect(saved.amount).toBe(89.94);
    expect(saved.metadata).toMatchObject({ quantity: 50, totalCost: 89.94 });
    expect(saved.metadata!.pricePerUnit * 50).toBeCloseTo(89.94, 2);
  });
});
