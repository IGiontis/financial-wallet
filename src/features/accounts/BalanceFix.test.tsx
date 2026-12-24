import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { BalanceFix } from "./BalanceFix";
import type { BalanceCheckIn } from "./accountsUtils";

// The step on its own: on a page, for cash, and for money set aside for a goal.
// Inside a payment's dialog: refusedAtAmount.test.tsx.

const written = vi.hoisted(() => ({ list: [] as BalanceCheckIn[] }));
vi.mock("./useMoneyAccounts", () => ({
  useMoneyAccounts: () => ({
    accounts: [
      { id: "cash", name: "Wallet", kind: "cash" },
      { id: "eb", name: "Eurobank", kind: "bank", main: true },
    ],
    latest: { at: new Date(2026, 9, 12), checkIn: { id: "c", at: new Date(2026, 9, 12).toISOString(), amounts: { cash: 20, eb: 300 } } },
    transactions: [],
    setCheckIns: (add: (prev: BalanceCheckIn[]) => BalanceCheckIn[]) => (written.list = add(written.list)),
  }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  written.list = [];
});
const open = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Update balance" }));
  return within(await screen.findByRole("dialog"));
};

describe("«Update balance» on a page", () => {
  it("opens a dialog of its own and asks for the cash in the words for cash", async () => {
    render(<BalanceFix fix={{ accountId: "cash", leaves: 50, weighed: true, floor: 0 }} />);
    const dialog = await open();
    await userEvent.type(dialog.getByLabelText(/^How much cash do you have now/), "10");
    // Gone already: 10 is what stays, and the reading holds the 50 that will still be taken off.
    expect(dialog.getByText(/it will show €60\.00/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Update" }));
    expect(written.list).toHaveLength(1);
    expect(written.list[0].amounts).toEqual({ cash: 60, eb: 300 });
  });

  it("a form around it is not submitted by the step's own", async () => {
    const outer = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={outer}>
        <BalanceFix fix={{ accountId: "cash", leaves: 50, weighed: true, floor: 0 }} />
      </form>,
    );
    const dialog = await open();
    await userEvent.type(dialog.getByLabelText(/^How much cash/), "10{Enter}");
    expect(written.list).toHaveLength(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it("money kept for a goal does not leave: no question about it, and goals' money is not free", async () => {
    // 250 already for goals and 100 to add: 350 must be there.
    render(<BalanceFix fix={{ accountId: "eb", leaves: 0, weighed: false, floor: 350 }} />);
    const dialog = await open();
    expect(dialog.queryByRole("radiogroup")).toBeNull();
    const field = dialog.getByLabelText(/^What does the bank show now/);
    await userEvent.type(field, "340");
    expect(dialog.getByRole("alert")).toHaveTextContent("Still €10.00 short, leaving out what you keep there for goals.");
    await userEvent.click(dialog.getByRole("button", { name: "Update" }));
    expect(written.list).toHaveLength(0);
    await userEvent.clear(field);
    await userEvent.type(field, "350");
    await userEvent.click(dialog.getByRole("button", { name: "Update" }));
    expect(written.list[0].amounts).toEqual({ cash: 20, eb: 350 });
  });
});
