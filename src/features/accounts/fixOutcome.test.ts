import { describe, it, expect } from "vitest";
import type { Transaction } from "../../shared/types/IndexTypes";
import { expectedByAccount, fixedReading, fixOutcome, readCheckIns, spendCheck, type BalanceCheckIn, type BalanceFix, type MoneyAccount } from "./accountsUtils";

// The owner's case: 5,905.23 to pay, the card says 5,832.98. Every reading written here is
// then lived through — read again, the payment saved — and the card must end at what the bank shows.

const accounts = [
  { id: "eb", name: "Eurobank", kind: "bank", main: true },
  { id: "rev", name: "Revolut", kind: "bank" },
  { id: "new", name: "Added since", kind: "bank" },
] as MoneyAccount[];
const NOW = new Date(2026, 9, 14, 12);
const first: BalanceCheckIn = { id: "c1", at: new Date(2026, 9, 12, 12).toISOString(), amounts: { eb: 6032.98, rev: 80 } };
const tx = (amount: number, date: Date, createdAt: Date, accountId = "eb") => ({ id: `t${amount}-${accountId}`, userId: "u", type: "expense", amount, accountId, date, createdAt }) as unknown as Transaction;
// 200 out of Eurobank and 30 out of Revolut since: 5,832.98 and 50 left.
const written = [tx(200, new Date(2026, 9, 13), new Date(2026, 9, 13, 9)), tx(30, new Date(2026, 9, 14), new Date(2026, 9, 14, 11, 59, 30), "rev")];
const latest = readCheckIns([first], accounts, written)[0];
const PAY = 5905.23;

/** Update the balance, then save the payment, and read every account. */
const live = (shows: number, left: boolean, day = NOW, weighed = true) => {
  const fix: BalanceFix = { accountId: "eb", leaves: PAY, weighed, floor: 0 };
  const outcome = fixOutcome(fix, shows, left);
  const reading: BalanceCheckIn = { id: "c2", ...fixedReading(accounts, latest, written, "eb", outcome.reading, NOW) };
  const readings = readCheckIns([first, reading], accounts, written);
  const last = readings[1];
  const allowed = spendCheck(accounts, last, written, "eb", PAY, 0, { date: day });
  const paid = [...written, tx(PAY, day, new Date(NOW.getTime() + 5000))];
  return { outcome, last, allowed, ends: expectedByAccount(accounts, last, paid) };
};

describe("bringing the balance up to date from inside a payment (R82)", () => {
  it("the case starts refused, 72.25 short", () => {
    expect(spendCheck(accounts, latest, written, "eb", PAY, 0, { date: NOW })).toEqual({ kind: "refuse", on: "bank", holds: 5832.98, short: 72.25 });
  });

  it("already left: the bank shows 120, and 120 is what the card ends at — not taken off twice", () => {
    const { outcome, allowed, ends } = live(120, true);
    expect(outcome).toEqual({ after: 120, reading: 6025.23, short: 0 });
    expect(allowed).toEqual({ kind: "ok" });
    expect(ends.eb).toBe(120);
  });

  it("not yet: the bank shows 6,000, and 94.77 is left", () => {
    const { outcome, allowed, ends } = live(6000, false);
    expect(outcome.reading).toBe(6000);
    expect(allowed).toEqual({ kind: "ok" });
    expect(ends.eb).toBe(94.77);
  });

  it("a payment of an earlier day is part of the reading, whichever the answer", () => {
    const day = new Date(2026, 9, 13);
    expect(live(120, true, day, false).ends.eb).toBe(120);
    expect(live(6000, false, day, false).ends.eb).toBe(94.77);
  });

  it("all of it, to the cent: 0 left is allowed, a cent less is not", () => {
    expect(live(0, true).ends.eb).toBe(0);
    expect(live(PAY, false).ends.eb).toBe(0);
    expect(live(5905.22, false).outcome.short).toBe(0.01);
  });

  it("the other accounts keep what they hold, and one never read stays unread", () => {
    const { last, ends } = live(120, true);
    expect(ends.rev).toBe(50);
    expect("new" in last.checkIn.amounts).toBe(false);
    // The difference found is this card's alone: 6,025.23 read against 5,832.98 expected.
    expect(last.unlogged).toBe(192.25);
  });

  it("a server stamp a little behind this phone's clock still comes after the reading, and nothing known does", () => {
    const { at } = fixedReading(accounts, latest, written, "eb", 6025.23, NOW);
    // The Revolut record of 11:59:30 is in the figures; the reading sits just after it, not at 12:00:00.
    expect(new Date(at).getTime()).toBe(new Date(2026, 9, 14, 11, 59, 30).getTime() + 1);
    const quiet = fixedReading(accounts, latest, written.slice(0, 1), "eb", 1, NOW);
    expect(new Date(quiet.at).getTime()).toBe(NOW.getTime() - 2 * 60_000);
    // Just past midnight it does not slip into yesterday.
    const midnight = new Date(2026, 9, 15, 0, 0, 30);
    expect(new Date(fixedReading(accounts, latest, written, "eb", 1, midnight).at).getDate()).toBe(15);
  });

  it("goal money kept on the card is not free: 300 for goals and 50 to add need 350 there", () => {
    const keeps: BalanceFix = { accountId: "eb", leaves: 0, weighed: false, floor: 350 };
    expect(fixOutcome(keeps, 350, true)).toEqual({ after: 350, reading: 350, short: 0 });
    expect(fixOutcome(keeps, 340, true).short).toBe(10);
  });

  it("a card that may go to −500 is short only past it", () => {
    const credit: BalanceFix = { accountId: "eb", leaves: 100, weighed: true, floor: -500 };
    expect(fixOutcome(credit, -500, true).short).toBe(0);
    expect(fixOutcome(credit, -450, false).short).toBe(50);
  });
});
