import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InvestmentContribution, InvestmentGoal, Transaction, UpdateTransactionDTO } from "../../shared/types/IndexTypes";
import { goalPaid } from "../../shared/utils/moneyModel";
import { adjustCheckInsForEdit, expectedByAccount, goalHeldTotal, readCheckIns, realDelta, type BalanceCheckIn, type MoneyAccount } from "../accounts/accountsUtils";
import { monthlyFlows } from "../analytics/analyticsUtils";
import { goalSpendRecords } from "./goalEnd";
import { goalExpenseEdit, goalExpenseEditable, movedToPart, paidByHolder, type GoalExpenseEdit } from "./goalExpenseEdit";
import { pairOldGoalSpends } from "./goalSpending";
import { computeGoalStats } from "./investmentsUtils";

// An expense a goal paid, corrected. Every figure is worked a second way: `Life` below is the same money kept by hand, in
// whole cents, with none of the app's own functions; and each correction against deleting the expense and writing it afresh.

const NOW = new Date(2026, 11, 26, 12);
const day = (month: number, d: number, hour = 0) => new Date(2026, month - 1, d, hour);
const WORDS = { spent: "s", back: "b", fromGoal: "f" };
const GOAL = { id: "g", userId: "u", name: "Trip", goalType: "targeted", targetAmount: 1200, isActive: true, createdAt: day(9, 1), updatedAt: day(9, 1) } as unknown as InvestmentGoal;
const ACCOUNTS = [
  { id: "A", name: "Alpha", kind: "bank", main: true },
  { id: "B", name: "Beta", kind: "bank" },
  { id: "C", name: "Cash", kind: "cash" },
] as MoneyAccount[];
const CARDS = ["A", "B", "C"];
const START: Record<string, number> = { A: 200000, B: 150000, C: 90000 };

let made = 0;
const newId = () => `new-${++made}`;

// ─── The money kept by hand, in cents ────────────────────────────────────────

/** `holder`: someone given it to keep, from that card; without one it stays there. */
interface Deposit {
  amount: number;
  card: string;
  holder?: string;
}
/** `at`: who or which card the goal's money came from. */
interface Piece {
  at: string;
  held: boolean;
  amount: number;
}
interface Pay {
  id: string;
  amount: number;
  card: string;
  date: Date;
  written: Date;
  /** Who held the goal's money paid it, so its order starts from them. */
  byHolder: boolean;
  pieces: Piece[];
}
type Change = Partial<Pick<Pay, "amount" | "card" | "date">>;
interface Life {
  deposits: Deposit[];
  pays: Pay[];
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const placeOf = (d: Deposit) => d.holder ?? d.card;
const ofGoal = (p: Pay) => sum(p.pieces.map((x) => x.amount));
/** What an expense takes from its card: what a holder paid never passed through it. */
const offCard = (p: Pay) => p.amount - sum(p.pieces.filter((x) => x.held).map((x) => x.amount));

/** The goal pays `amount` out of what these deposits leave after `others`: the holders who paid it before, the other ones, the paying card's own part, the rest. */
function pieces(deposits: Deposit[], others: Pay[], { amount, card, byHolder, before = [] }: { amount: number; card: string; byHolder: boolean; before?: Piece[] }): Piece[] {
  const places = [...new Set(deposits.map(placeOf))].map((at) => ({
    at,
    held: !!deposits.find((d) => placeOf(d) === at)!.holder,
    has: sum(deposits.filter((d) => placeOf(d) === at).map((d) => d.amount)) - sum(others.flatMap((p) => p.pieces.filter((x) => x.at === at).map((x) => x.amount))),
  }));
  const holders = [...before.filter((x) => x.held).map((x) => x.at), ...places.filter((p) => p.held).map((p) => p.at)];
  const cards = [card, ...places.filter((p) => !p.held).map((p) => p.at)];
  const out: Piece[] = [];
  let left = amount;
  for (const at of new Set([...(byHolder ? holders : []), ...cards])) {
    const place = places.find((p) => p.at === at);
    const part = Math.min(place?.has ?? 0, left);
    if (part > 0) out.push({ at, held: place!.held, amount: part });
    left -= Math.max(part, 0);
  }
  return out;
}

function lifeOf(deposits: Deposit[], pays: Omit<Pay, "pieces" | "written">[]): Life {
  const life: Life = { deposits, pays: [] };
  for (const p of pays) life.pays.push({ ...p, written: new Date(p.date.getTime() + 12 * 3600e3), pieces: pieces(deposits, life.pays, p) });
  return life;
}

const corrected = (life: Life, id: string, { amount, card, date }: Change): Life => ({
  ...life,
  pays: life.pays.map((p) => {
    if (p.id !== id) return p;
    const is = { ...p, amount: amount ?? p.amount, card: card ?? p.card, date: date ?? p.date };
    return { ...is, pieces: pieces(life.deposits, life.pays.filter((o) => o.id !== id), { ...is, byHolder: p.pieces.some((x) => x.held), before: p.pieces }) };
  }),
});

/** Whether a reading saw it: of an earlier day, or of the same and written before it. */
const saw = (at: Date, p: Pay) => p.date < day(at.getMonth() + 1, at.getDate()) || (p.date.toDateString() === at.toDateString() && p.written <= at);

/** What the bank shows on a card, the deposits given to someone all before the first reading. */
const shows = (life: Life, card: string, at: Date) =>
  START[card] - sum(life.deposits.filter((d) => d.holder && d.card === card).map((d) => d.amount)) - sum(life.pays.filter((p) => p.card === card && saw(at, p)).map(offCard));

// ─── The same as the app stores it ───────────────────────────────────────────

interface Lists {
  transactions: Transaction[];
  contributions: InvestmentContribution[];
}

const stamps = (at: Date) => ({ userId: "u", createdAt: at, updatedAt: at });
const mirrorRow = (id: string, { amount, held, at, card, type, date, written, paid }: { amount: number; held: boolean; at: string; card: string; type: "deposit" | "withdrawal"; date: Date; written: Date; paid?: string }) =>
  ({ id, amount: amount / 100, type: "investment", categoryId: "", date, description: "Trip", notes: "s", isInvestmentTransaction: true, isGoalTransaction: true, goalId: "g", goalName: "Trip", contributionType: type, accountId: card, ...(held ? { heldBy: at } : {}), ...(paid ? { paidExpenseId: paid } : {}), ...stamps(written) }) as Transaction;
const contributionRow = (tx: Transaction) => {
  const { id, amount, contributionType, date, notes, accountId, heldBy, paidExpenseId, userId, createdAt, updatedAt } = tx;
  return { id: `c-${id}`, goalId: "g", amount, contributionType, date, notes, accountId, ...(heldBy ? { heldBy } : {}), ...(paidExpenseId ? { paidExpenseId } : {}), userId, createdAt, updatedAt } as InvestmentContribution;
};

function stored(life: Life): Lists {
  const mirrors = life.deposits.map((d, i) => mirrorRow(`dep-${i}`, { ...d, held: !!d.holder, at: placeOf(d), type: "deposit", date: day(10, 1), written: day(10, 1, 9) }));
  const expenses: Transaction[] = [];
  for (const p of life.pays) {
    p.pieces.forEach((x, i) => mirrors.push(mirrorRow(`out-${p.id}-${i}`, { ...x, card: x.held ? p.card : x.at, type: "withdrawal", date: p.date, written: p.written, paid: p.id })));
    expenses.push({ id: p.id, amount: p.amount / 100, type: "expense", categoryId: "travel", description: p.id, date: p.date, accountId: p.card, fromGoalId: "g", fromGoalName: "Trip", fromGoalAmount: ofGoal(p) / 100, ...stamps(p.written) } as Transaction);
  }
  return { transactions: [...mirrors, ...expenses], contributions: mirrors.map(contributionRow) };
}

/** The records written, put on the lists by hand: `null` takes a field off, what is gone goes. */
function written({ transactions, contributions }: Lists, { records }: Pick<GoalExpenseEdit, "records">): Lists {
  const on = <T extends { id: string }>(rows: T[], changes: { id: string; data: object }[], added: { id: string; data: object }[], gone: string[]): T[] => {
    for (const id of [...changes.map((c) => c.id), ...gone]) if (!rows.some((r) => r.id === id)) throw new Error(`${id} is not there`);
    const next = rows
      .filter((r) => !gone.includes(r.id))
      .map((r) => Object.fromEntries(Object.entries({ ...r, ...Object.assign({}, ...changes.filter((c) => c.id === r.id).map((c) => c.data)) }).filter(([, v]) => v !== null && v !== undefined)) as T);
    return [...next, ...added.map(({ id, data }) => ({ ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)), id, ...stamps(new Date()) }) as unknown as T)];
  };
  expect(records.refund.rows).toEqual([]);
  expect(records.ties).toEqual([]);
  return {
    transactions: on(transactions, records.refund.changes, records.transactions, records.gone?.transactionIds ?? []),
    contributions: on(contributions, records.refund.contributionChanges, records.contributions, records.gone?.contributionIds ?? []),
  };
}

const goalOf = (contributions: InvestmentContribution[]) => computeGoalStats(GOAL, contributions);
/** What the form sends: the day only when it changed. */
const dataOf = (was: Transaction, { amount, card, date }: Change): UpdateTransactionDTO =>
  ({ amount: amount === undefined ? was.amount : amount / 100, type: "expense", categoryId: was.categoryId, date, description: was.description, notes: null, metadata: undefined, accountId: card ?? was.accountId ?? null });

/** The correction saved as `EditTransactionModal` does: the records, then the readings with the expense and all that `moved`. */
function correct(lists: Lists, checkIns: BalanceCheckIn[], id: string, change: Change) {
  const expense = lists.transactions.find((tx) => tx.id === id)!;
  const data = dataOf(expense, change);
  const latest = checkIns.at(-1);
  const edit = goalExpenseEdit(goalOf(lists.contributions), lists.contributions, lists.transactions, expense, data, { words: WORDS, newId, readAt: latest && new Date(latest.at) });
  const changed = { ...expense, amount: data.amount!, date: data.date ?? expense.date, accountId: data.accountId ?? undefined };
  const readings = edit.moved.reduce(
    (all, { was, is }) => adjustCheckInsForEdit(all, ACCOUNTS, was ?? { ...is!, amount: 0 }, is ?? { ...was!, amount: 0 }),
    adjustCheckInsForEdit(checkIns, ACCOUNTS, expense, changed),
  );
  return { edit, lists: written(lists, edit), checkIns: readings };
}

const reading = (at: Date, amounts: Record<string, number>) => ({ id: at.toISOString(), at: at.toISOString(), amounts }) as BalanceCheckIn;
const euros = (cents: number) => cents / 100 + 0;
const read = (life: Life, days: Date[]) => days.map((at) => reading(at, Object.fromEntries(CARDS.map((c) => [c, euros(shows(life, c, at))]))));

// ─── The figures, app against hand ───────────────────────────────────────────

const says = (tx: Transaction) =>
  tx.isGoalTransaction ? `${tx.contributionType} ${tx.amount} ${tx.date.toDateString()} ${tx.heldBy ?? "-"} ${tx.accountId} pays ${tx.paidExpenseId ?? "-"}` : `${tx.id} ${tx.amount} ${tx.date.toDateString()} ${tx.accountId} goal ${tx.fromGoalId} ${tx.fromGoalAmount}`;
const saysC = (c: InvestmentContribution) => `${c.contributionType} ${c.amount} ${c.date.toDateString()} ${c.heldBy ?? "-"} ${c.accountId} pays ${c.paidExpenseId ?? "-"}`;
const saying = ({ transactions, contributions }: Lists) => ({ transactions: transactions.map(says).sort(), contributions: contributions.map(saysC).sort() });

function expectLife(lists: Lists, life: Life) {
  // Every record, one by one.
  expect(saying(lists)).toEqual(saying(stored(life)));
  // (a) The goal: put in, paid out, left; and as Transactions have it.
  const put = sum(life.deposits.map((d) => d.amount));
  const out = sum(life.pays.map(ofGoal));
  const goal = goalOf(lists.contributions);
  expect([goal.totalDeposited, goal.spentSoFar ?? 0, goal.totalSaved]).toEqual([euros(put), euros(out), euros(put - out)]);
  const kept = sum(life.deposits.filter((d) => !d.holder).map((d) => d.amount)) - sum(life.pays.flatMap((p) => p.pieces.filter((x) => !x.held).map((x) => x.amount)));
  expect(goalHeldTotal(lists.transactions)).toBe(euros(kept));
  // (c) Each month: spent, and what of it the goal paid. Nothing of it is income.
  const months = [10, 11, 12].map((m) => life.pays.filter((p) => p.date.getMonth() + 1 === m));
  expect(monthlyFlows(lists.transactions, day(10, 1), NOW).map((f) => [f.income, f.expenses, f.fromGoals])).toEqual(months.map((ps) => [0, euros(sum(ps.map((p) => p.amount))), euros(sum(ps.map(ofGoal)))]));
}

/**
 * (b) The cards. A reading that had seen the expense gets it back and loses it as it is now, if it still saw it; one it was moved
 * past loses it again when it comes back; one it came before only later stands as read, and does again when it leaves. Then what each card shows today, and what every reading finds missing.
 */
function expectCards(lists: Lists, checkIns: BalanceCheckIn[], before: { life: Life; checkIns: BalanceCheckIn[] }, life: Life, id: string) {
  const [was, is] = [before.life, life].map((l) => l.pays.find((p) => p.id === id)!);
  const cents = (c: BalanceCheckIn, card: string) => Math.round(c.amounts[card] * 100);
  const should = before.checkIns.map((c) => {
    const at = new Date(c.at);
    if (!saw(at, was) && !c.letGo?.includes(id)) return c.amounts;
    // The expense's own, and what someone else handed over for it.
    const had = saw(at, is) ? [] : Object.entries(c.tookIn ?? {}).filter(([of]) => of === id || of.startsWith(`out-${id}-`)).map(([, piece]) => piece);
    return Object.fromEntries(CARDS.map((card) => [card, euros(cents(c, card) + sum(had.filter((piece) => piece.accountId === card).map((piece) => Math.round(piece.delta * 100))) + (was.card === card && saw(at, was) ? offCard(was) : 0) - (is.card === card && saw(at, is) ? offCard(is) : 0))]));
  });
  expect(checkIns.map((c) => c.amounts)).toEqual(should);

  const readings = readCheckIns(checkIns, ACCOUNTS, lists.transactions);
  const last = checkIns.at(-1)!;
  const since = life.pays.filter((p) => !saw(new Date(last.at), p));
  expect(expectedByAccount(ACCOUNTS, readings.at(-1), lists.transactions)).toEqual(Object.fromEntries(CARDS.map((card) => [card, euros(cents(last, card) - sum(since.filter((p) => p.card === card).map(offCard)))])));
  const total = (c: BalanceCheckIn) => sum(CARDS.map((card) => cents(c, card)));
  expect(readings.slice(1).map((r) => r.unlogged)).toEqual(
    checkIns.slice(1).map((c, i) => euros(total(c) - total(checkIns[i]) + sum(life.pays.filter((p) => saw(new Date(c.at), p) && !saw(new Date(checkIns[i].at), p)).map(offCard)))),
  );
}

/** The figures of two ways to the same money: per card, per month, the goal's, and what each expense says. */
const figures = ({ transactions, contributions }: Lists) => {
  const { totalSaved, spentSoFar, totalWithdrawn } = goalOf(contributions);
  return {
    goal: { totalSaved, spentSoFar: spentSoFar ?? 0, totalWithdrawn, aside: goalHeldTotal(transactions) },
    cards: CARDS.map((card) => Math.round(sum(transactions.filter((tx) => tx.accountId === card).map(realDelta)) * 100) + 0),
    months: monthlyFlows(transactions, day(10, 1), NOW),
    expenses: transactions.filter((tx) => tx.type === "expense").map((tx) => `${tx.description} ${tx.amount} ${goalPaid(tx)} ${tx.date.getTime()} ${tx.accountId}`).sort(),
  };
};

/** The expense deleted, its money back in the goal, and written afresh as corrected. */
function afresh(lists: Lists, id: string, change: Change): Lists {
  const was = lists.transactions.find((tx) => tx.id === id)!;
  const byHolder = paidByHolder(was, lists.transactions);
  const paid = lists.transactions.filter((tx) => tx.paidExpenseId === id);
  const without: Lists = {
    transactions: lists.transactions.filter((tx) => tx.id !== id && !paid.includes(tx)),
    contributions: lists.contributions.filter((c) => c.paidExpenseId !== id && !paid.some((tx) => c.id === `c-${tx.id}` && !c.paidExpenseId)),
  };
  const { amount, date, accountId } = { amount: change.amount === undefined ? was.amount : change.amount / 100, date: change.date ?? was.date, accountId: change.card ?? was.accountId };
  const goal = goalOf(without.contributions);
  const plain = { id: "again", amount, date, accountId, type: "expense", categoryId: was.categoryId, description: was.description, ...stamps(was.createdAt) } as Transaction;
  const spent = byHolder
    ? goalSpendRecords(goal, [...without.transactions, plain], { how: "written", date: day(12, 26), expenses: [plain], byCard: [] }, WORDS, newId)
    : goalSpendRecords(goal, without.transactions, { how: "spent", date, amount, accountId, categoryId: was.categoryId, description: was.description }, WORDS, newId);
  const rows = byHolder ? [...without.transactions, { ...plain, ...spent.ties[0], id: "again" }] : without.transactions;
  return {
    transactions: [...rows, ...spent.transactions.map(({ id: key, data }) => ({ ...data, id: key, ...stamps(NOW) }) as unknown as Transaction)],
    contributions: [...without.contributions, ...spent.contributions.map(({ id: key, data }) => ({ ...data, id: key, ...stamps(NOW) }) as InvestmentContribution)],
  };
}

/** One correction, every way round. */
function check(life: Life, lists: Lists, checkIns: BalanceCheckIn[], id: string, change: Change) {
  const next = corrected(life, id, change);
  const done = correct(lists, checkIns, id, change);
  expectLife(done.lists, next);
  expectCards(done.lists, done.checkIns, { life, checkIns }, next, id);
  expect(figures(done.lists)).toEqual(figures(afresh(lists, id, change)));
  const [was, is] = [life, next].map((l) => l.pays.find((p) => p.id === id)!);
  expect([done.edit.before, done.edit.pays, done.edit.left]).toEqual([euros(ofGoal(was)), euros(ofGoal(is)), euros(sum(next.deposits.map((d) => d.amount)) - sum(next.pays.map(ofGoal)))]);
  return { life: next, lists: done.lists, checkIns: done.checkIns, edit: done.edit };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  made = 0;
});
afterEach(() => vi.useRealTimers());

const READINGS = [day(10, 5, 20), day(11, 5, 20), day(11, 12, 20), day(11, 25, 20), day(12, 10, 20)];
/** 500 € kept on Alpha; 180 of it paid the hotel on 10/11. */
const hotel = (over: Partial<Pay> = {}) => ({ id: "hotel", amount: 18000, card: "A", date: day(11, 10), byHolder: false, ...over });
const KEPT: Deposit[] = [{ amount: 50000, card: "A" }];
const HELD: Deposit[] = [{ amount: 50000, card: "A", holder: "Nikos" }];

describe("what is written", () => {
  it("180 made 150: the goal has 30 more, the card and November 30 less gone", () => {
    const life = lifeOf(KEPT, [hotel()]);
    const { lists, checkIns, edit } = check(life, stored(life), read(life, READINGS), "hotel", { amount: 15000 });
    // By hand: 500 − 150 = 350. The card 2.000 − 150 = 1.850 in every reading since; 2.000 before.
    expect([edit.before, edit.pays, edit.left]).toEqual([180, 150, 350]);
    expect(checkIns.map((c) => c.amounts.A)).toEqual([2000, 2000, 1850, 1850, 1850]);
    expect(monthlyFlows(lists.transactions, day(11, 1), NOW)[0]).toMatchObject({ income: 0, expenses: 150, fromGoals: 150 });
    // The very same records, changed in place.
    expect(edit.records).toMatchObject({ contributions: [], transactions: [], gone: { contributionIds: [], transactionIds: [] } });
    expect(edit.records.refund.changes.map((c) => c.id)).toEqual(["hotel", "out-hotel-0"]);
    expect(edit.records.refund.contributionChanges.map((c) => c.id)).toEqual(["c-out-hotel-0"]);
  });

  it("above what the goal has, it is emptied and the card pays the rest", () => {
    const life = lifeOf(KEPT, [hotel(), { id: "ferry", amount: 12000, card: "A", date: day(11, 15), byHolder: false }]);
    const { edit, lists } = check(life, stored(life), read(life, READINGS), "hotel", { amount: 60000 });
    // 500 − 120 of the ferry = 380 for the hotel; 600 − 380 = 220 the card's own.
    expect([edit.pays, edit.left]).toEqual([380, 0]);
    expect(lists.transactions.find((tx) => tx.id === "hotel")).toMatchObject({ amount: 600, fromGoalAmount: 380 });
  });

  it("only partly the goal's: less than the goal paid is all its own again, and the other way", () => {
    const life = lifeOf([{ amount: 10000, card: "A" }], [hotel()]);
    // 100 of 180. At 60 the goal pays 60 and keeps 40; at 100,01 it is out of money by a cent.
    const less = check(life, stored(life), read(life, READINGS), "hotel", { amount: 6000 });
    expect([less.edit.before, less.edit.pays, less.edit.left]).toEqual([100, 60, 40]);
    const more = check(less.life, less.lists, less.checkIns, "hotel", { amount: 10001 });
    expect([more.edit.before, more.edit.pays, more.edit.left]).toEqual([60, 100, 0]);
  });

  it("moved to another card, that one pays and the first has it back", () => {
    const life = lifeOf(KEPT, [hotel()]);
    const { checkIns } = check(life, stored(life), read(life, READINGS), "hotel", { card: "B" });
    expect(checkIns.at(-1)!.amounts).toEqual({ A: 2000, B: 1320, C: 900 });
  });

  it("money on two cards: a second withdrawal is added when one is not enough, and goes when it is not needed", () => {
    const life = lifeOf([{ amount: 20000, card: "A" }, { amount: 30000, card: "B" }], [hotel()]);
    const more = check(life, stored(life), read(life, READINGS), "hotel", { amount: 25000 });
    // 200 off Alpha's part, 50 off Beta's.
    expect(more.edit.records.contributions.map(({ data }) => [data.accountId, data.amount])).toEqual([["B", 50]]);
    expect(more.edit.records.transactions.map(({ data }) => [data.accountId, data.amount])).toEqual([["B", 50]]);
    const less = check(more.life, more.lists, more.checkIns, "hotel", { amount: 20000 });
    expect(less.edit.records.gone).toEqual({ contributionIds: [more.edit.records.contributions[0].id], transactionIds: [more.edit.records.transactions[0].id] });
    // From Beta now: its own part first, one withdrawal, on Beta.
    const moved = check(less.life, less.lists, less.checkIns, "hotel", { card: "B" });
    expect(moved.edit.records.refund.contributionChanges.map(({ data }) => [data.accountId, data.amount])).toEqual([["B", 200]]);
  });

  it("two expenses of the same amount and day: only the one corrected changes", () => {
    const life = lifeOf(KEPT, [hotel(), hotel({ id: "ferry" })]);
    const { lists, edit } = check(life, stored(life), read(life, READINGS), "ferry", { amount: 5000 });
    expect(edit.records.refund.contributionChanges.map((c) => c.id)).toEqual(["c-out-ferry-0"]);
    expect(lists.contributions.find((c) => c.id === "c-out-hotel-0")).toMatchObject({ amount: 180, paidExpenseId: "hotel" });
  });

  it("cents: ten corrections of a third of a euro leave not a hair", () => {
    const life = lifeOf([{ amount: 10010, card: "A" }, { amount: 20, card: "B" }], [hotel({ amount: 3333 })]);
    let now: ReturnType<typeof check> | undefined;
    for (let i = 1; i <= 10; i += 1) now = check(now?.life ?? life, now?.lists ?? stored(life), now?.checkIns ?? read(life, READINGS), "hotel", { amount: 3333 + i * 667 });
    // 33,33 + 10 × 6,67 = 100,03 of the 100,30.
    expect([now!.edit.pays, now!.edit.left]).toEqual([100.03, 0.27]);
    expect(now!.lists.contributions.filter((c) => c.contributionType === "withdrawal").map((c) => c.amount)).toEqual([100.03]);
  });
});

describe("the day moved", () => {
  const DAYS = [day(10, 20), day(11, 5), day(11, 10), day(11, 12), day(11, 20), day(12, 1), day(12, 20)];

  it.each([["kept on a card", KEPT, false], ["held by a friend", HELD, true]])("across every reading, both ways: money %s", (_name, deposits, byHolder) => {
    for (const from of DAYS)
      for (const to of DAYS)
        for (const amount of [18000, 70000]) {
          if (from === to && amount === 18000) continue;
          const life = lifeOf(deposits, [hotel({ date: from, byHolder })]);
          check(life, stored(life), read(life, READINGS), "hotel", { date: from === to ? undefined : to, amount });
        }
  });

  it("by hand: from 20/11 to 1/12, over the reading of the 25th", () => {
    const life = lifeOf(KEPT, [hotel({ date: day(11, 20) })]);
    const { checkIns, lists } = check(life, stored(life), read(life, READINGS), "hotel", { date: day(12, 1) });
    // The 25th had seen the 180 gone: now it had not. 10/12 still had.
    expect(checkIns.map((c) => c.amounts.A)).toEqual([2000, 2000, 2000, 2000, 1820]);
    expect(monthlyFlows(lists.transactions, day(11, 1), NOW).map((f) => [f.expenses, f.fromGoals])).toEqual([[0, 0], [180, 180]]);
    // The withdrawal goes with it.
    expect(lists.transactions.find((tx) => tx.paidExpenseId === "hotel")!.date).toEqual(day(12, 1));
  });

  it("before the goal had the money, the withdrawal is of the day it did", () => {
    const life = lifeOf(KEPT, [hotel()]);
    const { edit } = correct(stored(life), [], "hotel", { date: day(9, 20) });
    expect(edit.records.refund.changes.map((c) => c.data.date)).toEqual([day(9, 20), day(10, 1)]);
    expect(edit.records.refund.contributionChanges.map((c) => c.data.date)).toEqual([day(10, 1)]);
  });

  it("raised past what the goal had that day, with a deposit since: as if written afresh now", () => {
    const life = lifeOf([{ amount: 20000, card: "A" }], [hotel()]);
    const late = mirrorRow("late", { amount: 30000, held: false, at: "A", card: "A", type: "deposit", date: day(12, 1), written: day(12, 1, 9) });
    const { transactions, contributions } = stored(life);
    const lists = { transactions: [late, ...transactions], contributions: [contributionRow(late), ...contributions] };
    const { edit, lists: after } = correct(lists, [], "hotel", { amount: 40000 });
    // 200 + 300 − 400: it held 400 only from 1/12, so the withdrawal is of that day; the expense stays November's.
    expect([edit.pays, edit.left]).toEqual([400, 100]);
    expect(edit.records.refund.contributionChanges.map((c) => c.data.date)).toEqual([day(12, 1)]);
    expect(figures(after)).toEqual(figures(afresh(lists, "hotel", { amount: 40000 })));
    expect(monthlyFlows(after.transactions, day(11, 1), NOW).map((f) => [f.expenses, f.fromGoals])).toEqual([[400, 400], [0, 0]]);
  });

  it("never a day still to come: an expense stored with one is paid today", () => {
    const life = lifeOf(KEPT, [hotel({ date: day(12, 28) })]);
    const { edit } = correct(stored(life), [], "hotel", { amount: 10000 });
    // Its own day is not sent again; the withdrawal's is today, which the writer lets through.
    expect(edit.records.refund.changes.map((c) => c.data.date)).toEqual([undefined, day(12, 26)]);
    expect(edit.records.refund.contributionChanges.map((c) => c.data.date)).toEqual([day(12, 26)]);
  });
});

describe("paid by who held it", () => {
  it("up to what he holds no card moves; past that the card pays", () => {
    const life = lifeOf(HELD, [hotel({ byHolder: true })]);
    // Alpha: 2.000 − 500 given to Nikos.
    const same = check(life, stored(life), read(life, READINGS), "hotel", { amount: 50000 });
    expect(same.checkIns.map((c) => c.amounts.A)).toEqual([1500, 1500, 1500, 1500, 1500]);
    const over = check(same.life, same.lists, same.checkIns, "hotel", { amount: 60000 });
    expect(over.checkIns.map((c) => c.amounts.A)).toEqual([1500, 1500, 1400, 1400, 1400]);
  });

  it("Maria holds some too: the one who paid is the one who pays again", () => {
    // Maria was given 300 first, then Nikos 200; the hotel was paid by Nikos.
    const deposits = [{ amount: 30000, card: "A", holder: "Maria" }, { amount: 20000, card: "B", holder: "Nikos" }];
    const life: Life = { deposits, pays: [{ ...hotel({ amount: 10000, card: "B", byHolder: true }), written: day(11, 10, 12), pieces: [{ at: "Nikos", held: true, amount: 10000 }] }] };
    const { lists } = check(life, stored(life), read(life, READINGS), "hotel", { amount: 12000 });
    const holds = (name: string) => sum(lists.transactions.filter((tx) => tx.heldBy === name).map((tx) => (tx.contributionType === "withdrawal" ? -tx.amount : tx.amount)));
    // 300 as they were, and 200 − 120.
    expect([holds("Maria"), holds("Nikos")]).toEqual([300, 80]);
  });

  it("moved back past a reading while Nikos has to help Maria: the reading stands, no card moves", () => {
    const deposits = [{ amount: 10000, card: "A", holder: "Maria" }, { amount: 20000, card: "A", holder: "Nikos" }];
    const life = lifeOf(deposits, [hotel({ amount: 8000, date: day(11, 20), byHolder: true })]);
    const { edit, checkIns } = check(life, stored(life), read(life, [day(10, 5, 20), day(11, 15, 20)]), "hotel", { amount: 15000, date: day(11, 10) });
    // 100 from Maria and 50 from Nikos; Alpha 2.000 − 300 given to them, before and after.
    expect(edit.records.transactions.map(({ data }) => [data.heldBy, data.amount])).toEqual([["Nikos", 50]]);
    expect(checkIns.map((c) => c.amounts.A)).toEqual([1700, 1700]);
  });

  it("a reading that held it, the same day, still does once a newer one is there", () => {
    // Written at 12:00, the banks read at 20:00, then said to be paid by Nikos at 21:00; read again on the 25th.
    const life = lifeOf(HELD, [hotel({ byHolder: true })]);
    const lists = stored(life);
    lists.transactions = lists.transactions.map((tx) => (tx.paidExpenseId ? { ...tx, createdAt: day(11, 10, 21), inReading: true } : tx));
    const days = [day(10, 5, 20), day(11, 10, 20), day(11, 25, 20)];
    const { checkIns, lists: after } = check(life, lists, read(life, days), "hotel", { amount: 15000 });
    // Nikos paid 180, and now 150: no card ever moved.
    expect(checkIns.map((c) => c.amounts.A)).toEqual([1500, 1500, 1500]);
    // Nor is money missing with the readings left as they were.
    expect(readCheckIns(read(life, days), ACCOUNTS, after.transactions).slice(1).map((r) => r.unlogged)).toEqual([0, 0]);
  });

  it("a payment said to be his after that day's last reading is held by it, once corrected too", () => {
    const life = lifeOf(HELD, [hotel({ byHolder: true })]);
    const { edit } = check(life, stored(life), read(life, [day(10, 5, 20), day(11, 10, 20)]), "hotel", { amount: 15000 });
    expect(edit.records.refund.changes[1].data.inReading).toBe(true);
    // Moved off that day, no reading of its day holds it.
    const off = correct(stored(life), read(life, [day(10, 5, 20), day(11, 10, 20)]), "hotel", { date: day(11, 11) });
    expect(off.edit.records.refund.changes[1].data.inReading).toBeNull();
  });
});

describe("corrected again", () => {
  it("back to what it was, the records are the ones there were", () => {
    const life = lifeOf([{ amount: 20000, card: "A" }, { amount: 30000, card: "B" }], [hotel(), { id: "ferry", amount: 5000, card: "B", date: day(11, 15), byHolder: false }]);
    const lists = stored(life);
    for (const change of [{ amount: 9000 }, { date: day(12, 20) }, { card: "B" }, { amount: 100, card: "C", date: day(10, 20) }]) {
      const there = check(life, lists, read(life, READINGS), "hotel", change);
      const back = check(there.life, there.lists, there.checkIns, "hotel", { amount: 18000, card: "A", date: day(11, 10) });
      expect(back.lists).toEqual(lists);
      expect(back.checkIns).toEqual(read(life, READINGS));
    }
  });

  it("three in a row are the last one alone", () => {
    const life = lifeOf([{ amount: 20000, card: "A" }, { amount: 30000, card: "B" }], [hotel()]);
    const start = { life, lists: stored(life), checkIns: read(life, READINGS) };
    const last = { amount: 26050, card: "B", date: day(12, 1) };
    let now = start;
    for (const change of [{ amount: 60000 }, { date: day(10, 20) }, last]) now = check(now.life, now.lists, now.checkIns, "hotel", change);
    const once = check(start.life, start.lists, start.checkIns, "hotel", last);
    expect(saying(now.lists)).toEqual(saying(once.lists));
  });
});

describe("an old pair, tied as it was read", () => {
  /** Neither record names the other: the note does. */
  const old = () => {
    const life = lifeOf(KEPT, [hotel()]);
    const { transactions, contributions } = stored(life);
    const bare = <T extends object>(row: T, ...fields: string[]) => Object.fromEntries(Object.entries(row).filter(([k]) => !fields.includes(k))) as T;
    return {
      life,
      lists: {
        transactions: transactions.map((tx) => (tx.id === "hotel" ? { ...bare(tx, "fromGoalId", "fromGoalName", "fromGoalAmount"), notes: "Από τον στόχο «Trip»" } : bare(tx, "paidExpenseId"))),
        contributions: contributions.map((c) => bare(c, "paidExpenseId")),
      },
    };
  };

  it("is corrected and names each other from now on", () => {
    const { life, lists } = old();
    check(life, { ...lists, transactions: pairOldGoalSpends(lists.transactions) }, read(life, READINGS), "hotel", { amount: 15000 });
  });

  it("tied already by a change of its words, the goal still pays once", () => {
    const { lists } = old();
    // `updateTransaction` wrote the tie on the two records in Transactions; the contribution still names nothing.
    const tied = lists.transactions.map((tx) => (tx.id === "hotel" ? { ...tx, notes: "Room 12", fromGoalId: "g", fromGoalName: "Trip", fromGoalAmount: 180 } : tx.id === "out-hotel-0" ? { ...tx, paidExpenseId: "hotel" } : tx));
    const { edit } = correct({ ...lists, transactions: tied }, [], "hotel", { amount: 15000 });
    // 500 − 150, not 500 − 180 − 150.
    expect([edit.before, edit.pays, edit.left]).toEqual([180, 150, 350]);
  });
});

describe("which can be corrected", () => {
  const paid = stored(lifeOf(KEPT, [hotel()])).transactions.find((tx) => tx.id === "hotel")!;
  it("one a goal paid that nothing else holds", () => {
    expect(goalExpenseEditable(paid)).toBe(true);
    for (const held of [{ billId: "b" }, { debtId: "d", debtPart: "interest" as const }, { debtPaymentId: "p" }, { businessEntryId: "e" }, { refundId: "r" }, { fromGoalAmount: 0 }]) expect(goalExpenseEditable({ ...paid, ...held })).toBe(false);
  });

  it("said to be another part's, no money moves", () => {
    const lists = stored(lifeOf(KEPT, [hotel()]));
    const after = written(lists, { records: movedToPart("hotel", "beds") });
    expect(after.transactions.find((tx) => tx.id === "hotel")!.goalPartId).toBe("beds");
    expect(figures(after)).toEqual(figures(lists));
    expect(written(after, { records: movedToPart("hotel", null) })).toEqual(lists);
  });
});

describe("a sweep", () => {
  it("any life, corrected three times over: every figure by hand and afresh", () => {
    let seed = 20261226;
    const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T,>(from: readonly T[]) => from[roll(from.length)];
    const DAYS = [day(10, 20), day(10, 31), day(11, 1), day(11, 10), day(11, 30), day(12, 1), day(12, 20)];
    const TIMES = [day(10, 25, 20), day(10, 31, 8), day(10, 31, 20), day(11, 10, 20), day(11, 15, 9), day(12, 1, 8), day(12, 5, 20), day(12, 22, 20)];
    let checked = 0;
    for (let run = 0; run < 90; run += 1) {
      const someone = run % 2 === 1;
      const deposits: Deposit[] = Array.from({ length: 1 + roll(3) }, (_, i) => ({ amount: 1 + roll(40000), card: pick(CARDS), ...(someone && (i === 0 || roll(4)) ? { holder: ["Nikos", "Maria", "Eleni"][i] } : {}) }));
      const pays = Array.from({ length: 1 + roll(3) }, (_, i) => ({ id: `e${i}`, amount: 1 + roll(30000), card: pick(CARDS), date: pick(DAYS), byHolder: someone && roll(3) > 0 }));
      let life = lifeOf(deposits, pays);
      let lists = stored(life);
      // A record added later is written later than a reading of its own day: with someone else's money, only days with none.
      let checkIns = read(life, [day(10, 5, 20), ...TIMES.filter((at) => roll(2) && !(someone && DAYS.some((d) => d.toDateString() === at.toDateString())))]);
      for (let turn = 0; turn < 3; turn += 1) {
        const p = pick(life.pays);
        if (ofGoal(p) === 0) continue;
        const change = { amount: roll(3) ? 1 + roll(50000) : p.amount, ...(roll(2) ? { date: pick(DAYS) } : {}), ...(roll(2) && !p.pieces.some((x) => x.held) ? { card: pick(CARDS) } : {}) };
        ({ life, lists, checkIns } = check(life, lists, checkIns, p.id, change));
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(180);
  });
});
