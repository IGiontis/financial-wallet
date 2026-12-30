import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import AddTransactionModal from "./AddTransactionModal";
import EditTransactionModal from "./EditTransactionModal";
import { TransactionReviewBody } from "./TransactionReviewBody";
import { pickFrom } from "../../../test/selectField";
import type { Category, CreateTransactionDTO, Transaction } from "../../../shared/types/IndexTypes";

// The last step of the new and the edit wizard: the answers read back, each once, the figure with its word.

const page = vi.hoisted(() => ({ category: "food" }));
const CATEGORIES = [
  { id: "food", name: "Groceries", icon: "🛒", type: "expense" },
  { id: "fuel", name: "Fuel", icon: "⛽", type: "expense" },
  { id: "pay", name: "Salary", icon: "💼", type: "income" },
] as Category[];

vi.mock("../../budget/useGoalExpenseEdit", () => ({ useGoalExpenseEdit: () => ({ loading: false, open: false, byHolder: false }) }));
vi.mock("../../budget/useInvestments", async (original) => ({ ...(await original<object>()), useInvestmentGoals: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/usePendingRecords", () => ({ usePendingRecords: () => ({ busy: () => false }) }));
vi.mock("../hooks/usePayees", () => ({ usePayees: () => ({ payees: [] }) }));
vi.mock("../hooks/useTransactions", () => ({ useTransactions: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, baseCurrency: "EUR", displayCurrency: "EUR", convert: (n: number) => n, convertToBase: (n: number) => n }),
}));
vi.mock("../../accounts/useMoneyAccounts", () => ({
  useMoneyAccounts: () => ({ accounts: [], checkIns: [] }),
  useAccountList: () => [{ id: "eb", name: "Eurobank", kind: "bank", main: true }],
}));
vi.mock("../../accounts/AccountPicker", () => ({ default: ({ onChoose }: { onChoose: (id: string) => void }) => <button onClick={() => onChoose("eb")}>pick Eurobank</button> }));
vi.mock("../../accounts/ReviewCard", () => ({ default: () => <p>card effect</p> }));
vi.mock("../../categories/CategoryPicker", () => ({
  default: ({ categories, onChange }: { categories: Category[]; onChange: (id: string, c: Category) => void }) => <button onClick={() => onChange(page.category, categories.find((c) => c.id === page.category)!)}>pick category</button>,
}));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 24, 12)); // Thursday
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());

const TODAY = "Date: Thu 24 Dec 2026";
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const boxes = () => screen.queryAllByRole("term").map((term) => `${term.textContent}: ${term.nextElementSibling!.textContent!.replace(/\u00a0/g, " ")}`);
/** The figure on the review, with the word under it. */
const figure = (text: string) => screen.getByText(text).nextElementSibling;

/** The new wizard, up to its details step. */
async function openNew(kind: "Expense" | "Income", category: string) {
  page.category = category;
  const onSubmit = vi.fn<(data: CreateTransactionDTO) => Promise<void>>(async () => {});
  render(
    <MemoryRouter>
      <AddTransactionModal isOpen onClose={() => {}} categories={CATEGORIES} onSubmit={onSubmit} />
    </MemoryRouter>,
  );
  await click(new RegExp(`^${kind}`));
  await click("pick category");
  await click("pick Eurobank");
  return onSubmit;
}
const payee = (name: string) => userEvent.type(screen.getByPlaceholderText("Type or pick a payee"), name);
const notes = () => screen.getByPlaceholderText(i18n.t("common.optionalNote"));

describe("the new wizard's review", () => {
  it("an expense: name, category and amount once on top, the day in its box, the figure with its word, the card before it", async () => {
    const onSubmit = await openNew("Expense", "food");
    await userEvent.type(screen.getByPlaceholderText("0,00"), "12,5");
    await payee("Lidl");
    await click("Review transaction");

    expect(screen.getAllByText(/Lidl/)).toHaveLength(1);
    expect(screen.getByText("Groceries")).toBeInTheDocument();
    expect(screen.getAllByText(/24 Dec/)).toHaveLength(1);
    expect(screen.getAllByText(/€12\.50/)).toHaveLength(1);
    expect(figure("−€12.50")).toHaveTextContent("Amount going out");
    // WHERE before HOW MUCH.
    expect(screen.getByText("card effect").compareDocumentPosition(screen.getByText("−€12.50"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(boxes()).toEqual([TODAY]);
    expect(screen.queryByRole("heading", { name: "The fill-up" })).toBeNull();

    await click("Confirm & save");
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ amount: 12.5, type: "expense", categoryId: "food", description: "Lidl", accountId: "eb" });
  });

  it("an income: comes in, and its notes in a box", async () => {
    await openNew("Income", "pay");
    await userEvent.type(screen.getByPlaceholderText("0,00"), "1200");
    await payee("Work");
    await userEvent.type(notes(), "With the bonus");
    await click("Review transaction");

    expect(figure("+€1200.00")).toHaveTextContent("Amount coming in");
    expect(screen.getByText("Salary")).toBeInTheDocument();
    expect(boxes()).toEqual([TODAY, "Notes: With the bonus"]);
  });

  it("fuel: the fill-up in its own part, and what is read back is what is saved", async () => {
    const onSubmit = await openNew("Expense", "fuel");
    await userEvent.click(screen.getByText(/Add fuel details/));
    await pickFrom(document.getElementById("fuel-type")!, "Petrol");
    await userEvent.type(screen.getByPlaceholderText("0,000"), "1,742");
    // The amount (read only here) and the litres share a placeholder.
    await userEvent.type(screen.getAllByPlaceholderText("0,00").find((field) => !(field as HTMLInputElement).readOnly)!, "28,67");
    await userEvent.type(screen.getByPlaceholderText("e.g. 87450"), "84210");
    await userEvent.type(screen.getByPlaceholderText(i18n.t("transactions.placePlaceholder")), "Lamia");
    await payee("BP");
    await click("Review transaction");

    // By hand: 1.742 × 28.67 = 49.94314.
    expect(figure("−€49.94")).toHaveTextContent("Amount going out");
    expect(screen.getByRole("heading", { name: "The fill-up" })).toBeInTheDocument();
    expect(boxes()).toEqual([TODAY, "Fuel type: Petrol", "Quantity: 28.67 L", expect.stringMatching(/^Price \/ L: .*1\.742/), "Odometer: 84,210 km", "Place: Lamia"]);

    await click("Confirm & save");
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ amount: 49.94, metadata: { fuelType: "petrol", quantity: 28.67, pricePerUnit: 1.742, totalCost: 49.94, odometer: 84210, place: "Lamia" } });
  });

  it("fuel with no details: an expense like any other", async () => {
    await openNew("Expense", "fuel");
    await userEvent.type(screen.getByPlaceholderText("0,00"), "20");
    await payee("BP");
    await click("Review transaction");
    expect(screen.getByText("−€20.00")).toBeInTheDocument();
    expect(boxes()).toEqual([TODAY]);
  });
});

describe("the edit wizard's review", () => {
  const day = new Date(2026, 11, 23);
  const stored = (extra: Partial<Transaction>) => ({ id: "t", userId: "u", amount: 10, type: "expense", categoryId: "food", description: "Lidl", accountId: "eb", date: day, createdAt: day, updatedAt: day, ...extra }) as Transaction;

  async function openEdit(transaction: Transaction) {
    render(
      <MemoryRouter>
        <EditTransactionModal transaction={transaction} isOpen onClose={() => {}} categories={CATEGORIES} onSubmit={vi.fn(async () => {})} />
      </MemoryRouter>,
    );
    await click("Next");
    await click("Next");
  }

  it("reads back the record as it will be, not as it was", async () => {
    await openEdit(stored({ type: "income", categoryId: "pay", description: "Work", amount: 1200, notes: "Old" }));
    const amount = screen.getByPlaceholderText("0,00");
    await userEvent.clear(amount);
    await userEvent.type(amount, "1250");
    await userEvent.clear(notes());
    await click("Review changes");

    expect(figure("+€1250.00")).toHaveTextContent("Amount coming in");
    expect(screen.queryByText(/1200/)).toBeNull();
    expect(screen.getByText("Salary")).toBeInTheDocument();
    expect(screen.getByText("card effect")).toBeInTheDocument();
    // The notes were emptied: no box for them.
    expect(boxes()).toEqual(["Date: Wed 23 Dec 2026"]);
  });

  it("fuel: the stored fill-up and the new note; a place that is the payee is not said again", async () => {
    await openEdit(stored({ categoryId: "fuel", description: "BP", amount: 49.94, metadata: { fuelType: "petrol", quantity: 28.67, pricePerUnit: 1.742, totalCost: 49.94, place: "BP" } }));
    await userEvent.type(notes(), "Full tank");
    await click("Review changes");

    expect(figure("−€49.94")).toHaveTextContent("Amount going out");
    expect(screen.getAllByText("BP")).toHaveLength(1);
    expect(boxes()).toEqual(["Date: Wed 23 Dec 2026", "Notes: Full tank", "Fuel type: Petrol", "Quantity: 28.67 L", expect.stringMatching(/^Price \/ L: .*1\.742/)]);
  });
});

describe("one record, read back", () => {
  it("is tied to something with nowhere to go: said, not a link", () => {
    render(<TransactionReviewBody icon="" name="Laptop" meta="Thu" amount="€5.00" tied={{ title: "Goal: Laptop", why: "It paid all of it" }} />);
    expect(screen.getByText("Goal: Laptop")).toHaveTextContent("It paid all of it");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("term")).toBeNull();
  });

  it("two boxes in a row; one left over takes the whole row, and so do the notes", () => {
    const fact = (label: string) => ({ label, value: "x" });
    const wide = () => screen.getAllByRole("term").filter((term) => /wide/.test(term.parentElement!.className)).map((term) => term.textContent);
    const { rerender } = render(<TransactionReviewBody icon="" name="x" amount="€5.00" facts={[fact("A"), fact("B")]} notes="n" />);
    expect(wide()).toEqual(["Notes"]);
    rerender(<TransactionReviewBody icon="" name="x" amount="€5.00" facts={[fact("A"), fact("B"), fact("C")]} notes="n" />);
    expect(wide()).toEqual(["C", "Notes"]);
  });
});
