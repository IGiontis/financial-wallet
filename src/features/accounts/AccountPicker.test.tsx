import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import AccountPicker from "./AccountPicker";
import { canPay, type MoneyAccount } from "./accountsUtils";

// Where money leaves, a place with nothing to give is grey (DECISIONS [account:empty]).

const world = vi.hoisted(() => ({ accounts: [] as unknown[], amounts: {} as Record<string, number>, records: [] as unknown[] }));
vi.mock("./useMoneyAccounts", () => ({
  useMoneyAccounts: () => ({ accounts: world.accounts, latest: { at: new Date(2026, 9, 12), checkIn: { id: "c", at: "2026-10-12", amounts: world.amounts } }, transactions: world.records }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, displayCurrency: "EUR" }) }));

const bank = (id: string, more: Partial<MoneyAccount> = {}): MoneyAccount => ({ id, name: id, kind: "bank", ...more }) as MoneyAccount;
const card = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const unlock = () => screen.queryByRole("button", { name: "Was it before the last update?" });

beforeAll(async () => void (await i18n.changeLanguage("en")));
beforeEach(() => {
  world.accounts = [{ id: "cash", name: "cash", kind: "cash" }, bank("full"), bank("empty"), bank("credit", { belowZero: true }), bank("maxed", { belowZero: true, belowZeroLimit: 500 }), bank("unread")];
  world.amounts = { cash: 0, full: 12.5, empty: 0, credit: -40, maxed: -500 };
  world.records = [];
});

describe("the grey cards", () => {
  it("shuts what has nothing to give, and only that", async () => {
    const choose = vi.fn();
    render(<AccountPicker value="" onChoose={choose} income={false} />);
    for (const name of ["cash", "empty", "maxed"]) expect(card(name)).toBeDisabled();
    for (const name of ["full", "credit", "unread"]) expect(card(name)).toBeEnabled();
    await userEvent.click(card("empty"));
    expect(choose).not.toHaveBeenCalled();
    await userEvent.click(card("full"));
    expect(choose).toHaveBeenCalledWith("full");
  });

  it("goes by what the place holds now, not by the last reading", () => {
    const at = new Date(2026, 9, 14);
    world.records = [
      { id: "1", type: "income", amount: 30, accountId: "empty", date: at },
      { id: "2", type: "expense", amount: 12.5, accountId: "full", date: at },
    ];
    render(<AccountPicker value="" onChoose={vi.fn()} income={false} />);
    expect(card("empty")).toBeEnabled();
    expect(card("full")).toBeDisabled();
  });

  it("leaves every place open for money coming in, with no line under them", () => {
    render(<AccountPicker value="" onChoose={vi.fn()} income />);
    for (const name of ["cash", "full", "empty", "maxed"]) expect(card(name)).toBeEnabled();
    expect(unlock()).toBeNull();
  });

  it("leaves every place open where the money stays in it", () => {
    render(<AccountPicker value="" onChoose={vi.fn()} income={false} leaves={false} />);
    expect(card("empty")).toBeEnabled();
  });

  it("opens them for a payment from before the last update", async () => {
    const choose = vi.fn();
    render(<AccountPicker value="" onChoose={choose} income={false} />);
    await userEvent.click(unlock()!);
    await userEvent.click(card("cash"));
    expect(choose).toHaveBeenCalledWith("cash");
    expect(unlock()).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("before the last update");
  });

  it("keeps a correction's own card open after another is chosen", () => {
    render(<AccountPicker value="full" onChoose={vi.fn()} income={false} replaces={{ accountId: "empty" }} />);
    expect(card("empty")).toBeEnabled();
    expect(card("cash")).toBeDisabled();
  });

  it("goes by the free money where a goal deposit shows it, and offers no older day", () => {
    const free = { full: { expected: 12.5, held: 12.5, free: 0 }, empty: { expected: 50, held: 0, free: 50 } };
    render(<AccountPicker value="" onChoose={vi.fn()} income={false} free={{ amounts: free, need: 5 }} />);
    expect(card("full")).toBeDisabled();
    expect(card("empty")).toBeEnabled();
    expect(card("unread")).toBeEnabled();
    expect(unlock()).toBeNull();
  });
});

describe("canPay", () => {
  it.each([
    ["nothing", bank("a"), 0, false],
    ["one cent", bank("a"), 0.01, true],
    ["below zero, not allowed to", bank("a"), -3, false],
    ["an unknown balance", bank("a"), undefined, true],
    ["a card with no limit", bank("a", { belowZero: true }), -9000, true],
    ["a cent short of the limit", bank("a", { belowZero: true, belowZeroLimit: 100 }), -99.99, true],
    ["at the limit", bank("a", { belowZero: true, belowZeroLimit: 100 }), -100, false],
    ["cash is never below zero", { id: "a", name: "a", kind: "cash", belowZero: true } as MoneyAccount, 0, false],
  ])("%s", (_, account, holds, able) => expect(canPay(account, holds)).toBe(able));
});
