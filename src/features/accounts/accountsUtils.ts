import type { TFunction } from "i18next";
import type { Transaction } from "../../shared/types/IndexTypes";
import { MONEY_MARKS } from "../../shared/utils/currency";
import { balanceDelta, goalInBank, isAfterReading, ofDeletedCard, readingTimeKey, recordReadingKey, type OpeningBalance } from "../../shared/utils/balance";
import { firestoreToDate } from "../../shared/utils/dates";
import { round2 } from "../../shared/utils/rounding";

// Banks and cash: the money really there, read off the banks now and then, against what the records add up to. A record nobody
// wrote shows as the difference («not written down»); from each reading on, the balance starts again from the truth. A savings
// goal's money stays in these banks (set aside, not gone); an investment's has left for a broker.

export type MoneyAccountKind = "bank" | "cash";

export interface MoneyAccount {
  id: string;
  name: string;
  kind: MoneyAccountKind;
  /** Where records with no card are counted. Every form asks for a card now; still READ, so old records do not move. */
  main?: boolean;
  /** A card that can go below zero: a credit card or an overdraft. Banks only; unanswered counts as «Όχι», held at zero. */
  belowZero?: boolean;
  /** How far below zero it may go, as a positive figure («1.500» = down to −1.500). None: no limit known. */
  belowZeroLimit?: number;
  /** The card's finish, for a bank — see `accountTones`. Cash is always a banknote. */
  color?: "blue" | "purple" | "black" | "teal" | "red" | "gold";
}

const isAccount = (a: unknown): a is MoneyAccount =>
  !!a && typeof (a as MoneyAccount).id === "string" && typeof (a as MoneyAccount).name === "string" && ((a as MoneyAccount).kind === "bank" || (a as MoneyAccount).kind === "cash");
/** The stored list, without anything in it that is no account. */
export const cleanAccounts = (stored: unknown): MoneyAccount[] => (Array.isArray(stored) ? stored.filter(isAccount) : []);

/** One reading of every account's real balance, at one moment. */
export interface BalanceCheckIn {
  id: string;
  /** ISO timestamp. */
  at: string;
  /** Account id → balance read off the bank. */
  amounts: Record<string, number>;
  /**
   * The difference this reading found when the user said "Είναι σωστό". The finding stays quiet while the difference is
   * exactly this; a record that changes it brings the finding back.
   */
  acceptedGap?: number;
  /** Cards nobody read in it: they stand at what was expected of them, and are worked out again beside a reading that comes late. */
  filled?: string[];
  /** Records it had counted whose day was since moved past it, by id: one moved back is taken out of it again. */
  letGo?: string[];
  /** Records whose day was moved before it only later, by id: what the figure read had of each, given back if it moves past again. */
  tookIn?: Record<string, { accountId: string; delta: number }>;
}

/** Whether a correction of a record is a correction of the reading too: it counts it, or did before its day was moved past it. */
export const readingFollows = (checkIn: BalanceCheckIn, tx: Transaction): boolean => !isAfterReading(tx, checkInDate(checkIn)) || !!checkIn.letGo?.includes(tx.id);

/** Whether a reading's difference is the one already accepted. */
export const gapAccepted = (reading: { checkIn: BalanceCheckIn; unlogged?: number }) =>
  reading.unlogged !== undefined && typeof reading.checkIn.acceptedGap === "number" && Math.abs(reading.checkIn.acceptedGap - reading.unlogged) < 0.005;

/** Kept on the user document with the rest of the workspace — see `useWorkspaceSetting`. */
export const ACCOUNTS_KEY = "money-accounts";
export const CHECK_INS_KEY = "balance-check-ins";

/** After this long without a reading, the screens suggest taking one. */
export const STALE_AFTER_DAYS = 7;

const DAY = 24 * 60 * 60 * 1000;

/** Money into a savings goal, still in your banks: +in, −out. Money handed to someone to keep (`heldBy`) has left them. */
export function goalHeldDelta(tx: Transaction): number {
  if (!goalInBank(tx)) return 0;
  return tx.contributionType === "withdrawal" ? -tx.amount : tx.amount;
}

/**
 * What a record does to the money actually in your banks and wallet. `balanceDelta` treats a goal deposit as leaving,
 * since it answers "what can I spend"; the banks do not see it leave, so it is added back.
 */
export function realDelta(tx: Transaction): number {
  return balanceDelta(tx) + goalHeldDelta(tx);
}

/** Only accounts that still exist are counted — a deleted one leaves no trace. */
export function checkInTotal(checkIn: BalanceCheckIn, accountIds?: ReadonlySet<string>): number {
  let total = 0;
  for (const [id, amount] of Object.entries(checkIn.amounts)) {
    if (accountIds && !accountIds.has(id)) continue;
    if (Number.isFinite(amount)) total += amount;
  }
  return round2(total);
}

export const checkInDate = (checkIn: BalanceCheckIn): Date => new Date(checkIn.at);

/** Oldest first; readings with an unreadable date are dropped rather than guessed at. */
export function sortedCheckIns(checkIns: BalanceCheckIn[]): BalanceCheckIn[] {
  return checkIns.filter((c) => !Number.isNaN(checkInDate(c).getTime())).sort((a, b) => checkInDate(a).getTime() - checkInDate(b).getTime());
}

/** Everything in savings goals now, future-dated records included — as the balance card counts them. */
export function goalHeldTotal(transactions: Transaction[]): number {
  return round2(transactions.reduce((sum, tx) => sum + goalHeldDelta(tx), 0));
}

/** What is free to spend out of what the accounts hold (`expectedByAccount`): all of it but the goals' money. */
export const freeToSpend = (held: Record<string, number>, transactions: Transaction[]): number => round2(Object.values(held).reduce((sum, n) => sum + n, 0) - goalHeldTotal(transactions));

// The records once in `isAfterReading`'s own order, with running totals beside them: each reading is then a search and a
// subtraction, not a walk over every record. Kept per list of records, so the screens that share the query cache's list
// share one timeline.

interface Timeline {
  day: number[];
  time: number[];
  /** Running totals, one longer than the records: `real[i]` sums the first i. */
  real: number[];
  goal: number[];
}

const timelines = new WeakMap<Transaction[], Timeline>();

const compareKeys = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);

function timelineOf(transactions: Transaction[]): Timeline {
  const known = timelines.get(transactions);
  if (known) return known;

  const rows = transactions.map((tx) => {
    const [day, time] = recordReadingKey(tx);
    return { day, time, real: realDelta(tx), goal: goalHeldDelta(tx) };
  });
  rows.sort((a, b) => compareKeys(a.day, b.day) || compareKeys(a.time, b.time));

  const timeline: Timeline = { day: [], time: [], real: [0], goal: [0] };
  for (const row of rows) {
    timeline.day.push(row.day);
    timeline.time.push(row.time);
    timeline.real.push(timeline.real[timeline.real.length - 1] + row.real);
    timeline.goal.push(timeline.goal[timeline.goal.length - 1] + row.goal);
  }
  timelines.set(transactions, timeline);
  return timeline;
}

/** How many records a reading taken at `at` already includes: they come first in the timeline. */
function includedBy(timeline: Timeline, at: Date): number {
  const [day, time] = readingTimeKey(at);
  let low = 0;
  let high = timeline.day.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const after = timeline.day[mid] > day || (timeline.day[mid] === day && timeline.time[mid] > time);
    if (after) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** Money in savings goals as of a reading: what the reading's total holds that is not yours to spend. */
export function goalHeldAt(transactions: Transaction[], at: Date): number {
  const timeline = timelineOf(transactions);
  return round2(timeline.goal[includedBy(timeline, at)]);
}

/** What the records written between two readings did to the banks: after the first, not after the second. */
function movedBetween(transactions: Transaction[], from: Date, to: Date): number {
  const timeline = timelineOf(transactions);
  return timeline.real[includedBy(timeline, to)] - timeline.real[includedBy(timeline, from)];
}

export interface CheckInReading {
  checkIn: BalanceCheckIn;
  at: Date;
  /** Real total across the accounts at that moment. */
  total: number;
  /** The accounts there are now: a record of any other moves nothing (`ofDeletedCard`). */
  cards: ReadonlySet<string>;
  /** Accounts that first appear in this reading. */
  added: string[];
  /** What the banks should have shown: the reading before plus the records in between. Absent on the first reading. */
  expected?: number;
  /**
   * `total − expected`: negative is money that went without a record, positive money that came in without one. Worked out
   * from the records as they are now, so writing down a forgotten coffee shrinks it.
   */
  unlogged?: number;
  /** On the first reading only: the balance the app showed before it, for comparison. */
  appSaid?: number;
}

/**
 * Every reading, with what it found. An account seen for the first time joins without a difference: its money was already
 * yours, only not listed. A deleted account is out on both sides, balances (`checkInTotal`) and records.
 */
export function readCheckIns(checkIns: BalanceCheckIn[], accounts: MoneyAccount[], transactions: Transaction[]): CheckInReading[] {
  const ids = new Set(accounts.map((a) => a.id));
  const sorted = sortedCheckIns(checkIns);
  const moving = transactions.some((tx) => ofDeletedCard(tx, ids)) ? transactions.filter((tx) => !ofDeletedCard(tx, ids)) : transactions;

  return sorted.map((checkIn, index) => {
    const at = checkInDate(checkIn);
    const total = checkInTotal(checkIn, ids);
    const present = Object.keys(checkIn.amounts).filter((id) => ids.has(id));

    if (index === 0) {
      // The balance before any reading, in the reading's own terms: spendable money plus what sat in goals. Every record
      // before it, from nothing: there is no other starting figure.
      const appSaid = round2(moving.filter((tx) => !isAfterReading(tx, at)).reduce((sum, tx) => sum + realDelta(tx), 0));
      return { checkIn, at, total, cards: ids, added: present, appSaid };
    }

    const previous = sorted[index - 1];
    const previousAt = checkInDate(previous);
    const added = present.filter((id) => !(id in previous.amounts));
    // Only accounts in both readings carry an expectation from the earlier one.
    const carried = present.filter((id) => id in previous.amounts).reduce((sum, id) => sum + (previous.amounts[id] ?? 0), 0);
    const joined = added.reduce((sum, id) => sum + (checkIn.amounts[id] ?? 0), 0);
    const moved = movedBetween(moving, previousAt, at);
    const expected = round2(carried + joined + moved);

    return { checkIn, at, total, cards: ids, added, expected, unlogged: round2(total - expected) };
  });
}

/**
 * The points the balance is counted from, oldest first: each reading's real total less what sat in goals, at its exact
 * time, so only records written after it are added. Before the first there is none: earlier months are not invented.
 */
export function balanceAnchors(readings: CheckInReading[], transactions: Transaction[]): OpeningBalance[] {
  return readings.map((r) => ({ amount: round2(r.total - goalHeldAt(transactions, r.at)), date: r.at, at: r.at, cards: r.cards }));
}

/** The real total now: the last reading plus every record since — Σ `expectedByAccount`. */
export function projectedTotal(latest: CheckInReading, transactions: Transaction[]): number {
  return round2(latest.total + transactions.filter((tx) => isAfterReading(tx, latest.at) && !ofDeletedCard(tx, latest.cards)).reduce((sum, tx) => sum + realDelta(tx), 0));
}

/** The account records are assumed to land in: the one marked, else the first bank, else the first. */
export function mainAccount(accounts: MoneyAccount[]): MoneyAccount | undefined {
  return accounts.find((a) => a.main) ?? accounts.find((a) => a.kind === "bank") ?? accounts[0];
}

/**
 * The card a FORM names: the one chosen if it exists, the only one there is, else "" and the form asks. `stored`: the
 * card a corrected record names; deleted since, it stays, as another would change a living card's balance. Only for what
 * is being written: a stored record that names none counts on the main account (`accountOf`).
 */
export function chosenAccount(accounts: readonly MoneyAccount[], value: string | undefined, stored?: string): string {
  if (value && (value === stored || accounts.some((a) => a.id === value))) return value;
  return accounts.length === 1 ? accounts[0].id : "";
}

/** A form must still ask where the money went: there are places to choose from and none is chosen. */
export const accountMissing = (accounts: readonly MoneyAccount[], value: string | undefined, stored?: string): boolean => accounts.length > 0 && !chosenAccount(accounts, value, stored);

/** The account a record moves: the one it names, or the main one when it names none. A deleted one's moves none. */
export function accountOf(tx: Pick<Transaction, "accountId">, accounts: MoneyAccount[], main: MoneyAccount | undefined): string | undefined {
  if (!tx.accountId) return main?.id;
  return accounts.some((a) => a.id === tx.accountId) ? tx.accountId : undefined;
}

/** What to call the card a stored record names: its name, or that it was deleted. Undefined when it names none (or there are no cards). */
export function storedCardName(accountId: string | undefined, accounts: readonly MoneyAccount[], t: TFunction): string | undefined {
  if (!accountId || accounts.length === 0) return undefined;
  return accounts.find((a) => a.id === accountId)?.name ?? t("accounts.deletedCard");
}

/**
 * What each account should show now: the last reading plus each record since, against the account it names (none named:
 * the main one; a deleted one: none). Their sum is the projected total, so saving a reading unchanged finds nothing missing.
 */
export function expectedByAccount(accounts: MoneyAccount[], latest: CheckInReading | undefined, transactions: Transaction[]): Record<string, number> {
  const result: Record<string, number> = {};
  if (!latest) return result;
  for (const account of accounts) result[account.id] = latest.checkIn.amounts[account.id] ?? 0;
  for (const [id, records] of Object.entries(pendingByAccount(accounts, latest, transactions))) {
    result[id] = (result[id] ?? 0) + records.reduce((sum, record) => sum + record.delta, 0);
  }
  for (const id of Object.keys(result)) result[id] = round2(result[id]);
  return result;
}

/**
 * The account a goal's record keeps its money in: the one it names, else the main one. A deleted account's too: the goal
 * still has that money, and `freeByAccount` must set it aside somewhere.
 */
export const goalCardOf = (record: Pick<Transaction, "accountId">, accounts: MoneyAccount[], main: MoneyAccount | undefined): string | undefined => accountOf(record, accounts, main) ?? main?.id;

/** Goal money set aside in each account now — the per-account form of `goalHeldTotal`. */
export function goalHeldByAccount(accounts: MoneyAccount[], transactions: Transaction[]): Record<string, number> {
  const main = mainAccount(accounts);
  const result: Record<string, number> = {};
  for (const tx of transactions) {
    const delta = goalHeldDelta(tx);
    if (delta === 0) continue;
    const id = goalCardOf(tx, accounts, main);
    if (id) result[id] = (result[id] ?? 0) + delta;
  }
  for (const id of Object.keys(result)) result[id] = round2(result[id]);
  return result;
}

/**
 * Money leaving an account: "ok" (fits, or the balance is unknown: never refused on a guess), "below" (a `belowZero` card within
 * its limit: saved with a note) or "refuse" (`on` says why, `short` by how much). Weighed against what the account should hold
 * (`expectedByAccount`), not its free money. What the last reading already counted takes nothing more.
 */
export type SpendVerdict =
  | { kind: "ok" }
  | { kind: "below"; holds: number; goesTo: number; limit?: number }
  | { kind: "refuse"; on: "cash" | "bank" | "limit"; holds: number; short: number; limit?: number };

export function spendCheck(
  accounts: MoneyAccount[],
  latest: CheckInReading | undefined,
  transactions: Transaction[],
  accountId: string | undefined,
  amount: number,
  /**
   * What the record being edited has ALREADY taken from that account: given back before the new amount is weighed, so
   * 100 € changed to 101 € asks for one euro more. Below zero for an income turned into an expense: its money leaves too.
   */
  already = 0,
  /** The day the money left, and when that was written down (nothing: now). Not given: it moves the balance. */
  when?: Pick<Transaction, "date" | "inReading"> & { createdAt?: Date },
): SpendVerdict {
  const account = accounts.find((a) => a.id === accountId);
  if (!account || !latest || !Number.isFinite(amount) || amount <= 0) return { kind: "ok" };
  if (!Number.isFinite(latest.checkIn.amounts[account.id])) return { kind: "ok" };
  if (when && !isAfterReading(when as Transaction, latest.at)) return { kind: "ok" };
  if (already > 0 && amount <= already + 0.005) return { kind: "ok" };
  const holds = round2((expectedByAccount(accounts, latest, transactions)[account.id] ?? 0) + (Number.isFinite(already) ? already : 0));
  // Half a cent of slack, as everywhere else money is compared.
  if (amount <= holds + 0.005) return { kind: "ok" };
  const below = roomBelowZero(account);
  if (below > 0) {
    const limit = Number.isFinite(below) ? { limit: below } : {};
    if (amount <= holds + below + 0.005) return { kind: "below", holds, goesTo: round2(holds - amount), ...limit };
    return { kind: "refuse", on: "limit", holds, short: round2(amount - holds - below), ...limit };
  }
  return { kind: "refuse", on: account.kind === "cash" ? "cash" : "bank", holds, short: round2(amount - holds) };
}

/** How far below zero an account may go: not at all, down to its limit, or as far as it takes. */
function roomBelowZero(account: MoneyAccount): number {
  if (account.kind !== "bank" || account.belowZero !== true) return 0;
  return Number.isFinite(account.belowZeroLimit) && account.belowZeroLimit! > 0 ? round2(account.belowZeroLimit!) : Infinity;
}

/** Whether the last reading already holds a record of that day written now: then it moves no card. No day yet, or no reading: it does not. */
export const countedByReading = (day: Date | null | undefined, latest: Pick<CheckInReading, "at"> | undefined): boolean => !!day && !!latest && !isAfterReading({ date: day } as Transaction, latest.at);

/** What a card will show once a form is saved, for its check: before → after, or that it stays and why (`CheckLines`). */
export function cardMoveLine(now: number, after: number, format: (n: number) => string, t: TFunction): { value: string; sub?: string } {
  if (Math.abs(after - now) >= 0.005) return { value: `${format(now)} → ${format(round2(after))}` };
  return { value: t("accounts.cardUnchanged"), sub: t("accounts.cardCounted") };
}

/** Whether any money can leave an account that holds this much. One whose balance is not known can. */
export const canPay = (account: MoneyAccount, holds: number | undefined): boolean => holds === undefined || holds + roomBelowZero(account) > 0.005;

/** The way from a refused amount to its account's balance (`SpendRefusal`). */
export interface BalanceWay {
  accountId: string;
  cash: boolean;
  /** What saving the form will take off a balance read NOW — 0 when that reading holds it already, or nothing leaves. */
  leaves: number;
}

export interface FreeMoney {
  /** What the account should hold now (`expectedByAccount`). */
  expected: number;
  /** Of that, set aside in goals. */
  held: number;
  /** The rest: what a new goal deposit or payment can take from it. */
  free: number;
}

/**
 * What each account holds that is not in a goal: its expected balance less the goal money set aside in it. An account
 * the latest reading did not read is absent: its balance is unknown, and nothing is refused on a guess.
 */
export function freeByAccount(accounts: MoneyAccount[], latest: CheckInReading | undefined, transactions: Transaction[]): Record<string, FreeMoney> {
  const result: Record<string, FreeMoney> = {};
  if (!latest) return result;
  const expected = expectedByAccount(accounts, latest, transactions);
  const held = goalHeldByAccount(accounts, transactions);
  for (const account of accounts) {
    if (!Number.isFinite(latest.checkIn.amounts[account.id])) continue;
    const e = expected[account.id] ?? 0;
    const h = Math.max(held[account.id] ?? 0, 0);
    result[account.id] = { expected: e, held: h, free: round2(e - h) };
  }
  return result;
}

/** The order a goal deposit offers the places in: most free money first, unknown balances last in their usual order. */
export function orderByFree(accounts: MoneyAccount[], free: Record<string, FreeMoney>): MoneyAccount[] {
  const known = accounts.filter((a) => free[a.id]);
  const unknown = accounts.filter((a) => !free[a.id]);
  // A stable sort: two with the same free money keep their usual order.
  return [...known.sort((a, b) => free[b.id].free - free[a.id].free), ...unknown];
}

/** One record a new reading's prefilled figure already counts. */
export interface PendingRecord {
  tx: Transaction;
  /** What it does to the account: plus for money in, minus for money out. */
  delta: number;
  /** It names no card, so it was put on the main account. */
  assumed: boolean;
}

/**
 * The records since the last reading, by the account each is counted on, newest first: what `expectedByAccount` adds,
 * item by item. Shown while reading the banks, since a figure that will not match is usually a record on the wrong account.
 */
export function pendingByAccount(accounts: MoneyAccount[], latest: CheckInReading | undefined, transactions: Transaction[]): Record<string, PendingRecord[]> {
  const result: Record<string, PendingRecord[]> = {};
  const main = mainAccount(accounts);
  if (!latest || !main) return result;
  for (const tx of transactions) {
    if (!isAfterReading(tx, latest.at)) continue;
    const delta = realDelta(tx);
    if (delta === 0) continue;
    const id = accountOf(tx, accounts, main);
    if (id) (result[id] ??= []).push({ tx, delta, assumed: !tx.accountId });
  }
  for (const records of Object.values(result)) records.sort((a, b) => firestoreToDate(b.tx.date).getTime() - firestoreToDate(a.tx.date).getTime());
  return result;
}

/**
 * Readings corrected for an edited record: 100 changed to 80 gives the card 20 back, even when a reading was taken after
 * the record. Each reading that counted the record has the old version taken out and the new one put in, if it counts that
 * too. One whose day comes before the reading only now was in the figure read all along. Either is remembered (`letGo`,
 * `tookIn`), so a day moved back leaves the figure as it was read. Accounts a reading never held and deleted cards stay. Same
 * array when nothing changes.
 */
export function adjustCheckInsForEdit(checkIns: BalanceCheckIn[], accounts: MoneyAccount[], original: Transaction, changed: Transaction): BalanceCheckIn[] {
  const main = mainAccount(accounts);
  const from = accountOf(original, accounts, main);
  const to = accountOf(changed, accounts, main);
  const { id } = original;
  let touched = false;
  const next = checkIns.map((checkIn) => {
    const { letGo = [], tookIn = {}, ...rest } = checkIn;
    const at = checkInDate(checkIn);
    const wasIn = !isAfterReading(original, at);
    const isIn = !isAfterReading(changed, at);
    const left = letGo.includes(id);
    if (!wasIn && !isIn) return checkIn;

    const amounts = { ...checkIn.amounts };
    const add = (account: string | undefined, delta: number) => {
      if (account && account in amounts) amounts[account] = round2(amounts[account] + delta);
    };
    let out = letGo;
    let took = tookIn;
    if (wasIn) add(from, -realDelta(original));
    if (isIn && (wasIn || left)) add(to, realDelta(changed));
    if (left && isIn) out = letGo.filter((other) => other !== id);
    if (wasIn && !isIn) {
      const { [id]: had, ...others } = tookIn;
      took = others;
      if (had) add(had.accountId, had.delta);
      else if (from && from in amounts && realDelta(original) !== 0) out = [...letGo, id];
    }
    if (!wasIn && !left && to && to in amounts && realDelta(changed) !== 0) took = { ...tookIn, [id]: { accountId: to, delta: realDelta(changed) } };

    const marks = { ...(out.length ? { letGo: out } : {}), ...(Object.keys(took).length ? { tookIn: took } : {}) };
    if (out === letGo && Object.keys(took).length === Object.keys(tookIn).length && Object.keys(amounts).every((key) => amounts[key] === checkIn.amounts[key])) return checkIn;
    touched = true;
    return { ...rest, amounts, ...marks };
  });
  return touched ? next : checkIns;
}

/** Records being corrected whose bank readings are corrected with them: each as it was and as it becomes. */
export interface CountedChange {
  accounts: MoneyAccount[];
  moves: { was: Transaction; is: Transaction }[];
}

/** The readings with the whole change in them (`adjustCheckInsForEdit`); the same list when none had counted it. */
export const withCounted = ({ accounts, moves }: CountedChange, readings: BalanceCheckIn[]): BalanceCheckIn[] =>
  moves.reduce((all, { was, is }) => adjustCheckInsForEdit(all, accounts, was, is), readings);

/** How many records since the last reading each account carries. */
export function recordsSinceByAccount(accounts: MoneyAccount[], latest: CheckInReading | undefined, transactions: Transaction[]): Record<string, number> {
  const result: Record<string, number> = {};
  if (!latest) return result;
  const main = mainAccount(accounts);
  for (const tx of transactions) {
    if (!isAfterReading(tx, latest.at)) continue;
    const id = accountOf(tx, accounts, main);
    if (id) result[id] = (result[id] ?? 0) + 1;
  }
  return result;
}

/** Money gone without a record, by the readings that found it, inside a stretch of time. */
export function unloggedBetween(readings: CheckInReading[], from: Date, to: Date): number {
  return round2(readings.reduce((sum, r) => (r.unlogged !== undefined && r.at >= from && r.at <= to ? sum + r.unlogged : sum), 0));
}

/** Whole days since the last reading, or undefined when there is none. */
export function daysSince(latest: CheckInReading | undefined, now: Date = new Date()): number | undefined {
  if (!latest) return undefined;
  return Math.max(0, Math.floor((now.getTime() - latest.at.getTime()) / DAY));
}

/** New accounts beside the ones there. The first of all get one marked as where records with no card count (`mainAccount`). */
export function withAccounts(accounts: MoneyAccount[], added: MoneyAccount[]): MoneyAccount[] {
  const main = accounts.length === 0 ? mainAccount(added)?.id : undefined;
  return added.reduce((list, account) => (list.some((a) => a.id === account.id) ? list : [...list, { ...account, main: account.id === main }]), accounts);
}

/**
 * The readings with a new one, on whichever device's copy: each card it does not name joins at what that list expects it to
 * hold, so a card added here is never money found or lost, nor one another device added money gone. `accounts` are the cards
 * this device knows. One naming a card the last reading does not have comes after it, though the clocks of two devices disagree.
 */
export function withReading(checkIns: BalanceCheckIn[], reading: BalanceCheckIn, accounts: MoneyAccount[], transactions: Transaction[]): BalanceCheckIn[] {
  if (checkIns.some((c) => c.id === reading.id)) return checkIns;
  const held = sortedCheckIns(checkIns).at(-1)?.amounts ?? {};
  const unknown = Object.keys(held).filter((id) => !accounts.some((a) => a.id === id));
  const cards = [...accounts, ...unknown.map((id): MoneyAccount => ({ id, name: "", kind: "bank" }))];
  const last = readCheckIns(checkIns, cards, transactions).at(-1);
  const joins = Object.keys(reading.amounts).some((id) => !(id in held));
  const at = last && joins && last.at >= checkInDate(reading) ? new Date(last.at.getTime() + 1).toISOString() : reading.at;
  const amounts = { ...expectedByAccount(cards, last, transactions), ...reading.amounts };
  const filled = Object.keys(amounts).filter((id) => !(id in reading.amounts));
  return [...checkIns, { ...reading, at, amounts, ...(filled.length > 0 && { filled }) }];
}

/**
 * A reading made here with no connection, joining the account's list at its own time. From there on, each card nobody read
 * (`filled`, or one a reading does not name) stands at what the reading before it and the records in between expect.
 */
export function withLateReading(checkIns: BalanceCheckIn[], reading: BalanceCheckIn, accounts: MoneyAccount[], transactions: Transaction[]): BalanceCheckIn[] {
  const all = [...checkIns, reading];
  const again = new Map<string, BalanceCheckIn>();
  let last: BalanceCheckIn | undefined;
  for (const checkIn of sortedCheckIns(all)) {
    const at = checkInDate(checkIn);
    if (at >= checkInDate(reading) && last) again.set(checkIn.id, filledFrom(last, checkIn, accounts, transactions.filter((tx) => !isAfterReading(tx, at))));
    last = again.get(checkIn.id) ?? checkIn;
  }
  return all.map((c) => again.get(c.id) ?? c);
}

/** A reading with the cards nobody read in it at what the one before expects; one deleted since, in neither list, stays out. */
function filledFrom(last: BalanceCheckIn, { filled = [], ...checkIn }: BalanceCheckIn, accounts: MoneyAccount[], transactions: Transaction[]): BalanceCheckIn {
  const unknown = Object.keys({ ...last.amounts, ...checkIn.amounts }).filter((id) => !accounts.some((a) => a.id === id));
  const cards = [...accounts, ...unknown.map((id): MoneyAccount => ({ id, name: "", kind: "bank" }))];
  const expected = expectedByAccount(cards, readCheckIns([last], cards, transactions)[0], transactions);
  const read = Object.fromEntries(Object.entries(checkIn.amounts).filter(([id]) => !filled.includes(id)));
  const stands = Object.keys(last.amounts).filter((id) => !(id in read) && (id in checkIn.amounts || !unknown.includes(id)));
  return { ...checkIn, amounts: { ...Object.fromEntries(stands.map((id) => [id, expected[id] ?? 0])), ...read }, ...(stands.length > 0 && { filled: stands }) };
}

/** The accounts left when one is deleted. The main one deleted, the next in line takes the records that name none. */
export function accountsWithout(accounts: MoneyAccount[], accountId: string): MoneyAccount[] {
  const next = accounts.filter((a) => a.id !== accountId);
  return next.some((a) => a.main) ? next : next.map((a) => (a.id === mainAccount(next)?.id ? { ...a, main: true } : a));
}

/** Removing an account removes it from every reading, and readings left empty go with it. */
export function withoutAccount(checkIns: BalanceCheckIn[], accountId: string): BalanceCheckIn[] {
  return checkIns
    .map((c) => {
      const amounts = { ...c.amounts };
      delete amounts[accountId];
      return { ...c, amounts };
    })
    .filter((c) => Object.keys(c.amounts).length > 0);
}

/**
 * Accepts "1.234,56", "1234.56", "1234,56" and "1.234"; undefined for anything else. A dot before exactly three digits
 * is a thousands mark: no amount of money has three decimals.
 */
export function parseAmount(raw: string): number | undefined {
  const trimmed = raw.trim().replace(MONEY_MARKS, "");
  if (trimmed === "") return undefined;
  let normalised = trimmed;
  if (/^-?\d{1,3}(\.\d{3})+$/.test(trimmed)) {
    normalised = trimmed.replace(/\./g, "");
  } else if (trimmed.includes(",") && trimmed.includes(".")) {
    // Whichever comes last is the decimal mark.
    normalised = trimmed.lastIndexOf(",") > trimmed.lastIndexOf(".") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed.replace(/,/g, "");
  } else if (trimmed.includes(",")) {
    normalised = trimmed.replace(",", ".");
  }
  if (!/^-?\d+(\.\d+)?$/.test(normalised)) return undefined;
  const value = Number(normalised);
  return Number.isFinite(value) ? round2(value) : undefined;
}
