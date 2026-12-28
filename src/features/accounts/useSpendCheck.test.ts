import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Transaction } from "../../shared/types/IndexTypes";
import { expectedByAccount, readCheckIns, type CheckInReading, type MoneyAccount } from "./accountsUtils";
import { useSpendCheck, type ReplacedRecord } from "./useSpendCheck";

// What a correction asks of an account: only what its balance will really lose.
// Read on 12 October at noon: Eurobank 300, Revolut 50.

const accounts = [
  { id: "eb", name: "Eurobank", kind: "bank", main: true },
  { id: "rev", name: "Revolut", kind: "bank" },
] as MoneyAccount[];
const at = new Date(2026, 9, 12, 12);
const latest = { at, checkIn: { id: "c", at: at.toISOString(), amounts: { eb: 300, rev: 50 } } } as unknown as CheckInReading;
const records = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("./useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ accounts, latest, transactions: records.list }) }));

const old = (day: number, accountId?: string): ReplacedRecord & Transaction =>
  ({ id: "t", userId: "u", type: "expense", amount: 200, accountId, date: new Date(2026, 9, day), createdAt: new Date(2026, 9, 14) }) as ReplacedRecord & Transaction;
const check = (accountId: string | undefined, amount: number, day: number, replaces?: ReplacedRecord & Transaction) => {
  records.list = replaces ? [replaces] : [];
  return renderHook(() => useSpendCheck(accountId, amount, { day: new Date(2026, 9, day), replaces })).result.current;
};
/** What the account would hold with the record as corrected — the second way to the same answer. */
const after = (accountId: string, amount: number, day: number, replaces: Transaction) => expectedByAccount(accounts, latest, [{ ...replaces, amount, accountId, date: new Date(2026, 9, day) }])[accountId];

describe("a correction, weighed for what the balance will lose", () => {
  it("asks for the difference alone on the same account", () => {
    // 300 − 200 = 100 left; 200 → 300 takes the last 100, 301 is one too many.
    expect(check("eb", 300, 13, old(13, "eb")).blocked).toBe(false);
    expect(after("eb", 300, 13, old(13, "eb"))).toBe(0);
    expect(check("eb", 301, 13, old(13, "eb"))).toMatchObject({ blocked: true, holds: 300, short: 1 });
    expect(after("eb", 301, 13, old(13, "eb"))).toBe(-1);
  });

  it("asks the whole amount of another account", () => {
    expect(check("rev", 51, 13, old(13, "eb"))).toMatchObject({ blocked: true, holds: 50, short: 1 });
    expect(after("rev", 51, 13, old(13, "eb"))).toBe(-1);
  });

  it("a record that names no account is the main one's", () => {
    expect(check("eb", 300, 13, old(13)).blocked).toBe(false);
  });

  it("moved from a card deleted since, the whole amount leaves the new one: it never took any of it", () => {
    expect(check("eb", 300, 13, old(13, "gone")).blocked).toBe(false);
    expect(after("eb", 300, 13, old(13, "gone"))).toBe(0);
    expect(check("eb", 301, 13, old(13, "gone"))).toMatchObject({ blocked: true, holds: 300, short: 1 });
    expect(after("eb", 301, 13, old(13, "gone"))).toBe(-1);
  });

  it("a day the reading counted takes nothing, whatever the amount", () => {
    expect(check("eb", 5000, 10, old(10, "eb")).blocked).toBe(false);
    expect(after("eb", 5000, 10, old(10, "eb"))).toBe(300);
  });

  it("moved from a counted day to a later one, the whole amount leaves: nothing is given back twice", () => {
    expect(check("eb", 301, 13, old(10, "eb"))).toMatchObject({ blocked: true, holds: 300, short: 1 });
    expect(after("eb", 301, 13, old(10, "eb"))).toBe(-1);
  });
});

describe("a new payment", () => {
  it("is weighed against the balance, and money coming in never is", () => {
    expect(check("eb", 301, 13).blocked).toBe(true);
    expect(check("eb", 300, 13).blocked).toBe(false);
    expect(check(undefined, 9999, 13).blocked).toBe(false);
  });
});

describe("what the page of the card is told", () => {
  // «Now» is long past these days: a reading taken now holds them already.
  it("a payment of a day gone by takes nothing off a reading of now, a new one or a correction", () => {
    expect(check("eb", 400, 13).way).toEqual({ accountId: "eb", cash: false, leaves: 0 });
    expect(check("eb", 501, 13, old(13, "eb")).way).toEqual({ accountId: "eb", cash: false, leaves: 0 });
    expect(check("eb", 300, 13).way).toBeUndefined();
  });

  it("a payment of today will be taken off it", () => {
    records.list = [];
    expect(renderHook(() => useSpendCheck("eb", 400, { day: new Date() })).result.current.way).toMatchObject({ leaves: 400 });
  });

  it("an edit that corrects the readings itself takes its difference off any of them", () => {
    records.list = [];
    expect(renderHook(() => useSpendCheck("eb", 600, { already: 100 })).result.current.way).toMatchObject({ accountId: "eb", leaves: 500 });
    expect(renderHook(() => useSpendCheck("eb", 600, { already: 0 })).result.current.way).toMatchObject({ leaves: 600 });
  });

  it("read with it added, the payment written after leaves what the bank shows", () => {
    records.list = [];
    const today = new Date();
    const { leaves } = renderHook(() => useSpendCheck("eb", 400, { day: today })).result.current.way!;
    // The bank shows 25 with the 400 gone: 425 is typed, and 425 − 400 = 25.
    const accounts: MoneyAccount[] = [{ id: "eb", name: "Eurobank", kind: "bank", main: true }];
    const checkIn = { id: "n", at: today.toISOString(), amounts: { eb: 25 + leaves } };
    const written = { id: "p", userId: "u", type: "expense", amount: 400, accountId: "eb", date: today, createdAt: new Date(today.getTime() + 30_000) } as unknown as Transaction;
    expect(expectedByAccount(accounts, readCheckIns([checkIn], accounts, [written]).at(-1), [written])).toEqual({ eb: 25 });
  });
});

describe("an income turned into an expense", () => {
  const income = (day: number) => ({ ...old(day, "eb"), type: "income" }) as ReplacedRecord & Transaction;
  const spent = (amount: number, day: number) => expectedByAccount(accounts, latest, [{ ...income(day), type: "expense", amount }]).eb;

  it("what it gave the card leaves too, with the new amount", () => {
    // The card shows 300 + 200 = 500; without the income 300 are left to spend.
    expect(check("eb", 300, 13, income(13)).blocked).toBe(false);
    expect(spent(300, 13)).toBe(0);
    expect(check("eb", 340, 13, income(13))).toMatchObject({ blocked: true, holds: 300, short: 40 });
    expect(spent(340, 13)).toBe(-40);
  });

  it("an income the reading had counted is in the figure read: nothing to take off", () => {
    expect(check("eb", 300, 13, income(10)).blocked).toBe(false);
    expect(check("eb", 301, 13, income(10))).toMatchObject({ blocked: true, holds: 300, short: 1 });
  });
});
