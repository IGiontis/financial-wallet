import { describe, expect, it } from "vitest";
import { accountsWithout, expectedByAccount, projectedTotal, readCheckIns, withAccounts, withLateReading, withoutAccount, withReading, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";
import { round2 } from "../../shared/utils/rounding";
import type { Transaction } from "../../shared/types/IndexTypes";

// Bank readings and cards from two devices, each working from the copy it read some time ago, on one stored list. Every figure is
// worked out a second time from the raw events alone: what a person last typed for a card, and the records of it after that.

const DAY = new Date(2027, 0, 5);
const at = (hour: number, minute = 0) => new Date(2027, 0, 5, hour, minute);
let n = 0;
const spent = (accountId: string | undefined, amount: number, when: Date): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", amount, categoryId: "c", description: "", date: DAY, createdAt: when, updatedAt: when, ...(accountId && { accountId }) }) as Transaction;
const bank = (id: string): MoneyAccount => ({ id, name: id, kind: "bank" });
const reading = (id: string, when: Date, amounts: Record<string, number>): BalanceCheckIn => ({ id, at: when.toISOString(), amounts });

/** What the screens say, from the stored lists. */
const says = (accounts: MoneyAccount[], checkIns: BalanceCheckIn[], records: Transaction[]) => {
  const readings = readCheckIns(checkIns, accounts, records);
  const latest = readings.at(-1)!;
  return { cards: expectedByAccount(accounts, latest, records), total: projectedTotal(latest, records), gaps: readings.map((r) => r.unlogged), readings };
};

describe("a card added on the PC after the phone has read the banks", () => {
  // 1.000 read at 8:00, 300 spent by 9:00, so 700 expected. At 10:10 the phone reads 640: 60 went unwritten.
  const accounts = withAccounts([], [bank("alpha")]);
  const first = reading("first", at(8), { alpha: 1000 });
  const records = [spent("alpha", 120, at(8, 30)), spent("alpha", 180, at(9))];
  const phone = withReading([first], reading("phone", at(10, 10), { alpha: 640 }), accounts, records);
  const joined = { ...bank("new"), id: "new" };
  const onPc = (list: BalanceCheckIn[]) => withReading(list, reading("pc", at(10, 20), { new: 200 }), accounts, records);
  const both = withAccounts(accounts, [joined]);

  it("joins at what the phone read, not at the 700 the PC expected", () => {
    // On the PC's own copy, until the account answers.
    expect(onPc([first]).at(-1)!.amounts).toEqual({ alpha: 700, new: 200 });
    expect(onPc(phone).at(-1)!.amounts).toEqual({ alpha: 640, new: 200 });

    const shown = says(both, onPc(phone), records);
    expect(shown.cards).toEqual({ alpha: 640, new: 200 });
    expect(shown.total).toBe(840);
    // The 60 found once, by the phone's reading; the joining finds nothing.
    expect(shown.gaps).toEqual([undefined, -60, 0]);
    // A second way: all there ever was, less what was written, less what was not: 1.000 − 300 − 60, and the new 200.
    expect(1000 - 120 - 180 - 60 + 200).toBe(shown.total);
  });

  it("what is spent after it, and the next real reading, find nothing else missing", () => {
    const later = [...records, spent("alpha", 15.5, at(11)), spent("new", 20, at(11, 5))];
    const next = withReading(onPc(phone), reading("next", at(12), { alpha: 624.5, new: 180 }), both, later);
    expect(says(both, next, later).gaps.at(-1)).toBe(0);
    expect(says(both, next, later).total).toBe(804.5);
  });

  it("made again on a list that has it already, is there once", () => {
    expect(onPc(onPc(phone))).toEqual(onPc(phone));
    expect(withAccounts(both, [joined])).toEqual(both);
  });

  it("the phone's clock runs ahead: the card still comes after the reading that does not have it", () => {
    const ahead = withReading([first], reading("phone", at(10, 22), { alpha: 640 }), accounts, records);
    const shown = says(both, onPc(ahead), records);
    expect(shown.readings.at(-1)!.checkIn.id).toBe("pc");
    expect(shown.cards).toEqual({ alpha: 640, new: 200 });
    expect(shown.gaps).toEqual([undefined, -60, 0]);
  });
});

describe("a reading on the PC, which does not know the card the phone added", () => {
  const accounts = withAccounts([], [bank("alpha")]);
  const first = reading("first", at(8), { alpha: 1000 });
  const records = [spent("alpha", 100, at(9)), spent("phone card", 30, at(10, 15))];
  const theirs = withAccounts(accounts, [bank("phone card")]);
  const phone = withReading([first], reading("joins", at(10, 10), { "phone card": 500 }), accounts, records);

  it("keeps the phone's card at what it should hold, and finds only its own difference", () => {
    const list = withReading(phone, reading("pc", at(10, 20), { alpha: 890 }), accounts, records);
    const shown = says(theirs, list, records);
    // 500 − 30, with the record written after the card joined.
    expect(shown.cards).toEqual({ alpha: 890, "phone card": 470 });
    expect(shown.total).toBe(1360);
    // 1.000 − 100 expected, 890 there.
    expect(shown.gaps).toEqual([undefined, 0, -10]);
    expect(1000 - 100 - 10 + 500 - 30).toBe(shown.total);
  });

  it("a reading of every card there is goes down exactly as typed", () => {
    const typed = reading("full", at(11), { alpha: 880, "phone card": 465 });
    expect(withReading(phone, typed, theirs, records).at(-1)).toEqual(typed);
  });
});

describe("a reading made on the PC with no connection, reaching the account after the phone's", () => {
  const accounts = withAccounts([], [bank("alpha")]);
  const first = reading("first", at(8), { alpha: 1000 });
  const theirs = withAccounts(accounts, [bank("phone card")]);
  const card = reading("joins", at(9, 30), { "phone card": 500 });
  // Typed at 10:00: 100 were written by then, and 5 were not.
  const late = reading("late", at(10), { alpha: 895 });

  it("the phone's card stands in it at what it held then, not at what it holds when the reading arrives", () => {
    const records = [spent("alpha", 100, at(9)), spent("phone card", 30, at(9, 45)), spent("phone card", 20, at(12)), spent("alpha", 7, at(12, 30))];
    const list = withLateReading(withReading([first], card, accounts, records.slice(0, 1)), late, theirs, records);
    expect(list.at(-1)!.amounts).toEqual({ alpha: 895, "phone card": 470 });
    const shown = says(theirs, list, records);
    expect(shown.cards).toEqual({ alpha: 888, "phone card": 450 });
    expect(shown.gaps).toEqual([undefined, 0, -5]);
    // A second way: all there ever was, less what was written, less the 5.
    expect(shown.total).toBe(1000 + 500 - (100 + 30 + 20 + 7) - 5);
  });

  it("the phone read the same card later: the phone's stands, and each finds only what was missing in its own stretch", () => {
    const records = [spent("alpha", 100, at(9)), spent("alpha", 40, at(10, 30))];
    // 1.000 − 100 − 40 = 860 expected by the phone, which reads 848: 12 went unwritten, 5 of them before the PC's.
    const phone = withReading([first], reading("phone", at(11), { alpha: 848 }), accounts, records);
    const shown = says(accounts, withLateReading(phone, late, accounts, records), records);
    expect(shown.cards).toEqual({ alpha: 848 });
    expect(shown.gaps).toEqual([undefined, -5, -7]);
    expect(says(accounts, phone, records).gaps).toEqual([undefined, -12]);
  });

  it("the time it was made is kept, and nothing else in the list is touched", () => {
    const list = [first, reading("phone", at(11), { alpha: 848 })];
    const next = withLateReading(list, late, accounts, []);
    expect(next.slice(0, 2)).toEqual(list);
    expect(next[2]).toEqual(late);
  });

  it("the account's readings were all cleared meanwhile: it goes in as typed", () => {
    expect(withLateReading([], late, accounts, [])).toEqual([late]);
  });
});

describe("cards", () => {
  it("only the first of all is where records with no card count, the first bank before cash", () => {
    const cash: MoneyAccount = { id: "wallet", name: "Cash", kind: "cash" };
    const setUp = withAccounts([], [cash, bank("alpha")]);
    expect(setUp.map((a) => [a.id, a.main])).toEqual([["wallet", false], ["alpha", true]]);
    // The first cards set up on two devices: both sets are there, and one main.
    const both = withAccounts(setUp, [bank("other")]);
    expect(both.map((a) => [a.id, a.main])).toEqual([["wallet", false], ["alpha", true], ["other", false]]);
  });

  it("one deleted on the phone does not come back with one added here, and its money is in no total", () => {
    const three = withAccounts([], [bank("alpha"), bank("gone")]);
    const first = reading("first", at(8), { alpha: 1000, gone: 300 });
    const accounts = withAccounts(accountsWithout(three, "gone"), [bank("new")]);
    // The PC still knows the deleted card.
    const list = withReading(withoutAccount([first], "gone"), reading("pc", at(9), { new: 50 }), three, []);
    expect(accounts.map((a) => a.id)).toEqual(["alpha", "new"]);
    expect(says(accounts, list, []).total).toBe(1050);
    expect(says(accounts, list, []).gaps).toEqual([undefined, 0]);
  });
});

describe("any order of readings, cards and spending on two devices", () => {
  /** The same numbers every run (mulberry32). */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it.each(Array.from({ length: 60 }, (_, i) => i + 1))("the cards, the total and what went missing are the raw events' (run %i)", (seed) => {
    const next = random(seed);
    const cents = (max: number) => Math.round(next() * max * 100) / 100;
    const start = withAccounts([], [bank("card 0")]);
    let stored = { accounts: start, checkIns: [reading("r0", at(6), { "card 0": 1000 })] };
    const devices = [{ accounts: start }, { accounts: start }];
    // A new list per record, as the app has it: what is worked out from one is kept by its identity.
    let records: Transaction[] = [];
    // The raw events: per card, in cents, what a person last typed and what was spent since; and every difference typed.
    const really: Record<string, number> = { "card 0": 100000 };
    let missing = 0;

    for (let step = 1; step <= 14; step++) {
      const when = new Date(at(6).getTime() + step * 20 * 60_000);
      const device = devices[next() < 0.5 ? 0 : 1];
      const does = next();
      if (does < 0.45) {
        const known = Object.keys(really);
        const card = known[Math.floor(next() * known.length)];
        const amount = cents(30);
        records = [...records, spent(card, amount, when)];
        really[card] -= Math.round(amount * 100);
      } else if (does < 0.7) {
        const id = `card ${step}`;
        const holds = cents(400);
        const known = device.accounts;
        stored = { accounts: withAccounts(stored.accounts, [bank(id)]), checkIns: withReading(stored.checkIns, reading(`r${step}`, when, { [id]: holds }), known, records) };
        device.accounts = stored.accounts;
        really[id] = Math.round(holds * 100);
      } else if (does < 0.9) {
        // Reads the cards this device knows, each a little under what it should hold.
        const typed: Record<string, number> = {};
        for (const { id } of device.accounts) {
          const less = Math.round(cents(5) * 100);
          really[id] -= less;
          missing += less;
          typed[id] = really[id] / 100;
        }
        stored = { ...stored, checkIns: withReading(stored.checkIns, reading(`r${step}`, when, typed), device.accounts, records) };
      } else device.accounts = stored.accounts;
    }

    const shown = says(stored.accounts, stored.checkIns, records);
    expect(Object.fromEntries(Object.entries(shown.cards).map(([id, held]) => [id, Math.round(held * 100)]))).toEqual(really);
    expect(Math.round(shown.total * 100)).toBe(Object.values(really).reduce((sum, c) => sum + c, 0));
    expect(round2(shown.gaps.reduce<number>((sum, gap) => sum + (gap ?? 0), 0))).toBe(round2(-missing / 100));
  });
});
