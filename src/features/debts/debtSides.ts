import { debtProgress, debtTotals, isLoan, loanPayoff, type DebtTotals } from "./debtsUtils";
import { textKey } from "../../shared/utils/cleanText";
import { firestoreToDate, firestoreToDateOrUndefined } from "../../shared/utils/dates";
import { byMonth, type MonthPlace } from "../../shared/utils/monthPlaces";
import type { DebtDirection, DebtPerson, DebtWithStatus } from "../../shared/types/IndexTypes";
import { round2 } from "../../shared/utils/rounding";

/**
 * The Debts overview «Ζυγαριά»: one row per person on each side they are open on. Nothing is counted anew: a row is the person's
 * open total in that direction (`debtsByPerson`), a side is `debtTotals`, so the page and the Overview cannot disagree. Settled,
 * forgiven and cancelled debts are on no side.
 */
/**
 * A person's key in the address, never their name: addresses go to analytics (`lib/analytics.ts`), history and shared links. A
 * stable hash of the name's compare key (`textKey`), found again only by matching this user's own debts. cyrb53 (53 bits) in
 * base 36, the first 10 characters.
 */
export function personKey(person: string): string {
  const text = textKey(person);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return hash.toString(36).padStart(10, "0").slice(0, 10);
}

/** A person's own page: everything with them (`/debts/person/:key`, `personKey`). */
export const personPath = (person: string) => `/debts/person/${personKey(person)}`;
/** A bank loan's own page (`/debts/loan/:id`). */
export const loanPath = (debtId: string) => `/debts/loan/${encodeURIComponent(debtId)}`;
/** Where a debt is shown: a bank loan on its own page, anything else on its person's. */
export const debtPath = (debt: Pick<DebtWithStatus, "id" | "person" | "termMonths">) => (isLoan(debt) ? loanPath(debt.id) : personPath(debt.person));

export interface SideRow {
  /** Where the row leads: the person's page, or the bank loan's. */
  to: string;
  /** A bank loan, on a row of its own. */
  loan: boolean;
  person: string;
  direction: DebtDirection;
  /** What is still open on the row: the person's debts in this direction (bank loans aside), or the loan. */
  amount: number;
  /** Open debts with them in this direction. */
  count: number;
  /** The one open debt's own name, when there is only one and it has one («Στεγαστικό»). */
  label?: string;
  /** How much of those debts is gone, 0–100: principal repaid over what started them. */
  cleared: number;
  /** The open debt to put in front when the row is opened: the newest one on this side. */
  debtId: string;
  /** Every debt id on the row — for the saved flash and the pending mark. */
  ids: string[];
}

export interface DebtSides {
  owe: SideRow[];
  owed: SideRow[];
  totals: DebtTotals;
}

function rowOf(person: DebtPerson, direction: DebtDirection, open: DebtWithStatus[], loan: boolean): SideRow {
  const progress = open.map((d) => debtProgress(d));
  const started = progress.reduce((sum, p) => sum + p.started, 0);
  const principal = progress.reduce((sum, p) => sum + p.principal, 0);
  const cleared = started > 0 ? Math.min(Math.max(Math.round((principal / started) * 100), 0), 100) : 0;
  return {
    to: loan ? loanPath(open[0].id) : personPath(person.person),
    loan,
    person: person.person,
    direction,
    amount: round2(open.reduce((sum, d) => sum + d.remaining, 0)),
    count: open.length,
    label: open.length === 1 ? open[0].label?.trim() || undefined : undefined,
    cleared,
    debtId: open[0].id,
    ids: open.map((d) => d.id),
  };
}

/** What is still open with a person in one direction, newest first. */
const openWith = (person: DebtPerson, direction: DebtDirection) => person.debts.filter((d) => !d.isSettled && d.direction === direction && d.remaining > 0);

/** One person's rows on one side: their debts together, and each bank loan on its own. */
function sideRows(person: DebtPerson, direction: DebtDirection): SideRow[] {
  const open = openWith(person, direction);
  const plain = open.filter((d) => !isLoan(d));
  return [...(plain.length > 0 ? [rowOf(person, direction, plain, false)] : []), ...open.filter((d) => isLoan(d)).map((d) => rowOf(person, direction, [d], true))];
}

/** Each side, the largest first; the totals are the page's two headline figures. */
export function debtSides(people: DebtPerson[]): DebtSides {
  const side = (direction: DebtDirection) => people.flatMap((p) => sideRows(p, direction)).sort((a, b) => b.amount - a.amount || a.person.localeCompare(b.person));
  return { owe: side("owed_by_me"), owed: side("owed_to_me"), totals: debtTotals(people) };
}

/** The day a debt is to be gone by: a bank loan's last instalment as it is being paid, else the day agreed. */
export const goneBy = (debt: DebtWithStatus, now: Date): Date | undefined => loanPayoff(debt, 0, now)?.finishDate ?? firestoreToDateOrUndefined(debt.dueDate);

export interface MonthRow extends SideRow {
  /** `goneBy`. */
  by?: Date;
}

export interface DebtMonth {
  id: MonthPlace;
  month?: Date;
  rows: MonthRow[];
  /** Still open on the rows. */
  amount: number;
}

/** One side with every debt on a row of its own, under the month it is to be gone by; soonest first, then the largest. */
export function debtMonths(people: DebtPerson[], direction: DebtDirection, now: Date): DebtMonth[] {
  const rows = people
    .flatMap((p) => openWith(p, direction).map((d): MonthRow => ({ ...rowOf(p, direction, [d], isLoan(d)), by: goneBy(d, now) })))
    .sort((a, b) => (a.by?.getTime() ?? 0) - (b.by?.getTime() ?? 0) || b.amount - a.amount || a.person.localeCompare(b.person));
  return byMonth(rows, (row) => row.by, now).map((group) => ({ ...group, amount: round2(group.rows.reduce((sum, row) => sum + row.amount, 0)) }));
}

/** The red share is what you owe out of everything open both ways. Nothing open either way draws no share (an empty track). */
export function balanceShares(totals: Pick<DebtTotals, "owedByMe" | "owedToMe">): { owe: number; owed: number } {
  const whole = totals.owedByMe + totals.owedToMe;
  if (whole <= 0) return { owe: 0, owed: 0 };
  const owe = (totals.owedByMe / whole) * 100;
  return { owe, owed: 100 - owe };
}

/** The day a closed debt closed: forgiven on its day, paid off on its last payment, else the day it began. */
export function closedOn(debt: DebtWithStatus): Date {
  if (debt.forgiven) return firestoreToDate(debt.forgiven.date);
  if (debt.payments[0]) return firestoreToDate(debt.payments[0].date);
  return firestoreToDate(debt.date);
}

/** «Αρχείο»: every settled, forgiven or cancelled debt, the latest closed first. No read. */
export function archivedDebts(debts: DebtWithStatus[]): DebtWithStatus[] {
  return debts.filter((d) => d.isSettled).sort((a, b) => closedOn(b).getTime() - closedOn(a).getTime() || a.person.localeCompare(b.person));
}

/** What deleting these closed debts from «Αρχείο» takes, and what it leaves — said before it is done. */
export interface ClosedDeletePlan {
  /** The debts that go. */
  debts: number;
  /** Their repayment records, which go with them. */
  repayments: number;
  /** Their money in Συναλλαγές, which stays (`debtKept`). */
  keptMoney: number;
  /** Of the debts, those a friend took on to pay part of a goal: its deposit and its expense stay too. */
  covered: number;
}

/**
 * From what the device holds — no read: every record a debt wrote (`debtId`) that is not already kept. What is deleted is the
 * server's own count (`deleteClosedDebts`).
 */
export function closedDeletePlan(debts: DebtWithStatus[], transactions: { debtId?: string; debtKept?: boolean }[]): ClosedDeletePlan {
  const ids = new Set(debts.map((d) => d.id));
  return {
    debts: debts.length,
    repayments: debts.reduce((sum, d) => sum + d.payments.length, 0),
    keptMoney: transactions.filter((tx) => tx.debtId && ids.has(tx.debtId) && !tx.debtKept).length,
    covered: debts.filter((d) => d.forGoalId || d.coveredExpenseId).length,
  };
}
