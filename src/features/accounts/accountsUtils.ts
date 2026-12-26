import type { TFunction } from "i18next";
import type { Transaction } from "../../shared/types/IndexTypes";
import { MONEY_MARKS } from "../../shared/utils/currency";
import { balanceDelta, goalInBank, isAfterReading, ofDeletedCard, readingTimeKey, recordReadingKey, type OpeningBalance } from "../../shared/utils/balance";
import { firestoreToDate, startOfDay } from "../../shared/utils/dates";

// Banks and cash: the money that is really there, read off the banks now and
// then, against the money the app has worked out from what was written down.
//
// The app's balance has only ever been a sum — a starting figure plus every
// record since — so it is exactly as right as the records are complete, and a
// coffee not written down is a coffee the app still thinks you have. Nothing
// inside the app can notice that. Reading the real balances can.
//
// The model is deliberately the light one. Records do not say which bank they
// came out of, and moves between your own accounts — a cash machine, a top-up
// to Revolut — are never entered at all. Only the *total* across banks and
// cash is compared, and a move between two of them does not change it. What
// does change it is money that left without a record: the difference is shown
// as "not written down" for the stretch between two readings, and from each
// reading on the balance starts again from the truth.
//
// Money put into a savings goal (from the Goals screen) is taken to stay in one
// of these banks — it is set aside, not gone — so it neither moves the total nor
// counts as missing. Money put into an investment (from the Investments screen)
// is taken to have left for a broker, like any other payment.

export type MoneyAccountKind = "bank" | "cash";

export interface MoneyAccount {
  id: string;
  name: string;
  kind: MoneyAccountKind;
  /**
   * Where records with no card are counted — only OLD ones now: every form asks
   * for a card. No longer asked or shown (R16, owner 2026-12-08); still READ, so
   * nobody's old uncarded records move to another account.
   */
  main?: boolean;
  /**
   * A card that can go below zero — a credit card or an overdraft (R16, owner's
   * «Β», 2026-12-08). Banks only; cash never can. Unanswered (every card before
   * the question) counts as «Όχι»: held at zero, as before.
   */
  belowZero?: boolean;
  /** How far below zero it may go, as a positive figure («1.500» = down to −1.500). None: no limit known. */
  belowZeroLimit?: number;
  /** The card's finish, for a bank — see `accountTones`. Cash is always a banknote. */
  color?: "blue" | "purple" | "black" | "teal" | "red" | "gold";
}

/** One reading of every account's real balance, at one moment. */
export interface BalanceCheckIn {
  id: string;
  /** ISO timestamp. */
  at: string;
  /** Account id → balance read off the bank. */
  amounts: Record<string, number>;
  /**
   * The difference this reading found, as it stood when the owner said it was
   * right ("Είναι σωστό"). The finding stays quiet while the difference is
   * still exactly this; a record written since that changes it brings the
   * finding back with the new figure.
   */
  acceptedGap?: number;
}

/** Whether a reading's difference is the one the owner already accepted. */
export const gapAccepted = (reading: { checkIn: BalanceCheckIn; unlogged?: number }) =>
  reading.unlogged !== undefined && typeof reading.checkIn.acceptedGap === "number" && Math.abs(reading.checkIn.acceptedGap - reading.unlogged) < 0.005;

/** Kept on the user document with the rest of the workspace — see `useWorkspaceSetting`. */
export const ACCOUNTS_KEY = "money-accounts";
export const CHECK_INS_KEY = "balance-check-ins";

/** After this long without a reading, the screens suggest taking one. */
export const STALE_AFTER_DAYS = 7;

const round2 = (n: number) => Math.round(n * 100) / 100;
const DAY = 24 * 60 * 60 * 1000;

/**
 * Money into a savings goal, still in your banks: +in, −out.
 *
 * Not the goal's money handed to someone to keep (`heldBy`): that has left
 * your banks — the card it left goes down, and it comes back to a card only
 * when it is returned.
 */
export function goalHeldDelta(tx: Transaction): number {
  if (!goalInBank(tx)) return 0;
  return tx.contributionType === "withdrawal" ? -tx.amount : tx.amount;
}

/**
 * What a record does to the money actually sitting in your banks and wallet.
 *
 * The balance card's own figure (`balanceDelta`) treats a goal deposit as money
 * leaving, because it answers "what can I spend". The banks do not see it
 * leave, so for them it is added back.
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

// ─── The records in the order the readings see them ─────────────────────────
//
// Every reading asks the same two questions of the records — what moved since
// the reading before, and what sat in goals at that moment — and asking them by
// walking every record for every reading cost the balance card a quarter of a
// second at a year of weekly readings, on a desktop, three times over on the
// Overview. Instead the records are put once into `isAfterReading`'s own order
// with running totals beside them, so each reading is a search for its place
// and a subtraction. Kept per list of records: the screens that ask share the
// same list from the query cache, and so share one timeline.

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
  /**
   * What the banks should have shown, from the reading before plus the records
   * in between. Absent on the first reading, which has nothing to go on.
   */
  expected?: number;
  /**
   * `total − expected`: negative is money that went without a record, positive
   * money that came in without one.
   *
   * Worked out from the records as they are *now*, not frozen when the reading
   * was taken — so backfilling the forgotten coffee shrinks the figure by the
   * price of the coffee, which is exactly what it should do.
   */
  unlogged?: number;
  /** On the first reading only: the balance the app showed before it, for comparison. */
  appSaid?: number;
}

/**
 * Every reading, with what it found.
 *
 * An account seen for the first time joins without a difference: its money was
 * already yours, just not listed. Counting it as found money would report a
 * windfall every time an account was added.
 *
 * A deleted account is out on both sides: its balances (`checkInTotal`) and its
 * records, so neither can show up as a difference.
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
      // What the balance card said before any reading existed, in the same
      // terms as the reading: spendable money plus what sat in goals. Every
      // record before it, from nothing — there is no other starting figure
      // (the Settings «Αρχικό υπόλοιπο» is gone; the readings replaced it).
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
 * The points the balance is counted from, oldest first.
 *
 * Each reading becomes one: the money you could spend at that moment — the real
 * total less what was sitting in goals — and the exact time, so the records
 * written after it and only those are added on. Before the first reading there
 * is no anchor: the months before it are not invented (the old Settings
 * «Αρχικό υπόλοιπο», which once stood in front of them, is no longer read).
 */
export function balanceAnchors(readings: CheckInReading[], transactions: Transaction[]): OpeningBalance[] {
  return readings.map((r) => ({ amount: round2(r.total - goalHeldAt(transactions, r.at)), date: r.at, at: r.at, cards: r.cards }));
}

/** The anchor in force at `when`: the latest one taken before it. */
export function anchorAt(anchors: OpeningBalance[], when: Date): OpeningBalance | undefined {
  let found: OpeningBalance | undefined;
  for (const anchor of anchors) {
    const day = firestoreToDate(anchor.date);
    // A copy: the Settings date is the caller's own object.
    const from = anchor.at ?? startOfDay(day);
    if (from.getTime() < when.getTime()) found = anchor;
  }
  return found;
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
 * The card or cash a FORM names (item 97a): the one chosen, if it still
 * exists; with exactly one place, that one — there is nothing to choose;
 * otherwise "" — nothing chosen yet, and the form asks for it.
 *
 * `stored`: on a correction, the card the record already names. Deleted since,
 * it stays until another is chosen — putting the record on a living card would
 * change that card's balance.
 *
 * Only for what is being written now. A stored record that names nothing still
 * counts on the main account (`accountOf`): no migration, the totals stand.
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
 * What each account should show now — the figures a new reading starts from.
 *
 * Each record since the last reading goes against the account it names; one
 * that names none against the main one, one of an account since deleted against
 * none. Accounts nothing touched keep what they were read at. Their sum is the
 * projected total, so saving the reading unchanged still finds nothing missing.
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
 * The account a goal's record keeps its money in: the one it names, or the main
 * one when it names none. So is one of a deleted account: the goal still has
 * that money, and it has to be somewhere for `freeByAccount` to set it aside.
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
 * What a form should do about money leaving an account (owner, 2026-11-24,
 * after a 3,00 € cash balance was taken to −0,50 € with no check at all):
 *
 *   "ok"      nothing to say — it fits, or the balance is not known
 *   "below"   a card that may go below zero will (`belowZero`), within its
 *             limit or with none set: saved, with a note saying where it lands
 *   "refuse"  the account would go below zero — or past a card's limit — and
 *             the form must not save it.
 *
 * No account goes below zero (owner, 2026-11-24: «ούτε οι κάρτες») — except a
 * card marked as able to (R16, owner's «Β», 2026-12-08: a credit card or an
 * overdraft), and then only down to its limit when one is given. `on` says
 * which kind refused, so the message can speak plainly: cash that is not in
 * the pocket, a card whose balance may simply need an update, a card past its
 * limit.
 *
 * `short` is how much is missing — below zero, or below the limit.
 *
 * The balance used is what the account SHOULD hold now (`expectedByAccount`) —
 * the figure its card already shows — not its free money: cash set aside for a
 * goal is still cash in the pocket. An account the latest reading never read
 * (added since, or no reading at all) is unknown and never refused on a guess.
 *
 * Only what will move that balance is weighed: a record of a day the reading
 * has already counted (`when`, by `isAfterReading`) takes nothing more from it,
 * and neither does a correction that asks for no more than the record took.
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
   * What this form has ALREADY taken from that account and is about to
   * replace — the record being edited. The balance counts it already, so it
   * is given back before the new amount is weighed: editing a 100 € expense
   * to 101 € asks the card for one euro more, not for another 101.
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
 * What each account holds that is not already in a goal (item 97d): its
 * expected balance less the goal money set aside in it.
 *
 * Only for an account whose balance is known — one the latest reading read.
 * With no reading at all, or for an account added since, it is absent: the
 * balance is unknown, and nothing is refused on a guess.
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

/**
 * The places in the order a goal deposit offers them (item 97d): most free
 * money first; those whose balance is unknown last, in their usual order.
 */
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
 * The records since the last reading, by the account each is counted on —
 * what `expectedByAccount` adds to every account, item by item, newest first.
 *
 * Shown under each account while reading the banks. A figure that will not
 * match is usually a record counted on the wrong account: 400 that landed in
 * Revolut, recorded with no card and so counted on the main bank. Seeing
 * "+400 Stoiximan, no card" under the main bank says so at once.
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
 * Readings corrected for an edited record, as the owner reads an edit: a 100
 * expense changed to 80 gives the card its 20 back, changed to 140 takes 40
 * more — even when a bank reading was taken after the record.
 *
 * Every reading that already counted the record (taken after it, by
 * `isAfterReading`) has the old version taken out of the account it went
 * against and the new one put into its account, if that reading counts the
 * new one too. Readings taken before the record are what the bank said
 * before it existed and stay as they are, as does an account a reading never
 * held, and a deleted card's side of the edit. Returns the same array when nothing changes.
 */
export function adjustCheckInsForEdit(checkIns: BalanceCheckIn[], accounts: MoneyAccount[], original: Transaction, changed: Transaction): BalanceCheckIn[] {
  const main = mainAccount(accounts);
  const from = accountOf(original, accounts, main);
  const to = accountOf(changed, accounts, main);
  let touched = false;
  const next = checkIns.map((checkIn) => {
    const at = new Date(checkIn.at);
    if (isAfterReading(original, at)) return checkIn;
    const amounts = { ...checkIn.amounts };
    if (from && from in amounts) amounts[from] = round2(amounts[from] - realDelta(original));
    if (to && to in amounts && !isAfterReading(changed, at)) amounts[to] = round2(amounts[to] + realDelta(changed));
    if (Object.keys(amounts).every((id) => amounts[id] === checkIn.amounts[id])) return checkIn;
    touched = true;
    return { ...checkIn, amounts };
  });
  return touched ? next : checkIns;
}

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

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/**
 * Accepts "1.234,56", "1234.56", "1234,56" and "1.234"; undefined for anything
 * else. A dot followed by exactly three digits is a thousands mark — no amount
 * of money has three decimals, and a Greek keyboard writes a thousand that way.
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
