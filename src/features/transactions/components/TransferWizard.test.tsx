import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { checkChanges, checkRows, checkText } from "../../../test/formCheck";
import TransferWizard from "./TransferWizard";

// The transfer wizard: from, to, how much, then the check — the only place
// Save is. What is pinned is what it writes: one pair, out of the account
// chosen first and into the second, for the amount typed, and nothing at all
// before the check.

const saved = vi.hoisted(() => ({ calls: [] as unknown[], transactions: [] as unknown[] }));
vi.mock("../hooks/useTransfers", () => ({
  // `saveWithoutWaiting` starts the save with `mutateAsync`; never answered here — the dialog must not wait for it.
  useSaveTransfer: () => ({ mutateAsync: (vars: unknown) => (saved.calls.push(vars), new Promise(() => {})) }),
}));
vi.mock("../../../firebase/firestore", () => ({ newDocId: () => "T1" }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, baseCurrency: "EUR" }) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({
  useMoneyAccounts: () => ({
    accounts: [
      { id: "eb", name: "Eurobank", kind: "bank", main: true },
      { id: "rev", name: "Revolut", kind: "bank" },
      { id: "cash", name: "Cash", kind: "cash" },
    ],
    latest: { at: new Date(2026, 9, 12), checkIn: { id: "c", at: new Date(2026, 9, 12).toISOString(), amounts: { eb: 2000, rev: 900, cash: 50 } } },
    transactions: saved.transactions,
  }),
}));

const renderWizard = () =>
  render(
    <MemoryRouter>
      <TransferWizard onClose={() => {}} />
    </MemoryRouter>,
  );

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  saved.calls.length = 0;
  saved.transactions = [];
});

describe("a transfer, step by step", () => {
  it("writes one pair, out of the first account and into the second, only from the check", async () => {
    renderWizard();
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Revolut/ }));
    // The account it leaves is not offered as where it goes.
    expect(within(dialog).queryByRole("button", { name: /^Revolut/ })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: /^Cash/ }));
    await userEvent.type(within(dialog).getByLabelText("Amount"), "200");
    await userEvent.click(within(dialog).getByRole("button", { name: /Next/ }));
    expect(saved.calls).toHaveLength(0);

    // The check: each account before and after, from what the next update starts from.
    expect(checkText()).toContain("Revolut → Cash€200.00Transfer");
    expect(checkRows().slice(0, 2)).toEqual([
      ["Revolut", "From · €900.00 → €700.00"],
      ["Cash", "To · €50.00 → €250.00"],
    ]);

    await userEvent.click(within(dialog).getByRole("button", { name: /Confirm/ }));
    expect(saved.calls).toHaveLength(1);
    const { records } = saved.calls[0] as { records: { id: string; type: string; accountId: string; amount: number; transferId: string }[] };
    expect(records.map((r) => [r.id, r.type, r.accountId, r.amount, r.transferId])).toEqual([
      ["xfer_T1_out", "expense", "rev", 200, "T1"],
      ["xfer_T1_in", "income", "cash", 200, "T1"],
    ]);
  });

  it("a correction: No change, no Save — 200 as 200.00 is no change, 250 is, and back to 200 is none again", async () => {
    render(
      <MemoryRouter>
        <TransferWizard initial={{ id: "T0", from: "rev", to: "cash", amount: 200, date: new Date(2026, 9, 12, 15, 30), label: "Revolut → Cash", note: "ATM" }} onClose={() => {}} />
      </MemoryRouter>,
    );
    const dialog = screen.getByRole("dialog");
    // A correction opens on the check, and it is unchanged.
    const confirm = () => within(dialog).getByRole("button", { name: /Confirm/ });
    expect(confirm()).toBeDisabled();
    expect(within(dialog).getByText("Nothing has changed")).toBeInTheDocument();

    const toAmount = async (typed: string) => {
      await userEvent.click(within(dialog).getByRole("button", { name: /^3\s*Amount/ }));
      const amount = within(dialog).getByLabelText("Amount");
      await userEvent.clear(amount);
      await userEvent.type(amount, typed);
      await userEvent.click(within(dialog).getByRole("button", { name: /Next/ }));
    };
    await toAmount("200.00");
    expect(confirm()).toBeDisabled();
    await toAmount("250");
    expect(confirm()).toBeEnabled();
    expect(checkChanges()).toEqual([["Amount", "€200.00", "€250.00"]]);
    await toAmount("200");
    expect(confirm()).toBeDisabled();
    await userEvent.click(confirm());
    expect(saved.calls).toHaveLength(0);
  });

  // Read on 12 October: Revolut 900, Cash 50. The pair as it is stored, on the day given.
  const correct = async (day: number, amount?: string, inReading?: true) => {
    const date = new Date(2026, 9, day, 15);
    const half = { userId: "u", amount: 200, date, createdAt: date, updatedAt: date, categoryId: "", description: "", transferId: "T0", inReading };
    saved.transactions = [
      { ...half, id: "xfer_T0_out", type: "expense", accountId: "rev", transferPart: "out" },
      { ...half, id: "xfer_T0_in", type: "income", accountId: "cash", transferPart: "in" },
    ];
    render(
      <MemoryRouter>
        <TransferWizard initial={{ id: "T0", from: "rev", to: "cash", amount: 200, date, label: "Revolut → Cash", createdAt: date, inReading }} onClose={() => {}} />
      </MemoryRouter>,
    );
    if (!amount) return checkRows().slice(0, 2).map(([, sub]) => sub);
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /^3\s*Amount/ }));
    await userEvent.clear(within(dialog).getByLabelText("Amount"));
    await userEvent.type(within(dialog).getByLabelText("Amount"), amount);
    await userEvent.click(within(dialog).getByRole("button", { name: /Next/ }));
    return checkRows().slice(0, 2).map(([, sub]) => sub);
  };

  it("a correction opened and not changed: each card at what it holds, and no move", async () => {
    // 900 − 200 and 50 + 200 are already in what the cards show.
    expect(await correct(14)).toEqual(["From · €700.00", "To · €250.00"]);
  });

  it("a correction moves each card by the difference alone", async () => {
    // 200 → 250: fifty more out of Revolut, fifty more into Cash.
    expect(await correct(14, "250")).toEqual(["From · €700.00 → €650.00", "To · €250.00 → €300.00"]);
  });

  it("one the last reading has counted moves neither card, and says why", async () => {
    const stays = "unchanged\nThe last balance you entered already includes it";
    expect(await correct(3, "250")).toEqual([`From · ${stays}`, `To · ${stays}`]);
  });

  it("one written from the reading itself, on its day: the reading holds it, corrected or not", async () => {
    const stays = "unchanged\nThe last balance you entered already includes it";
    expect(await correct(12, "250", true)).toEqual([`From · ${stays}`, `To · ${stays}`]);
    await userEvent.click(screen.getByRole("button", { name: /Confirm/ }));
    const { records } = saved.calls[0] as { records: { amount: number; inReading?: boolean }[] };
    expect(records.map((r) => [r.amount, r.inReading])).toEqual([[250, true], [250, true]]);
  });

  it("will not go to the check without an amount", async () => {
    renderWizard();
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Revolut/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Cash/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: /Next/ }));
    expect(within(dialog).getByLabelText("Amount")).toBeInvalid();
    expect(within(dialog).queryByRole("button", { name: /Confirm/ })).toBeNull();
  });
});
