import { describe, expect, it } from "vitest";
import {
  accountMissing,
  cardMoveLine,
  chosenAccount,
  countedByReading,
  freeByAccount,
  goalHeldByAccount,
  goalHeldTotal,
  orderByFree,
  anchorAt,
  balanceAnchors,
  daysSince,
  expectedByAccount,
  goalHeldAt,
  goalHeldDelta,
  parseAmount,
  pendingByAccount,
  gapAccepted,
  projectedTotal,
  readCheckIns,
  realDelta,
  recordsSinceByAccount,
  storedCardName,
  spendCheck,
  unloggedBetween,
  withoutAccount,
  type BalanceCheckIn,
  type MoneyAccount,
} from "./accountsUtils";
import i18n from "../../i18n";
import { currentBalance, isAfterReading, readingTimeKey, recordReadingKey } from "../../shared/utils/balance";
import { netWorthSeries } from "../analytics/netWorthUtils";
import type { Transaction } from "../../shared/types/IndexTypes";

let n = 0;
/** An expense by default; `day` is September 2026, `created` the hour it was typed on `createdDay`. */
const tx = (amount: number, day: number, over: Partial<Transaction> & { createdDay?: number; hour?: number; month?: number } = {}): Transaction => {
  const { createdDay = day, hour = 12, month = 8, ...rest } = over;
  return {
    id: `t${n++}`,
    userId: "u",
    amount,
    type: "expense",
    categoryId: "c",
    description: "",
    date: new Date(2026, month, day),
    createdAt: new Date(2026, month, createdDay, hour),
    updatedAt: new Date(2026, month, createdDay, hour),
    ...rest,
  } as Transaction;
};

const accounts: MoneyAccount[] = [
  { id: "eb", name: "Eurobank", kind: "bank", main: true },
  { id: "rev", name: "Revolut", kind: "bank" },
  { id: "cash", name: "Μετρητά", kind: "cash" },
];

const reading = (id: string, iso: string, amounts: Record<string, number>): BalanceCheckIn => ({ id, at: new Date(iso).toISOString(), amounts });

// The figures on the mockup: read on the 21st, three expenses written, read again on the 28th.
const c1 = reading("c1", "2026-09-21T18:00:00", { eb: 1950, rev: 180, cash: 120 });
const c2 = reading("c2", "2026-09-28T19:00:00", { eb: 1842.3, rev: 214.5, cash: 25 });
const logged = [tx(62.4, 24), tx(45, 25), tx(13, 26)];

describe("isAfterReading", () => {
  const at = new Date("2026-09-28T19:00:00");

  it("puts later days after and earlier days before, whenever they were typed", () => {
    expect(isAfterReading(tx(1, 29), at)).toBe(true);
    // Backfilled on the 30th for the 23rd: the bank had it already.
    expect(isAfterReading(tx(1, 23, { createdDay: 30 }), at)).toBe(false);
  });

  it("decides the reading's own day by the time the record was written", () => {
    expect(isAfterReading(tx(1, 28, { hour: 12 }), at)).toBe(false);
    expect(isAfterReading(tx(1, 28, { hour: 20 }), at)).toBe(true);
  });

  it("treats a record the server has not stamped yet as new", () => {
    expect(isAfterReading(tx(1, 28, { createdAt: null as unknown as Date }), at)).toBe(true);
  });
});

describe("readCheckIns", () => {
  it("finds what went without a record between two readings", () => {
    const [first, second] = readCheckIns([c2, c1], accounts, logged);

    expect(first.checkIn.id).toBe("c1");
    expect(first.total).toBe(2250);
    expect(second.total).toBe(2081.8);
    // Second route, by hand: 2,250 − (62.40 + 45 + 13) = 2,129.60; 2,081.80 − 2,129.60.
    expect(second.expected).toBe(2129.6);
    expect(second.unlogged).toBe(-47.8);
  });

  it("shrinks the gap when the forgotten expense is written in later", () => {
    const backfilled = [...logged, tx(20, 23, { createdDay: 30 })];
    const [, second] = readCheckIns([c1, c2], accounts, backfilled);
    expect(second.unlogged).toBe(-27.8);
  });

  it("does not count a move into a savings goal as missing money", () => {
    const withGoal = [...logged, tx(300, 26, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit" })];
    expect(readCheckIns([c1, c2], accounts, withGoal)[1].unlogged).toBe(-47.8);
  });

  it("does count money sent to an investment, which left the banks", () => {
    const invested = [...logged, tx(200, 26, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, contributionType: "deposit" })];
    // It was recorded, so it is expected, and the real total is 200 short of the
    // old one for it: nothing is left unexplained that was not before.
    const c2Invested = reading("c2", "2026-09-28T19:00:00", { eb: 1642.3, rev: 214.5, cash: 25 });
    expect(readCheckIns([c1, c2Invested], accounts, invested)[1].unlogged).toBe(-47.8);
  });

  it("lets a newly listed account join without a difference", () => {
    const withPiraeus = [...accounts, { id: "pir", name: "Πειραιώς", kind: "bank" as const }];
    const c2Plus = reading("c2", "2026-09-28T19:00:00", { ...c2.amounts, pir: 500 });
    const [, second] = readCheckIns([c1, c2Plus], withPiraeus, logged);
    expect(second.added).toEqual(["pir"]);
    expect(second.total).toBe(2581.8);
    expect(second.unlogged).toBe(-47.8);
  });

  it("does not see a move between two of your own accounts", () => {
    // A €100 cash machine withdrawal, never written down.
    const c2b = reading("c2", "2026-09-28T19:00:00", { eb: 1950 - 120.4 - 100, rev: 180, cash: 220 });
    expect(readCheckIns([c1, c2b], accounts, logged)[1].unlogged).toBe(0);
  });

  it("tells the first reading what the app had been saying: every record before it, from nothing", () => {
    const before = [tx(1500, 5, { type: "income" }), tx(1000, 10)];
    const [first] = readCheckIns([c1], accounts, before);
    // 1,500 − 1,000 = 500 said; 2,250 read. No Settings figure is added any more.
    expect(first.appSaid).toBe(500);
    // The other way: the balance the app shows with no reading at all, the same records.
    expect(first.appSaid).toBe(currentBalance(before, undefined));
    expect(first.unlogged).toBeUndefined();
  });
});

describe("the balance counted from a reading", () => {
  const goal = tx(300, 20, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit" });
  const later = [tx(30, 29), tx(1700, 30, { type: "income" }), tx(12, 28, { hour: 21 })];
  const all = [...logged, goal, ...later];

  it("is the reading less what sits in goals, plus what came after", () => {
    const readings = readCheckIns([c1, c2], accounts, all);
    const anchors = balanceAnchors(readings, all);
    const balance = currentBalance(all, anchors.at(-1));

    // 2,081.80 read − 300 in the goal − 30 − 12 + 1,700.
    expect(balance).toBeCloseTo(3439.8, 2);
    // Second route: the projected real total less everything held in goals now.
    expect(balance).toBeCloseTo(projectedTotal(readings[1], all) - goalHeldAt(all, new Date(2027, 0, 1)), 2);
  });

  it("agrees with the projection for any mix of records", () => {
    const rng = (() => {
      let s = 7;
      return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    })();
    for (let round = 0; round < 25; round++) {
      const rows: Transaction[] = [];
      for (let i = 0; i < 30; i++) {
        const day = 15 + Math.floor(rng() * 16);
        const kind = rng();
        const amount = Math.round(rng() * 50000) / 100;
        rows.push(
          kind < 0.6
            ? tx(amount, day, { hour: Math.floor(rng() * 24) })
            : kind < 0.75
              ? tx(amount, day, { type: "income" })
              : kind < 0.9
                ? tx(amount, day, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, isGoalTransaction: true, contributionType: rng() < 0.7 ? "deposit" : "withdrawal" })
                : tx(amount, day, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, contributionType: "deposit" }),
        );
      }
      const readings = readCheckIns([c1, c2], accounts, rows);
      const balance = currentBalance(rows, balanceAnchors(readings, rows).at(-1));
      expect(balance).toBeCloseTo(projectedTotal(readings[1], rows) - goalHeldAt(rows, new Date(2027, 0, 1)), 2);
    }
  });

  it("is counted from the readings alone: one anchor per reading, none before the first", () => {
    const readings = readCheckIns([c1, c2], accounts, all);
    const anchors = balanceAnchors(readings, all);
    expect(anchors).toHaveLength(2);
    expect(anchorAt(anchors, new Date(2026, 8, 10))).toBeUndefined();
    expect(anchorAt(anchors, new Date(2026, 8, 25))?.at?.toISOString()).toBe(c1.at);
  });

  it("draws each month of the position from the reading in force when it closes, and invents none before the first", () => {
    const august = [tx(500, 10, { month: 7 })];
    const rows = [...august, ...all];
    const readings = readCheckIns([c1, c2], accounts, rows);
    const anchors = balanceAnchors(readings, rows);
    const points = netWorthSeries(rows, [], anchors, new Date(2026, 7, 1), new Date(2026, 8, 30));

    // August closes before the first reading: left out rather than made up.
    expect(points.map((p) => p.key)).toEqual(["2026-09"]);
    // September from the reading on the 28th, and the same as the balance card.
    expect(points[0].cash).toBeCloseTo(currentBalance(rows, anchors.at(-1)), 2);
    // A second way: the real total projected from the latest reading, less what goals hold.
    expect(points[0].cash).toBeCloseTo(projectedTotal(readings[1], rows) - goalHeldAt(rows, new Date(2026, 8, 30, 23, 59)), 2);
  });
});

describe("expectedByAccount", () => {
  it("puts the records since the reading on the main account and adds up to the projection", () => {
    const readings = readCheckIns([c1], accounts, logged);
    const expected = expectedByAccount(accounts, readings[0], logged);
    expect(expected).toEqual({ eb: 1829.6, rev: 180, cash: 120 });
    expect(Object.values(expected).reduce((a, b) => a + b, 0)).toBeCloseTo(projectedTotal(readings[0], logged), 2);
  });
});

describe("records that name their account", () => {
  const readings = readCheckIns([c1], accounts, []);
  const rows = [
    tx(62.4, 24), // names none: the main account
    tx(45, 25, { accountId: "rev" }),
    tx(13, 26, { accountId: "cash" }),
    tx(20, 27, { accountId: "gone" }), // an account since deleted: on none
    tx(100, 27, { type: "income", accountId: "rev" }),
  ];

  it("comes off the account it names, and the rest off the main one", () => {
    const expected = expectedByAccount(accounts, readings[0], rows);
    // Eurobank 1,950 − 62.40; Revolut 180 − 45 + 100; cash 120 − 13.
    expect(expected).toEqual({ eb: 1887.6, rev: 235, cash: 107 });
  });

  it("still adds up to the projected total, however the records are spread", () => {
    const expected = expectedByAccount(accounts, readings[0], rows);
    const sum = Object.values(expected).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(projectedTotal(readings[0], rows), 2);
    // Second route: 2,250 − 62.40 − 45 − 13 + 100.
    expect(sum).toBeCloseTo(2229.6, 2);
  });

  it("counts each account's records since the reading", () => {
    expect(recordsSinceByAccount(accounts, readings[0], rows)).toEqual({ eb: 1, rev: 2, cash: 1 });
  });

  it("lists, under each account, exactly what its prefilled figure added — newest first, the guessed ones marked", () => {
    const pending = pendingByAccount(accounts, readings[0], rows);
    const expected = expectedByAccount(accounts, readings[0], rows);

    // Second route to every prefilled figure: the reading plus the listed records.
    for (const account of accounts) {
      const listed = (pending[account.id] ?? []).reduce((sum, record) => sum + record.delta, 0);
      expect(Math.round(((c1.amounts[account.id] ?? 0) + listed) * 100) / 100).toBe(expected[account.id]);
    }
    expect(pending.eb.map((r) => [r.delta, r.assumed])).toEqual([
      [-62.4, true], // no card: put on the main account
    ]);
    expect(pending.rev.map((r) => [r.delta, r.assumed])).toEqual([
      [100, false],
      [-45, false],
    ]);
  });
});

describe("a win recorded with no card, that landed in Revolut", () => {
  // What happened on 11 October: +400 from Stoiximan, recorded with no card,
  // so counted on the main bank. The banks were read with the 400 left out of
  // Revolut's box — the box offered Revolut's old figure — and the reading
  // reported 400 spent without a record.
  const win = tx(400, 23, { type: "income", description: "Stoiximan" });
  const read = (rev: number) => readCheckIns([c1, reading("c2", "2026-09-23T20:00:00", { eb: 1950, rev, cash: 120 })], accounts, [win])[1];

  it("is listed under the main bank, marked as guessed, which is where the reading looks for it", () => {
    const pending = pendingByAccount(accounts, readCheckIns([c1], accounts, [win])[0], [win]);
    expect(pending.eb).toEqual([{ tx: win, delta: 400, assumed: true }]);
    expect(pending.rev).toBeUndefined();
  });

  it("reads as 400 missing when Revolut keeps its old figure, and as nothing once the 400 is typed into it", () => {
    expect(read(180).unlogged).toBe(-400);
    expect(read(580).unlogged).toBe(0);
  });

  it("is listed under Revolut once the record names it", () => {
    const named = { ...win, accountId: "rev" };
    const pending = pendingByAccount(accounts, readCheckIns([c1], accounts, [named])[0], [named]);
    expect(pending.rev).toEqual([{ tx: named, delta: 400, assumed: false }]);
    expect(pending.eb).toBeUndefined();
  });
});

describe("unloggedBetween", () => {
  it("adds the gaps found by readings inside the stretch", () => {
    const c3 = reading("c3", "2026-10-05T10:00:00", { eb: 1800, rev: 214.5, cash: 25 });
    const readings = readCheckIns([c1, c2, c3], accounts, logged);
    // c2 found −47.80; c3 found 1,800 − 1,842.30 = −42.30 with nothing written.
    expect(unloggedBetween(readings, new Date(2026, 8, 1), new Date(2026, 8, 30, 23, 59))).toBe(-47.8);
    expect(unloggedBetween(readings, new Date(2026, 9, 1), new Date(2026, 9, 31))).toBe(-42.3);
    expect(unloggedBetween(readings, new Date(2026, 8, 1), new Date(2026, 9, 31))).toBe(-90.1);
  });
});

describe("withoutAccount", () => {
  it("takes the account out of every reading and drops readings left empty", () => {
    const onlyCash = reading("c0", "2026-09-01T10:00:00", { cash: 10 });
    const left = withoutAccount([onlyCash, c1], "cash");
    expect(left.map((c) => c.id)).toEqual(["c1"]);
    expect(left[0].amounts).toEqual({ eb: 1950, rev: 180 });
  });
});

describe("daysSince", () => {
  it("counts whole days, and nothing without a reading", () => {
    const [first] = readCheckIns([c1], accounts, []);
    expect(daysSince(first, new Date("2026-09-30T17:00:00"))).toBe(8);
    expect(daysSince(undefined)).toBeUndefined();
  });
});

describe("realDelta", () => {
  it("leaves a goal move out and keeps an investment in", () => {
    expect(realDelta(tx(100, 1, { isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit" }))).toBe(0);
    expect(realDelta(tx(100, 1, { isInvestmentTransaction: true, contributionType: "deposit" }))).toBe(-100);
    expect(realDelta(tx(100, 1, { type: "income" }))).toBe(100);
  });
});

describe("parseAmount", () => {
  it("reads the ways a Greek keyboard writes money", () => {
    expect(parseAmount("1.842,30")).toBe(1842.3);
    expect(parseAmount("1842,30")).toBe(1842.3);
    expect(parseAmount("1842.30")).toBe(1842.3);
    expect(parseAmount("1.842")).toBe(1842);
    expect(parseAmount("1,842.30")).toBe(1842.3);
    expect(parseAmount("25")).toBe(25);
    expect(parseAmount("-120,5")).toBe(-120.5);
    expect(parseAmount(" 214,50 € ")).toBe(214.5);
    // Any of the three currencies, as a sign or a code, before or after.
    expect(parseAmount("$1,842.30")).toBe(1842.3);
    expect(parseAmount("£25")).toBe(25);
    expect(parseAmount("120,40 USD")).toBe(120.4);
  });

  it("refuses what is not a number", () => {
    expect(parseAmount("")).toBeUndefined();
    expect(parseAmount("abc")).toBeUndefined();
    expect(parseAmount("12,3,4")).toBeUndefined();
  });
});

// ─── The sorted timeline against walking every record ───────────────────────
//
// The readings are worked out from the records sorted once, with running
// totals, rather than by checking every record against every reading. The two
// must agree to the cent on everything — so the long way is written out here,
// straight from `isAfterReading`, and both are run on the same messy data:
// records on a reading's own day typed before, after and at the very same
// millisecond, backfilled ones, unstamped ones, unreadable dates, Firestore-
// style timestamps, goals and investments both ways.

describe("readings from the sorted timeline", () => {
  // A small seeded generator, so a failure can be run again exactly.
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const round2 = (x: number) => Math.round(x * 100) / 100;
  const HOUR = 60 * 60 * 1000;

  function dataset(seed: number) {
    const r = random(seed);
    const pick = <T,>(items: T[]) => items[Math.floor(r() * items.length)];
    const start = new Date(2026, 7, 25).getTime();

    const readings: BalanceCheckIn[] = Array.from({ length: 12 }, (_, i) => {
      const at = new Date(start + Math.floor(r() * 60 * 24) * HOUR + Math.floor(r() * HOUR));
      const amounts: Record<string, number> = { eb: round2(r() * 3000) };
      if (r() > 0.3) amounts.rev = round2(r() * 400);
      if (r() > 0.5) amounts.cash = round2(r() * 150);
      return { id: `r${i}`, at: at.toISOString(), amounts };
    });
    const readingTimes = readings.map((c) => new Date(c.at));

    const transactions: Transaction[] = Array.from({ length: 400 }, (_, i) => {
      // A third of the records land on some reading's own day, to crowd the ties.
      const onReadingDay = r() < 0.35;
      const base = onReadingDay ? pick(readingTimes) : new Date(start + Math.floor(r() * 62) * 24 * HOUR);
      const date = new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.floor(r() * 24));

      let createdAt: unknown;
      const c = r();
      if (onReadingDay && c < 0.15) createdAt = new Date(base.getTime()); // the very same millisecond
      else if (c < 0.55) createdAt = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(r() * 24), Math.floor(r() * 60));
      else if (c < 0.7) createdAt = new Date(date.getTime() + (1 + Math.floor(r() * 6)) * 24 * HOUR); // backfilled later
      else if (c < 0.8) createdAt = undefined; // not stamped by the server yet
      else if (c < 0.85) createdAt = new Date(Number.NaN);
      else createdAt = { seconds: Math.floor((date.getTime() + Math.floor(r() * 20) * HOUR) / 1000), nanoseconds: 0 };

      const kind = r();
      const amount = round2(0.01 + r() * 499.99);
      const extra: Partial<Transaction> =
        kind < 0.5
          ? { type: "expense" }
          : kind < 0.7
            ? { type: "income" }
            : kind < 0.85
              ? { type: "expense", isGoalTransaction: true, contributionType: r() < 0.7 ? "deposit" : "withdrawal" }
              : { type: "expense", isInvestmentTransaction: true, contributionType: r() < 0.7 ? "deposit" : "withdrawal" };

      const rawDate: unknown = r() < 0.02 ? new Date(Number.NaN) : r() < 0.3 ? { seconds: Math.floor(date.getTime() / 1000), nanoseconds: 0 } : date;
      return { id: `x${i}`, userId: "u", amount, categoryId: "c", description: "", date: rawDate, createdAt, updatedAt: createdAt, ...extra } as Transaction;
    });

    return { readings, transactions };
  }

  // The long way, straight from the rule.
  const walkedGoalHeldAt = (txs: Transaction[], at: Date) => round2(txs.reduce((sum, t) => (isAfterReading(t, at) ? sum : sum + goalHeldDelta(t)), 0));
  const walkedMoved = (txs: Transaction[], from: Date, to: Date) => txs.filter((t) => isAfterReading(t, from) && !isAfterReading(t, to)).reduce((sum, t) => sum + realDelta(t), 0);

  it.each([1, 2, 3, 7, 42, 2026])("agrees with walking every record, to the cent (seed %i)", (seed) => {
    const { readings: checkIns, transactions } = dataset(seed);
    const found = readCheckIns(checkIns, accounts, transactions);
    const anchors = balanceAnchors(found, transactions);

    expect(found).toHaveLength(12);
    found.forEach((reading, i) => {
      // What sat in goals, and so the anchor the balance counts from.
      expect(goalHeldAt(transactions, reading.at)).toBe(walkedGoalHeldAt(transactions, reading.at));
      expect(anchors[i].amount).toBe(round2(reading.total - walkedGoalHeldAt(transactions, reading.at)));
      if (i === 0) return;

      const previous = found[i - 1].checkIn;
      const current = reading.checkIn;
      const present = Object.keys(current.amounts);
      const carried = present.filter((id) => id in previous.amounts).reduce((sum, id) => sum + previous.amounts[id], 0);
      const joined = present.filter((id) => !(id in previous.amounts)).reduce((sum, id) => sum + current.amounts[id], 0);
      const expected = round2(carried + joined + walkedMoved(transactions, found[i - 1].at, reading.at));
      expect(reading.expected).toBe(expected);
      expect(reading.unlogged).toBe(round2(reading.total - expected));
    });
  });

  it("orders records and readings exactly as isAfterReading decides", () => {
    const { readings: checkIns, transactions } = dataset(99);
    let ties = 0;
    for (const c of checkIns) {
      const at = new Date(c.at);
      const [readingDay, readingTime] = readingTimeKey(at);
      for (const t of transactions) {
        const [day, time] = recordReadingKey(t);
        if (day === readingDay && time === readingTime) ties += 1;
        expect(day > readingDay || (day === readingDay && time > readingTime)).toBe(isAfterReading(t, at));
      }
    }
    // The data must actually contain same-moment records, or the tie rule went untested.
    expect(ties).toBeGreaterThan(0);
  });

  it("gives the same answers when asked again with the same list", () => {
    const { readings: checkIns, transactions } = dataset(5);
    const first = readCheckIns(checkIns, accounts, transactions).map((r) => r.unlogged);
    const again = readCheckIns(checkIns, accounts, transactions).map((r) => r.unlogged);
    expect(again).toEqual(first);
  });
});

describe("putting a reading's difference to rest", () => {
  // The 11 October reading again: +400 recorded with no card, Revolut read at its old figure.
  const win = tx(400, 23, { type: "income", description: "Stoiximan" });
  const wrong = reading("c2", "2026-09-23T20:00:00", { eb: 1950, rev: 180, cash: 120 });
  const later = reading("c3", "2026-09-25T20:00:00", { eb: 1950, rev: 580, cash: 120 });

  it("corrected figures make the difference go, and the next reading's with it", () => {
    const before = readCheckIns([c1, wrong, later], accounts, [win]);
    expect(before[1].unlogged).toBe(-400);
    // Read right on the 25th, the next reading "finds" the 400 that was never missing.
    expect(before[2].unlogged).toBe(400);

    const fixed = readCheckIns([c1, { ...wrong, amounts: { ...wrong.amounts, rev: 580 } }, later], accounts, [win]);
    expect(fixed[1].unlogged).toBe(0);
    expect(fixed[2].unlogged).toBe(0);
  });

  it("an accepted difference stays quiet only while it is the same difference", () => {
    const accepted = { ...wrong, acceptedGap: -400 };
    expect(gapAccepted(readCheckIns([c1, accepted], accounts, [win])[1])).toBe(true);
    // A forgotten 50 written afterwards changes what the reading found: it speaks again.
    const forgotten = tx(50, 22, { createdDay: 26 });
    const after = readCheckIns([c1, accepted], accounts, [win, forgotten])[1];
    expect(after.unlogged).toBe(-350);
    expect(gapAccepted(after)).toBe(false);
  });

  it("is never accepted without having been", () => {
    expect(gapAccepted(readCheckIns([c1, wrong], accounts, [win])[1])).toBe(false);
  });
});

// ── Item 97a: forms must name the card; stored records keep counting as before ──

describe("storedCardName — what a stored record's card is called", () => {
  const t = i18n.getFixedT("en");

  it("its name, that it was deleted, or nothing when it names none", () => {
    expect(storedCardName("rev", accounts, t)).toBe("Revolut");
    expect(storedCardName("gone", accounts, t)).toBe("Deleted card");
    expect(storedCardName("", accounts, t)).toBeUndefined();
    expect(storedCardName(undefined, accounts, t)).toBeUndefined();
    // No cards (or not loaded yet): nothing is called deleted.
    expect(storedCardName("gone", [], t)).toBeUndefined();
  });
});

describe("chosenAccount — what a form writes (item 97a)", () => {
  it("is the place chosen while it exists, the only place when there is one, and nothing otherwise", () => {
    expect(chosenAccount(accounts, "rev")).toBe("rev");
    // Nothing chosen, or a card deleted since: asked again, never the main one.
    expect(chosenAccount(accounts, "")).toBe("");
    expect(chosenAccount(accounts, undefined)).toBe("");
    expect(chosenAccount(accounts, "gone")).toBe("");
    // One place only: it is the answer.
    expect(chosenAccount([accounts[2]], "")).toBe("cash");
    expect(chosenAccount([accounts[2]], "gone")).toBe("cash");
    // No places at all: nothing to name.
    expect(chosenAccount([], "")).toBe("");
  });

  it("a correction keeps the deleted card its record names, until another is chosen", () => {
    expect(chosenAccount(accounts, "gone", "gone")).toBe("gone");
    // Not even the only place there is takes it over.
    expect(chosenAccount([accounts[2]], "gone", "gone")).toBe("gone");
    expect(accountMissing(accounts, "gone", "gone")).toBe(false);
    expect(chosenAccount(accounts, "rev", "gone")).toBe("rev");
    // A record that names none is still asked for one.
    expect(accountMissing(accounts, "", "")).toBe(true);
  });

  it("asks only where there is something to choose and nothing is chosen", () => {
    expect(accountMissing(accounts, "")).toBe(true);
    expect(accountMissing(accounts, "gone")).toBe(true);
    expect(accountMissing(accounts, "eb")).toBe(false);
    expect(accountMissing([accounts[2]], "")).toBe(false);
    expect(accountMissing([], "")).toBe(false);
  });
});

describe("old records that name no card: the totals do not move (item 97a)", () => {
  // Read on the 21st (Eurobank 1,950 · Revolut 180 · cash 120 = 2,250). Since
  // then, written before cards were required, none naming a card: an expense,
  // an income, and 100 put into a goal and kept in the bank.
  const goalIn = tx(100, 25, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit", goalId: "g" });
  const old = [tx(62.4, 23), tx(300, 24, { type: "income" }), goalIn];
  const readings = readCheckIns([c1], accounts, old);

  it("still counts them all on the main account", () => {
    const expected = expectedByAccount(accounts, readings[0], old);
    // By hand: Eurobank 1,950 − 62.40 + 300 (the goal's 100 never left the bank).
    expect(expected).toEqual({ eb: 2187.6, rev: 180, cash: 120 });
    const pending = pendingByAccount(accounts, readings[0], old);
    expect(pending.eb.every((p) => p.assumed)).toBe(true);
  });

  it("projects the same total two ways: the accounts summed, and the reading plus the records", () => {
    const expected = expectedByAccount(accounts, readings[0], old);
    const summed = Object.values(expected).reduce((a, b) => a + b, 0);
    expect(summed).toBeCloseTo(projectedTotal(readings[0], old), 2);
    expect(summed).toBeCloseTo(2250 - 62.4 + 300, 2);
  });

  it("finds no gap when the bank shows exactly that, and the goal's 100 as set aside, not spent", () => {
    const next = reading("n", "2026-09-28T19:00:00", { eb: 2187.6, rev: 180, cash: 120 });
    expect(readCheckIns([c1, next], accounts, old)[1].unlogged).toBe(0);
    expect(goalHeldTotal(old)).toBe(100);
    // The goal's money, per account, is on the main one — and adds up to the total.
    expect(goalHeldByAccount(accounts, old)).toEqual({ eb: 100 });
  });
});

// ── Item 97d: what a card holds that is not already in a goal ────────────────

describe("free money per account (item 97d)", () => {
  const goalTx = (amount: number, day: number, over: Partial<Transaction> = {}) =>
    tx(amount, day, { type: "investment" as Transaction["type"], isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit", goalId: "g", ...over });

  it("is the expected balance less the goal money kept in it — reconciled against the reading by hand", () => {
    const rows = [
      goalTx(150, 19, { accountId: "rev" }), // before the reading: the reading holds it
      goalTx(30, 20, { accountId: "rev", contributionType: "withdrawal" }),
      goalTx(40, 24, { accountId: "rev" }), // after: still in Revolut, set aside
      goalTx(70, 24, { accountId: "rev", heldBy: "Athanasia" }), // handed over: left the card
      tx(25, 25, { accountId: "rev" }), // an ordinary expense
      goalTx(60, 25), // names no card: the main one's
    ];
    const latest = readCheckIns([c1], accounts, rows).at(-1);
    const free = freeByAccount(accounts, latest, rows);

    // Revolut by hand: read 180; since, −70 handed over, −25 spent → 85 there.
    // Set aside in it: 150 − 30 + 40 = 160 → free 85 − 160 = −75.
    expect(free.rev).toEqual({ expected: 85, held: 160, free: -75 });
    // Eurobank: read 1,950, nothing left it; the 60 kept there → 1,890 free.
    expect(free.eb).toEqual({ expected: 1950, held: 60, free: 1890 });
    expect(free.cash).toEqual({ expected: 120, held: 0, free: 120 });
    // Second route: what the banks hold in all, less everything in goals, is the free money summed.
    const allFree = Object.values(free).reduce((sum, f) => sum + f.free, 0);
    expect(allFree).toBeCloseTo(projectedTotal(latest!, rows) - goalHeldTotal(rows), 2);
  });

  it("is unknown — absent — with no reading, and for an account the reading did not read", () => {
    expect(freeByAccount(accounts, undefined, [])).toEqual({});
    const partial = readCheckIns([reading("p", "2026-09-21T18:00:00", { eb: 500 })], accounts, []).at(-1);
    expect(Object.keys(freeByAccount(accounts, partial, []))).toEqual(["eb"]);
  });

  it("orders the places most free first, the unknown ones last in their usual order", () => {
    const free = {
      eb: { expected: 50, held: 0, free: 50 },
      rev: { expected: 900, held: 0, free: 900 },
    };
    const many: MoneyAccount[] = [...accounts, { id: "x", name: "X", kind: "bank" }];
    expect(orderByFree(many, free).map((a) => a.id)).toEqual(["rev", "eb", "cash", "x"]);
    // Equal free money keeps the usual order.
    expect(orderByFree(accounts, { eb: free.eb, rev: { ...free.rev, free: 50 } }).map((a) => a.id)).toEqual(["eb", "rev", "cash"]);
  });
});

describe("spending more than an account holds (owner, 2026-11-24)", () => {
  // Read on the 21st: Eurobank 1,950, Revolut 180, cash 120. Three expenses
  // since (62.40 + 45 + 13 = 120.40) all land on the main account, Eurobank:
  // 1,950 − 120.40 = 1,829.60 — the figure `expectedByAccount` gives above.
  const readings = readCheckIns([c1], accounts, logged);
  const latest = readings[0];
  const check = (id: string | undefined, amount: number) => spendCheck(accounts, latest, logged, id, amount);

  it("says nothing while the money is there", () => {
    expect(check("cash", 120)).toEqual({ kind: "ok" });
    expect(check("cash", 119.995)).toEqual({ kind: "ok" });
    expect(check("eb", 1829.6)).toEqual({ kind: "ok" });
  });

  it("REFUSES cash that is not there, and says how much is missing", () => {
    // His own case: 3,00 € of cash and a 3,50 € expense. Here: 120 and 120.50.
    expect(check("cash", 120.5)).toEqual({ kind: "refuse", on: "cash", holds: 120, short: 0.5 });
    // A second way to the same gap: the amount less what the reading said the
    // pocket held, nothing since having touched the cash.
    const cashSince = logged.filter((row) => row.accountId === "cash");
    expect(cashSince).toHaveLength(0);
    expect(120.5 - c1.amounts.cash).toBeCloseTo(0.5, 2);
  });

  it("refuses a card below zero too, in its own words (owner, 2026-11-24)", () => {
    // «ούτε οι κάρτες να μπορούν να πάνε κάτω από το 0». The kind is kept so
    // the message can differ: a card more often means the balance is behind.
    expect(check("eb", 1900)).toEqual({ kind: "refuse", on: "bank", holds: 1829.6, short: 70.4 });
    expect(check("rev", 200)).toEqual({ kind: "refuse", on: "bank", holds: 180, short: 20 });
    // Reconciled the other way: Revolut was read at 180 and nothing since
    // touched it, so 200 is exactly 20 more than it holds.
    expect(200 - c1.amounts.rev).toBe(20);
  });

  it("never refuses on a guess: no account, no reading, an unread account, an empty amount", () => {
    expect(check(undefined, 500)).toEqual({ kind: "ok" });
    expect(check("gone", 500)).toEqual({ kind: "ok" });
    expect(spendCheck(accounts, undefined, logged, "cash", 500)).toEqual({ kind: "ok" });
    expect(check("cash", 0)).toEqual({ kind: "ok" });
    expect(check("cash", Number.NaN)).toEqual({ kind: "ok" });
    // An account the reading never read: added after it.
    const added = [...accounts, { id: "new", name: "Νέο", kind: "cash" } as MoneyAccount];
    expect(spendCheck(added, latest, logged, "new", 999)).toEqual({ kind: "ok" });
  });

  it("counts what was spent since the reading, not only the reading", () => {
    // 13 € of the cash already went on the 26th, so the pocket holds 107, not 120.
    const rows = [...logged, tx(13, 26, { accountId: "cash" })];
    const fresh = readCheckIns([c1], accounts, rows);
    expect(spendCheck(accounts, fresh[0], rows, "cash", 110)).toEqual({ kind: "refuse", on: "cash", holds: 107, short: 3 });
    // Reconciled the other way: 120 read − 13 spent = 107 in the pocket.
    expect(expectedByAccount(accounts, fresh[0], rows).cash).toBe(107);
  });
});

describe("a card that can go below zero (R16, owner's «Β», 2026-12-08)", () => {
  // Same reading as above: Revolut read at 180, nothing since touched it, so it holds 180.
  const readings = readCheckIns([c1], accounts, logged);
  const latest = readings[0];
  const marked = (extra: Partial<MoneyAccount>) => accounts.map((acc) => (acc.id === "rev" ? { ...acc, ...extra } : acc));
  const check = (list: MoneyAccount[], id: string, amount: number) => spendCheck(list, latest, logged, id, amount);

  it("«Ναι» with no limit: never refused, and says where it lands", () => {
    // 300 from 180: 180 − 300 = −120.
    expect(check(marked({ belowZero: true }), "rev", 300)).toEqual({ kind: "below", holds: 180, goesTo: -120 });
    expect(c1.amounts.rev - 300).toBe(-120);
  });

  it("«Ναι» with a limit: a note inside it, refused past it, by how much", () => {
    const list = marked({ belowZero: true, belowZeroLimit: 1500 });
    // 300: lands at −120, inside −1,500.
    expect(check(list, "rev", 300)).toEqual({ kind: "below", holds: 180, goesTo: -120, limit: 1500 });
    // Exactly to the limit: 180 + 1,500 = 1,680 — still allowed.
    expect(check(list, "rev", 1680)).toEqual({ kind: "below", holds: 180, goesTo: -1500, limit: 1500 });
    // 2,000: room is 1,680, so 320 too much. Second way: −1,820 lands 320 under −1,500.
    expect(check(list, "rev", 2000)).toEqual({ kind: "refuse", on: "limit", holds: 180, short: 320, limit: 1500 });
    expect(c1.amounts.rev - 2000 - -1500).toBe(-320);
  });

  it("inside its balance it says nothing, marked or not", () => {
    expect(check(marked({ belowZero: true, belowZeroLimit: 100 }), "rev", 180)).toEqual({ kind: "ok" });
  });

  it("«Όχι», and every card never asked, is held at zero as before", () => {
    expect(check(marked({ belowZero: false }), "rev", 200)).toEqual({ kind: "refuse", on: "bank", holds: 180, short: 20 });
    expect(check(accounts, "rev", 200)).toEqual({ kind: "refuse", on: "bank", holds: 180, short: 20 });
  });

  it("cash can never go below zero, whatever is stored on it", () => {
    const list = accounts.map((acc) => (acc.id === "cash" ? { ...acc, belowZero: true, belowZeroLimit: 500 } : acc));
    expect(check(list, "cash", 120.5)).toEqual({ kind: "refuse", on: "cash", holds: 120, short: 0.5 });
  });

  it("a stored limit that is not a positive number counts as none", () => {
    expect(check(marked({ belowZero: true, belowZeroLimit: -5 }), "rev", 5000)).toEqual({ kind: "below", holds: 180, goesTo: -4820 });
  });
});

describe("editing a record that already took money (owner, 2026-11-24)", () => {
  // Cash read at 120 with nothing since: `logged` all land on the main account.
  const spent = [...logged, tx(100, 26, { accountId: "cash" })];
  const fresh = readCheckIns([c1], accounts, spent);

  it("asks only for the DIFFERENCE, not for the whole new amount", () => {
    // The pocket now reads 20: 120 read, 100 spent by the record being edited.
    expect(expectedByAccount(accounts, fresh[0], spent).cash).toBe(20);
    // Raising that record to 115 asks for 15 more, and 20 is there.
    expect(spendCheck(accounts, fresh[0], spent, "cash", 115, 100)).toEqual({ kind: "ok" });
    // Without giving the old amount back it would read as 115 against 20 — the bug this prevents.
    expect(spendCheck(accounts, fresh[0], spent, "cash", 115)).toEqual({ kind: "refuse", on: "cash", holds: 20, short: 95 });
  });

  it("still refuses when even the difference is not there", () => {
    // 121 against the 120 the pocket held before the record: one euro short.
    expect(spendCheck(accounts, fresh[0], spent, "cash", 121, 100)).toEqual({ kind: "refuse", on: "cash", holds: 120, short: 1 });
    // Reconciled the other way: 20 left + 100 given back = 120, and 121 − 120 = 1.
    expect(20 + 100).toBe(c1.amounts.cash);
  });

  it("a correction that asks for no more than it took is never held, even on an account already below zero", () => {
    // 120 read − 100 − 40 = −20: the pocket is short already, and lowering the 100 to 90 only helps.
    const below = [...spent, tx(40, 27, { accountId: "cash" })];
    const read = readCheckIns([c1], accounts, below)[0];
    expect(expectedByAccount(accounts, read, below).cash).toBe(-20);
    expect(spendCheck(accounts, read, below, "cash", 90, 100)).toEqual({ kind: "ok" });
    expect(spendCheck(accounts, read, below, "cash", 100, 100)).toEqual({ kind: "ok" });
    // 101 asks for one more: −20 + 100 = 80 is what it could be, 21 too much.
    expect(spendCheck(accounts, read, below, "cash", 101, 100)).toEqual({ kind: "refuse", on: "cash", holds: 80, short: 21 });
  });

  it("gives nothing back when the record moves to another account", () => {
    // The same record moved onto Revolut (180, untouched): the whole 115 leaves THAT card.
    expect(spendCheck(accounts, fresh[0], spent, "rev", 115, 0)).toEqual({ kind: "ok" });
    expect(spendCheck(accounts, fresh[0], spent, "rev", 215, 0)).toEqual({ kind: "refuse", on: "bank", holds: 180, short: 35 });
  });
});

describe("a payment of a day the last reading has already counted (R82)", () => {
  // Read on 21 September at 18:00: cash 120. A payment of 500 cannot come out of it — unless it already had.
  const latest = readCheckIns([c1], accounts, logged)[0];
  const on = (when: { date: Date; createdAt?: Date }) => spendCheck(accounts, latest, logged, "cash", 500, 0, when);
  const refused = { kind: "refuse", on: "cash", holds: 120, short: 380 };

  it("is not weighed on an earlier day, and is on a later one", () => {
    expect(on({ date: new Date(2026, 8, 20) })).toEqual({ kind: "ok" });
    expect(on({ date: new Date(2026, 8, 22) })).toEqual(refused);
  });

  it("on the reading's own day, one written now came after it", () => {
    expect(on({ date: new Date(2026, 8, 21) })).toEqual(refused);
    expect(on({ date: new Date(2026, 8, 21), createdAt: new Date(2026, 8, 21, 9) })).toEqual({ kind: "ok" });
  });

  it("agrees with what the balance does once it is written", () => {
    // The second way: write it, and read the pocket again.
    const cashWith = (day: number) => expectedByAccount(accounts, latest, [...logged, tx(500, day, { accountId: "cash", createdDay: 30 })]).cash;
    expect(cashWith(20)).toBe(120);
    expect(cashWith(22)).toBe(120 - 500);
  });
});

describe("a card before → after, on a form's check (R102)", () => {
  const latest = readCheckIns([c2], accounts, logged).at(-1)!;
  const euro = (n: number) => `€${n.toFixed(2)}`;
  const line = (day: Date, delta: number) => {
    const now = expectedByAccount(accounts, latest, logged).eb;
    return cardMoveLine(now, countedByReading(day, latest) ? now : now + delta, euro, i18n.t);
  };

  // The figure promised is the one the card shows once the record is really there — found the other way round, by adding it.
  it.each([20, 27, 28, 29, 30])("paid on 2026-09-%i: it promises what the card then shows", (day) => {
    const record = { ...tx(100, day), createdAt: undefined as unknown as Date, accountId: "eb" };
    const before = expectedByAccount(accounts, latest, logged).eb;
    const after = expectedByAccount(accounts, latest, [...logged, record]).eb;
    expect(line(record.date, -100).value).toBe(before === after ? i18n.t("accounts.cardUnchanged") : `${euro(before)} → ${euro(after)}`);
    expect(before === after).toBe(day < 28);
  });

  it("says why it stays, only when it stays", () => {
    expect(line(new Date(2026, 8, 20), -100)).toEqual({ value: i18n.t("accounts.cardUnchanged"), sub: i18n.t("accounts.cardCounted") });
    expect(line(new Date(2026, 8, 30), 50)).toEqual({ value: "€1842.30 → €1892.30" });
  });

  it("no day yet, or no reading: nothing has been counted", () => {
    expect(countedByReading(undefined, latest)).toBe(false);
    expect(countedByReading(new Date(2020, 0, 1), undefined)).toBe(false);
  });
});
