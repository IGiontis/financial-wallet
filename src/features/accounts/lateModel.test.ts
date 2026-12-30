import { expect, it } from "vitest";
import { expectedByAccount, projectedTotal, readCheckIns, withAccounts, withLateReading, withReading, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";
import { laidOn } from "../../shared/utils/lateChange";
import type { Transaction } from "../../shared/types/IndexTypes";
const DAY = new Date(2027, 0, 5);
const time = (step: number) => new Date(2027, 0, 5, 6, step * 20);
let n = 0;
const spent = (accountId: string, amount: number, when: Date) => ({ id: `t${++n}`, userId: "u", type: "expense", amount, categoryId: "c", description: "", date: DAY, createdAt: when, updatedAt: when, accountId }) as Transaction;
const bank = (id: string): MoneyAccount => ({ id, name: id, kind: "bank" });
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// The PC has no connection from the first step to the last; the phone writes to the account all along.
it.each(Array.from({ length: 200 }, (_, i) => i + 1))("run %i", (seed) => {
  const next = random(seed);
  const cents = (max: number) => Math.round(next() * max * 100) / 100;
  const start = withAccounts([], [bank("a"), bank("b")]);
  const first: BalanceCheckIn = { id: "r0", at: time(0).toISOString(), amounts: { a: 1000, b: 500 } };
  const pc = { accounts: start, list: [first], records: [] as Transaction[] };
  let there = [first], theirs: Transaction[] = [];
  const cents0: Record<string, number> = { a: 100000, b: 50000 };
  let missing = 0;
  const read = (cards: MoneyAccount[]) => Object.fromEntries(cards.map(({ id }) => { const less = Math.round(cents(5) * 100); cents0[id] -= less; missing += less; return [id, cents0[id] / 100]; }));
  for (let step = 1; step <= 10; step++) {
    const onPc = next() < 0.5, does = next();
    if (does < 0.45) {
      const from = onPc ? pc.accounts : start;
      const card = from[Math.floor(next() * from.length)].id;
      const tx = spent(card, cents(30), time(step));
      cents0[card] -= Math.round(tx.amount * 100);
      if (onPc) pc.records = [...pc.records, tx]; else theirs = [...theirs, tx];
    } else if (onPc && does < 0.7) {
      const id = `new ${step}`, holds = cents(400);
      pc.list = withReading(pc.list, { id: `r${step}`, at: time(step).toISOString(), amounts: { [id]: holds } }, pc.accounts, pc.records);
      pc.accounts = withAccounts(pc.accounts, [bank(id)]);
      cents0[id] = Math.round(holds * 100);
    } else if (onPc) pc.list = withReading(pc.list, { id: `r${step}`, at: time(step).toISOString(), amounts: read(pc.accounts) }, pc.accounts, pc.records);
    else there = withReading(there, { id: `r${step}`, at: time(step).toISOString(), amounts: read(start) }, start, theirs);
  }
  const all = [...pc.records, ...theirs];
  const list = laidOn(there, [first], pc.list, (l, e) => withLateReading(l as BalanceCheckIn[], e as BalanceCheckIn, pc.accounts, all)) as BalanceCheckIn[];
  const readings = readCheckIns(list, pc.accounts, all);
  const latest = readings.at(-1)!;
  expect(Object.fromEntries(Object.entries(expectedByAccount(pc.accounts, latest, all)).map(([id, x]) => [id, Math.round(x * 100)]))).toEqual(cents0);
  expect(Math.round(projectedTotal(latest, all) * 100)).toBe(Object.values(cents0).reduce((x, y) => x + y, 0));
  expect(Math.round(readings.reduce((sum, r) => sum + (r.unlogged ?? 0), 0) * 100)).toBe(-missing || 0);
});
