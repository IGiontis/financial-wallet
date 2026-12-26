import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import GapRecordSheet from "./GapRecordSheet";
import type { GapWrites } from "./gapRecords";

// −73 € on Eurobank: two records of 68 €, a running counter, a check that adds
// up, and one save with both.

const spies = vi.hoisted(() => ({ save: vi.fn(async () => {}) }));
vi.mock("../debts/useDebts", () => ({ useDebts: () => ({ data: [] }) }));
vi.mock("./useGapRecords", () => ({ useSaveGapRecords: () => ({ mutateAsync: spies.save, isPending: false }), gapNewId: () => Math.random().toString(36).slice(2) }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u" } }) }));
// The amount field (`MoneyInput`) asks the converter for the display currency; the sheet itself is handed the base one.
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR", displayCurrency: "EUR" }) }));
vi.mock("../../shared/components/DateField", () => ({
  DateField: ({ id, value, onChange, invalid }: { id?: string; value: string; onChange: (v: string) => void; invalid?: boolean }) => <input id={id} aria-invalid={invalid} value={value} onChange={(e) => onChange(e.target.value)} />,
}));

// No delay between keys: the machine these run on is busy, and the typing is not what is tested.
const userEvent = userEventBase.setup({ delay: null });
const fmt = (n: number) => `€${n.toFixed(2)}`;
const accounts = [
  { id: "euro", name: "Eurobank", kind: "bank" as const, main: true },
  { id: "cash", name: "Cash", kind: "cash" as const },
];
const categories = [{ id: "food", name: "Food", type: "expense", icon: "🍔" }] as never[];

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

/** Opens one of the sheet's lists and picks from it. */
const pick = async (field: string, option: string) => {
  await userEvent.click(screen.getByLabelText(field));
  await userEvent.click(screen.getByRole("option", { name: option }));
};

describe("several records for one difference", () => {
  it("counts down what is left, reviews, and saves them together", async () => {
    render(<GapRecordSheet accountId="euro" accountName="Eurobank" change={-73} categories={categories} accounts={accounts} earliest="2026-10-30" baseCurrency="EUR" formatCurrency={fmt} onClose={() => {}} now={new Date(2026, 10, 3, 18)} />);

    const amount = screen.getByLabelText("Amount");
    // Starts on the whole difference.
    expect(amount).toHaveValue("73.00");
    await userEvent.clear(amount);
    await userEvent.type(amount, "18");
    await pick("Category", "Food");
    await userEvent.click(screen.getByRole("button", { name: "Add it to the list" }));
    expect(screen.getByText("−€55.00")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Moved to another of my cards" }));
    // WHERE before HOW MUCH: the other account is asked above the amount.
    expect(screen.getByLabelText("To which account").compareDocumentPosition(screen.getByLabelText("Amount")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.clear(screen.getByLabelText("Amount"));
    await userEvent.type(screen.getByLabelText("Amount"), "50");
    await pick("To which account", "Cash");
    await userEvent.click(screen.getByRole("button", { name: "Add it to the list" }));
    expect(screen.getByText("−€5.00")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    // The check: difference = records + what is left.
    expect(screen.getByText("−€73.00")).toBeInTheDocument();
    expect(screen.getByText("−€68.00")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save 2 records" }));

    expect(spies.save).toHaveBeenCalledTimes(1);
    const writes = (spies.save.mock.calls[0] as unknown as [GapWrites])[0];
    expect(writes.transactions).toHaveLength(1);
    expect(writes.transactions[0].data).toMatchObject({ type: "expense", amount: 18, categoryId: "food", accountId: "euro", inReading: true });
    expect(writes.transfers.map((h) => [h.type, h.accountId, h.amount])).toEqual([
      ["expense", "euro", 50],
      ["income", "cash", 50],
    ]);
  }, 30_000);

  it("a refused record names what is missing under the field that misses it, one kind at a time", async () => {
    render(<GapRecordSheet accountId="euro" accountName="Eurobank" change={-73} categories={categories} accounts={accounts} earliest="2026-10-30" baseCurrency="EUR" formatCurrency={fmt} onClose={() => {}} now={new Date(2026, 10, 3, 18)} />);
    const add = () => userEvent.click(screen.getByRole("button", { name: "Add it to the list" }));
    const red = () => [...document.querySelectorAll(".is-invalid, [aria-invalid=true]")].map((el) => el.id);
    // What it needs is written in the field's own group.
    const said = (id: string) => [...document.getElementById(id)!.parentElement!.querySelectorAll(".invalid-feedback")].map((el) => el.textContent).join("");
    expect(red()).toEqual([]);

    await add();
    expect(red()).toEqual(["gap-category"]);
    expect(said("gap-category")).toBe(i18n.t("accounts.gap.pickCategory"));

    await userEvent.click(screen.getByRole("radio", { name: "Moved to another of my cards" }));
    expect(red()).toEqual(["gap-other"]);
    expect(said("gap-other")).toBe(i18n.t("accounts.gap.needOtherAccount"));

    await userEvent.clear(screen.getByLabelText("Amount"));
    expect(red()).toEqual(["gap-amount"]);
    expect(said("gap-amount")).toBe(i18n.t("accounts.gap.needAmount"));

    await userEvent.type(screen.getByLabelText("Amount"), "5");
    await userEvent.clear(screen.getByLabelText("Date"));
    expect(red()).toEqual(["gap-date"]);
    expect(said("gap-date")).toBe(i18n.t("validation.dateRequired"));
  });

  it("warns once the records go past the difference", async () => {
    render(<GapRecordSheet accountId="euro" accountName="Eurobank" change={-10} categories={categories} accounts={accounts} baseCurrency="EUR" formatCurrency={fmt} onClose={() => {}} now={new Date(2026, 10, 3, 18)} />);
    await userEvent.clear(screen.getByLabelText("Amount"));
    await userEvent.type(screen.getByLabelText("Amount"), "15");
    await pick("Category", "Food");
    await userEvent.click(screen.getByRole("button", { name: "Add it to the list" }));
    expect(screen.getByText(/come to more than the difference: the update will show \+€5.00/)).toBeInTheDocument();
  }, 30_000);
});
