import type { TFunction } from "i18next";
import { addMonths, differenceInCalendarDays, differenceInCalendarMonths } from "date-fns";
import { firestoreToDate } from "../../shared/utils/dates";
import type { DebtForgiveness, CreateDebtDTO, Debt, DebtPayment, DebtPerson, DebtWithStatus } from "../../shared/types/IndexTypes";
import { textKey } from "../../shared/utils/cleanText";

// What is still open, per loan and per person.
//
// Direction is stored, never derived from a sign. "+100" six months from now is
// unreadable — it could as easily mean "they lent me" as "I paid it back" — so
// every figure here is a positive amount travelling in a named direction, and
// the screen says the direction in words.

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Pairs each debt with its repayments and works out what is left. */
export function computeDebtStatus(debt: Debt, allPayments: DebtPayment[], now: Date = new Date()): DebtWithStatus {
  const payments = allPayments
    .filter((p) => p.debtId === debt.id)
    .sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime());

  const paid = round2(payments.reduce((sum, p) => sum + Math.abs(p.amount), 0));
  // Clamped at zero: paying back more than was borrowed settles the loan, it
  // does not turn it into a debt the other way. If that happens it is a new
  // loan in the other direction, which is a thing the user can actually say.
  const handedBack = round2(Math.max(debt.amount - paid, 0));

  // A loan owes more than it was lent. "Borrowed less repaid" is exactly right
  // between two people and wrong the moment interest is charged: it would have
  // this figure fall faster than the debt actually does, and stop at zero
  // several payments before the lender does.
  const state = isLoan(debt) ? loanState({ ...debt, payments, paid, remaining: handedBack, isSettled: false }, now) : undefined;
  const owed = state ? state.balance : handedBack;
  // Forgiven: settled, with nothing owed — what was let go is kept on the debt
  // itself (`forgiven.amount`), not as a payment that was never made.
  const remaining = debt.forgiven ? 0 : owed;

  return { ...debt, payments, paid, remaining, isSettled: remaining <= 0 };
}

/** A debt's own fields, without what `computeDebtStatus` adds — so it can be worked out again (a save shown before the server has it). */
export function debtFields(debt: DebtWithStatus): Debt {
  const own: Partial<DebtWithStatus> = { ...debt };
  delete own.payments;
  delete own.paid;
  delete own.remaining;
  delete own.isSettled;
  return own as Debt;
}

/** How a debt settled without being paid is named: called off for a refund, or forgiven. */
export const forgivenTag = (debt: Pick<DebtWithStatus, "forgiven">) => (debt.forgiven?.refund ? "debts.cancelledTag" : "debts.forgivenTag");

/** What letting a debt go writes: what is still owed today, the day, and the reason. */
export function forgiveness(debt: Pick<DebtWithStatus, "remaining">, date: Date, note: string): DebtForgiveness {
  const trimmed = note.trim();
  return { date, amount: round2(Math.max(debt.remaining, 0)), ...(trimmed ? { note: trimmed } : {}) };
}

/**
 * Everything grouped by the person it is with.
 *
 * People are matched case-insensitively on a trimmed name, so "Νίκος" and
 * "νίκος " are one person rather than two rows that never add up. The name that
 * shows is the one from the most recent loan — the user's latest spelling.
 */
export function debtsByPerson(debts: DebtWithStatus[]): DebtPerson[] {
  const groups = new Map<string, DebtWithStatus[]>();

  for (const debt of debts) {
    const key = textKey(debt.person);
    const rows = groups.get(key);
    if (rows) rows.push(debt);
    else groups.set(key, [debt]);
  }

  return Array.from(groups.values())
    .map((rows) => {
      const sorted = [...rows].sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime());
      const open = sorted.filter((d) => !d.isSettled);

      const owedByMe = round2(open.filter((d) => d.direction === "owed_by_me").reduce((sum, d) => sum + d.remaining, 0));
      const owedToMe = round2(open.filter((d) => d.direction === "owed_to_me").reduce((sum, d) => sum + d.remaining, 0));

      return { person: sorted[0].person.trim(), owedByMe, owedToMe, net: round2(owedToMe - owedByMe), openCount: open.length, debts: sorted };
    })
    // Anything still open first, largest position first inside that — a settled
    // person is history, and history belongs at the bottom.
    .sort((a, b) => Number(b.openCount > 0) - Number(a.openCount > 0) || Math.abs(b.net) - Math.abs(a.net) || a.person.localeCompare(b.person));
}

export interface DebtTotals {
  owedByMe: number;
  owedToMe: number;
  net: number;
}

/** The two headline figures, which are deliberately not netted against each other. */
export function debtTotals(people: DebtPerson[]): DebtTotals {
  const owedByMe = round2(people.reduce((sum, p) => sum + p.owedByMe, 0));
  const owedToMe = round2(people.reduce((sum, p) => sum + p.owedToMe, 0));
  return { owedByMe, owedToMe, net: round2(owedToMe - owedByMe) };
}

/**
 * The debts the Planner should charge: what you owe and have not yet repaid.
 *
 * Only that direction. Money owed *to* you is not income until it arrives, and
 * a plan that spent it in advance would be the same mistake as counting a sale
 * you have not made.
 */
export function plannableDebts(debts: DebtWithStatus[]): DebtWithStatus[] {
  return debts.filter((d) => d.direction === "owed_by_me" && !d.isSettled);
}

/** Money lent and not all back yet — what the plan counts as coming in, on the day it is due back. */
export function receivableDebts(debts: DebtWithStatus[]): DebtWithStatus[] {
  return debts.filter((d) => d.direction === "owed_to_me" && !d.isSettled);
}

/**
 * The order to throw spare money at, dearest first.
 *
 * Only what is owed, and only what is charged for: a debt with no rate has no
 * interest to save, so paying it early buys relief rather than money. The
 * ordering is the whole point — the biggest balance is very often not the
 * expensive one, and a list sorted by size sends the money to the wrong place.
 */
export function payoffOrder(debts: DebtWithStatus[]): DebtWithStatus[] {
  return plannableDebts(debts)
    .filter((debt) => currentRate(debt) > 0)
    // Rate first; between two at the same rate, the smaller balance, because it
    // is the one that can actually be cleared.
    .sort((a, b) => currentRate(b) - currentRate(a) || a.remaining - b.remaining || a.id.localeCompare(b.id));
}

// ─── Loans ───────────────────────────────────────────────────────────────────
//
// A loan is a debt whose balance grows. Everything above treats what is owed as
// "handed over, less handed back", which is exactly right between two people
// and quietly wrong once a bank is involved: on €10,000 at 7% over five years
// that arithmetic hides €1,881 of interest, reports the monthly cost as €167
// when the bank takes €198, and after a year says the balance is €645 lower
// than it is. Early payments are mostly interest; the principal barely moves.
//
// A debt with no rate behaves exactly as it always did — every function here
// returns undefined for one, and nothing downstream changes.

/**
 * Is this repaid on a schedule, rather than whenever there is money?
 *
 * The term is what decides it, not the rate. Twelve άτοκες δόσεις carry no
 * interest at all and are still a loan in every way that matters here: a fixed
 * payment, a known end, and a plan that has to make room for it every month.
 */
export const isLoan = (debt: Pick<Debt, "termMonths">): boolean => (debt.termMonths ?? 0) > 0;

/** Does the rate move under the borrower, or is it the same for the whole term? */
export const isFloating = (debt: Pick<Debt, "rateType">): boolean => debt.rateType === "floating";

/**
 * The all-in annual rate in force today — index plus margin on a floating loan,
 * the agreed rate on a fixed one.
 *
 * Everything below is computed from this one number, and on a floating loan it
 * is a photograph rather than a fact: it is what the bank charges this month.
 * Reading the two parts here rather than the stored `interestRate` means the
 * screen can never show a payment worked out from a stale index while the parts
 * beside it say something else.
 */
export function currentRate(debt: Pick<Debt, "rateType" | "interestRate" | "baseRate" | "margin">): number {
  if (!isFloating(debt)) return debt.interestRate ?? 0;
  return round2(Math.max((debt.baseRate ?? 0) + (debt.margin ?? 0), 0));
}

/**
 * The level payment that clears a loan over its term — the annuity formula.
 *
 * At 0% it is simply the principal split evenly, which is the limit of the
 * formula and would otherwise divide by zero.
 */
function exactInstalment(principal: number, annualRatePct: number, termMonths: number, interestFreeMonths = 0): number {
  if (!(principal > 0) || !(termMonths > 0)) return 0;

  const monthly = annualRatePct / 100 / 12;
  const free = Math.max(Math.min(interestFreeMonths, termMonths), 0);
  // Nothing is ever charged: the payment is simply the debt split evenly.
  if (monthly <= 0 || free >= termMonths) return principal / termMonths;

  // The level payment that covers an interest-free opening and then amortises
  // whatever is left over the months that do charge. After `free` payments the
  // balance is `principal − free·P`, and that has to be the amount the annuity
  // clears over the remaining term — so P·(1 + free·k) = principal·k, where k is
  // the annuity factor for the paying months.
  const paying = termMonths - free;
  const growth = Math.pow(1 + monthly, paying);
  const factor = (monthly * growth) / (growth - 1);
  return (principal * factor) / (1 + free * factor);
}

export function monthlyInstalment(principal: number, annualRatePct: number, termMonths: number, interestFreeMonths = 0): number {
  return round2(exactInstalment(principal, annualRatePct, termMonths, interestFreeMonths));
}

export interface LoanState {
  /** What is actually still owed, principal only. */
  balance: number;
  /** Interest charged so far, over the life of the loan to this point. */
  interestPaid: number;
  /** Of everything handed over, the part that reduced the debt. */
  principalPaid: number;
  /** The contractual payment. */
  instalment: number;
}

/** How one repayment divided between the interest it met and the debt itself. */
export interface LoanPaymentSplit {
  /** Interest that had built up since the payment before, as far as this one covered it. */
  interest: number;
  /** The rest, off the debt. With `interest` it adds up to the payment to the cent. */
  principal: number;
  /** What was owed straight after it. */
  balance: number;
}

/**
 * Where a loan stands, from its actual repayments rather than its schedule.
 *
 * Interest accrues on the balance day by day — actual days over 365, the
 * convention consumer loans are usually quoted on — and each payment is applied
 * to the interest accrued since the last one, then to the principal. Reading
 * the real payments rather than the schedule means a missed month makes the
 * balance go up, and an overpayment shortens the loan, both of which are true
 * and neither of which a schedule would show.
 *
 * One walk answers both questions asked of it — where the loan stands, and how
 * each payment divided — so the two can never tell different stories.
 */
function walkLoan(debt: DebtWithStatus, asOf: Date): { state: LoanState; splits: Map<string, LoanPaymentSplit> } | undefined {
  if (!isLoan(debt)) return undefined;

  const instalment = monthlyInstalment(debt.amount, currentRate(debt), debt.termMonths ?? 0, debt.interestFreeMonths ?? 0);
  const dailyRate = currentRate(debt) / 100 / 365;
  // Nothing accrues until the free months are up.
  const chargesFrom = addMonths(firestoreToDate(debt.date), Math.max(debt.interestFreeMonths ?? 0, 0));

  // Oldest first: interest is charged on what was owed at the time.
  const payments = [...debt.payments].sort((a, b) => firestoreToDate(a.date).getTime() - firestoreToDate(b.date).getTime());

  let balance = debt.amount;
  let interestPaid = 0;
  let principalPaid = 0;
  let cursor = firestoreToDate(debt.date);
  const splits = new Map<string, LoanPaymentSplit>();

  const accrueTo = (date: Date) => {
    // Only the stretch on the far side of the free period is charged for.
    const from = cursor > chargesFrom ? cursor : chargesFrom;
    const days = Math.max(differenceInCalendarDays(date, from), 0);
    let interest = 0;
    if (days > 0 && balance > 0) {
      interest = balance * dailyRate * days;
      balance += interest;
      interestPaid += interest;
    }
    cursor = date;
    return interest;
  };

  for (const payment of payments) {
    const accrued = accrueTo(firestoreToDate(payment.date));
    const amount = Math.abs(payment.amount);
    // Whatever is left of a payment after the interest it met reduces the debt.
    principalPaid += Math.min(amount, Math.max(balance, 0));
    balance = Math.max(balance - amount, 0);

    // Rounded so the two parts tie to the payment rather than each on its own:
    // a row reading 28,76 + 156,51 under a payment of 185,26 is the first thing
    // a careful reader adds up. A payment smaller than the interest it met is
    // all interest, and the shortfall stays on the debt.
    const interest = round2(Math.min(accrued, amount));
    splits.set(payment.id, { interest, principal: round2(amount - interest), balance: round2(balance) });
  }

  accrueTo(asOf);

  return {
    state: {
      balance: round2(balance),
      interestPaid: round2(interestPaid),
      principalPaid: round2(principalPaid),
      instalment,
    },
    splits,
  };
}

export function loanState(debt: DebtWithStatus, asOf: Date = new Date()): LoanState | undefined {
  return walkLoan(debt, asOf)?.state;
}

/**
 * Each repayment on a loan, divided into interest and the part that came off
 * the debt, keyed by payment. Undefined for money between people, where there
 * is no interest to divide out.
 */
export function loanSplits(debt: DebtWithStatus, asOf: Date = new Date()): Map<string, LoanPaymentSplit> | undefined {
  return walkLoan(debt, asOf)?.splits;
}

/** Where a debt stands against where it began — the loan sheet's "Progress" tab. */
export interface DebtProgress {
  /** What changed hands at the start. */
  started: number;
  /** Everything handed back so far, interest included. */
  handedBack: number;
  /** Of that, the part that came off the debt. */
  principal: number;
  /** Of that, the part that went on interest. Zero between people. */
  interest: number;
  /** What is still owed today. */
  remaining: number;
}

/**
 * Built from the same payment-by-payment split as the rest of the sheet, so
 * the "paid off" here is the sum of the "off the debt" figures under each
 * payment, not a second estimate that could drift from them.
 */
export function debtProgress(debt: DebtWithStatus, asOf: Date = new Date()): DebtProgress {
  const splits = loanSplits(debt, asOf);
  if (!splits) {
    const principal = round2(Math.min(debt.paid, debt.amount));
    return { started: debt.amount, handedBack: debt.paid, principal, interest: 0, remaining: debt.remaining };
  }
  let principal = 0;
  let interest = 0;
  for (const split of splits.values()) {
    principal += split.principal;
    interest += split.interest;
  }
  return { started: debt.amount, handedBack: debt.paid, principal: round2(principal), interest: round2(interest), remaining: debt.remaining };
}

/** What a debt is called: its own words, or which way it went. */
export const debtName = (debt: Pick<DebtWithStatus, "label" | "direction">, t: TFunction): string => debt.label || t(debt.direction === "owed_by_me" ? "debts.iBorrowed" : "debts.iLent");

/**
 * How much of the debt is gone, 0–100 — not how much was handed over: on a bank loan those differ by the interest, six
 * payments of 198 on a 10.000 loan being 12% handed over and 8% repaid.
 */
export function clearedPercent(debt: DebtWithStatus, asOf: Date = new Date()): number {
  if (debt.amount <= 0) return 0;
  const loan = loanState(debt, asOf);
  const cleared = loan ? debt.amount - loan.balance : debt.paid;
  return Math.min(Math.max((cleared / debt.amount) * 100, 0), 100);
}

/** One line of a loan's receipt, signed: what it adds to, or takes off, what is owed. */
export interface ReceiptLine {
  key: "started" | "handedBack" | "interest" | "over" | "forgiven";
  amount: number;
}

/**
 * A loan as a sum that lands on what is still owed: what started it, less what
 * was handed back, plus the interest charged so far, plus anything handed back
 * beyond the whole, less what was let go. The lines add up to `remaining` to
 * the cent — the sheet prints them as a receipt, and a receipt that does not
 * add up is worse than none.
 *
 * On a bank loan the interest line is what the balance says was charged: the
 * interest inside the payments, and what has run on since the last one and is
 * not paid yet. A loan with nothing paid still owes more than it lent, and
 * «8.000 − 0 = 8.729,42» is the receipt that does not add up. Between people
 * there is none. Handing back more than the whole leaves its own line on
 * either kind — on a paid-off bank loan, what is left once its principal and
 * interest are taken out of what was handed over, so the extra is not read as
 * interest.
 */
export function loanReceipt(debt: DebtWithStatus, progress: DebtProgress = debtProgress(debt)): ReceiptLine[] {
  const forgiven = debt.forgiven?.amount ?? 0;
  const over = isLoan(debt)
    ? progress.remaining > 0
      ? 0
      : // The split books an overpayment as principal too; no more than the loan itself came off it.
        Math.max(round2(progress.handedBack - progress.interest - Math.min(progress.principal, progress.started)), 0)
    : round2(progress.handedBack - progress.principal);
  const interest = isLoan(debt) ? round2(progress.remaining - progress.started + progress.handedBack + forgiven - over) : 0;
  return [
    { key: "started", amount: progress.started },
    { key: "handedBack", amount: -progress.handedBack },
    ...(interest > 0 ? [{ key: "interest" as const, amount: interest }] : []),
    ...(over > 0 ? [{ key: "over" as const, amount: over }] : []),
    ...(debt.forgiven ? [{ key: "forgiven" as const, amount: -forgiven }] : []),
  ];
}

/**
 * Every loan with one person added up, one total per direction — "the bank lent
 * me" and "I lent them" are never netted into a single figure, because that
 * would hide both. Settled loans count: "how much have I borrowed from them in
 * all" includes the ones already paid off.
 */
export function personProgress(debts: DebtWithStatus[], asOf: Date = new Date()): { direction: DebtWithStatus["direction"]; count: number; progress: DebtProgress }[] {
  const byDirection = new Map<DebtWithStatus["direction"], { count: number; progress: DebtProgress }>();
  for (const debt of debts) {
    const p = debtProgress(debt, asOf);
    const entry = byDirection.get(debt.direction) ?? { count: 0, progress: { started: 0, handedBack: 0, principal: 0, interest: 0, remaining: 0 } };
    entry.count += 1;
    entry.progress = {
      started: round2(entry.progress.started + p.started),
      handedBack: round2(entry.progress.handedBack + p.handedBack),
      principal: round2(entry.progress.principal + p.principal),
      interest: round2(entry.progress.interest + p.interest),
      remaining: round2(entry.progress.remaining + p.remaining),
    };
    byDirection.set(debt.direction, entry);
  }
  // Money owed first: it is the side that needs doing.
  return (["owed_by_me", "owed_to_me"] as const).filter((d) => byDirection.has(d)).map((direction) => ({ direction, ...byDirection.get(direction)! }));
}

export interface ScheduleRow {
  /** 1-based payment number. */
  number: number;
  date: Date;
  payment: number;
  interest: number;
  principal: number;
  /** What is left after this payment. */
  balance: number;
}

export interface Payoff {
  /** Payments still to make. */
  months: number;
  /** The month the last one falls in. */
  finishDate: Date;
  /** Interest still to pay from here on. */
  interestToCome: number;
  schedule: ScheduleRow[];
}

/**
 * What is left to pay, month by month, at a given monthly payment.
 *
 * `extra` is the overpayment being considered — the question a borrower
 * actually asks. Every euro above the interest goes straight at the principal,
 * so a small regular addition takes months off the end and compounds into a
 * saving far larger than itself.
 */
export function loanPayoff(debt: DebtWithStatus, extra = 0, asOf: Date = new Date()): Payoff | undefined {
  const state = loanState(debt, asOf);
  if (!state || state.balance <= 0) return undefined;

  const monthly = currentRate(debt) / 100 / 12;
  // The exact annuity payment, not the rounded one on screen. Two tenths of a
  // cent a month short is enough to leave a balance after the final payment and
  // grow the schedule a sixty-first row for twelve cents.
  const payment = exactInstalment(debt.amount, currentRate(debt), debt.termMonths ?? 0, debt.interestFreeMonths ?? 0) + Math.max(extra, 0);
  // How many of the free months are still ahead. Past them the rate applies to
  // whatever is left, which is the whole point of the offer running out.
  const chargesFrom = addMonths(firestoreToDate(debt.date), Math.max(debt.interestFreeMonths ?? 0, 0));
  const freeLeft = Math.max(differenceInCalendarMonths(chargesFrom, asOf), 0);

  // The walk keeps full precision and only the reported figures are rounded.
  // Rounding the balance every month left a few cents outstanding after the
  // final payment, and the schedule grew a sixty-first row for them — which is
  // not what a bank does, and not what the borrower would ever see.
  let balance = state.balance;
  let interestToCome = 0;
  const schedule: ScheduleRow[] = [];

  // A payment that does not even meet the interest never clears the debt, so
  // the walk is bounded rather than trusting the arithmetic to terminate.
  for (let number = 1; balance > 0.005 && number <= 600; number++) {
    const interest = number <= freeLeft ? 0 : balance * monthly;
    const due = Math.min(payment, balance + interest);
    const principal = due - interest;

    // Under half a cent off the debt a month is not repayment: the payment is
    // being swallowed by the interest and the loan never ends.
    if (principal <= 0.005) return undefined;

    balance -= principal;
    interestToCome += interest;
    // The three figures on a row are rounded so that they tie: the principal is
    // what is left of the rounded payment after the rounded interest, rather
    // than a third independent rounding. Otherwise a reader adding up the
    // columns of their own schedule finds it eleven cents out.
    const shownPayment = round2(due);
    const shownInterest = round2(interest);
    schedule.push({
      number,
      date: addMonths(asOf, number),
      payment: shownPayment,
      interest: shownInterest,
      principal: round2(shownPayment - shownInterest),
      balance: round2(Math.max(balance, 0)),
    });
  }

  // The last payment carries the rounding, which is what a lender does too:
  // sixty rows each rounded to the cent leave the principal column eleven cents
  // short of the debt, and a schedule whose column does not add up to the loan
  // is the first thing a careful reader checks.
  const last = schedule[schedule.length - 1];
  if (last) {
    const drift = round2(state.balance - schedule.reduce((sum, row) => sum + row.principal, 0));
    if (drift !== 0) {
      last.principal = round2(last.principal + drift);
      last.payment = round2(last.interest + last.principal);
    }
  }

  return {
    months: schedule.length,
    finishDate: schedule.length ? schedule[schedule.length - 1].date : asOf,
    interestToCome: round2(interestToCome),
    schedule,
  };
}

export interface PayoffSaving {
  monthsSaved: number;
  interestSaved: number;
  finishDate: Date;
}

/** What paying `extra` a month buys: time off the end, and interest never charged. */
export function payoffSaving(debt: DebtWithStatus, extra: number, asOf: Date = new Date()): PayoffSaving | undefined {
  const base = loanPayoff(debt, 0, asOf);
  const faster = loanPayoff(debt, extra, asOf);
  if (!base || !faster) return undefined;

  return {
    monthsSaved: base.months - faster.months,
    interestSaved: round2(base.interestToCome - faster.interestToCome),
    finishDate: faster.finishDate,
  };
}

// ─── When the rate moves ─────────────────────────────────────────────────────
//
// Most mortgages here are not fixed at all: the rate is an index — Euribor, or
// the ECB's own — plus a margin the bank sets once, and it is re-read every one,
// three or six months. Everything above is worked out from the rate in force
// today, which makes the instalment, the end date and the interest still to come
// true of today and of no other day.
//
// A floating loan is repriced rather than restarted: the bank keeps the end date
// and changes the payment, recalculating it on what is still owed over the
// months that are left. So the question worth answering is not what the loan
// would have cost at some other rate — it was never at that rate — but what the
// payment becomes if the index moves from here. That is the stress test the
// ESIS disclosure puts in front of every borrower once, at signing, and that
// nobody ever recomputes afterwards.

export interface RateOutlook {
  /** The all-in annual rate being tested. */
  rate: number;
  /** The payment that would clear what is left over the months that remain. */
  instalment: number;
  /** How much more, each month, than the payment at today's rate. */
  instalmentDelta: number;
  /** Interest from here to the end at that rate. */
  interestToCome: number;
  /** How much more of it than at today's rate. */
  interestDelta: number;
  monthsLeft: number;
}

interface Repriced {
  months: number;
  balance: number;
  instalment: number;
}

/** The payment at `ratePct` on what is still owed, over the months that are left. */
function repriceRemaining(debt: DebtWithStatus, ratePct: number, asOf: Date): Repriced | undefined {
  const state = loanState(debt, asOf);
  const remaining = loanPayoff(debt, 0, asOf);
  if (!state || !remaining || remaining.months <= 0 || state.balance <= 0) return undefined;

  // Free months already used up are gone; only the ones still ahead lower the
  // repriced payment, and never more of them than there are payments left.
  const chargesFrom = addMonths(firestoreToDate(debt.date), Math.max(debt.interestFreeMonths ?? 0, 0));
  const freeLeft = Math.min(Math.max(differenceInCalendarMonths(chargesFrom, asOf), 0), remaining.months);

  return { months: remaining.months, balance: state.balance, instalment: exactInstalment(state.balance, ratePct, remaining.months, freeLeft) };
}

/**
 * What a move of `deltaPoints` in the rate would do to this loan, from today.
 *
 * Points, not percent: a loan at 3.5% with the index up one point is at 4.5%,
 * not 3.535%. A negative delta is a cut, and the rate is floored at zero because
 * a bank does not pay you to borrow.
 */
export function rateOutlook(debt: DebtWithStatus, deltaPoints: number, asOf: Date = new Date()): RateOutlook | undefined {
  const today = currentRate(debt);
  const shifted = Math.max(today + deltaPoints, 0);

  const now = repriceRemaining(debt, today, asOf);
  const then = repriceRemaining(debt, shifted, asOf);
  if (!now || !then) return undefined;

  // Every difference here is the difference between two figures the reader can
  // see, rather than a more exact one worked out behind them. The payment goes
  // up by what the two payments differ by; the interest goes up by what the two
  // totals differ by. Taking the delta from the unrounded payment instead is a
  // cent nearer the truth and a cent away from the column beside it, and a
  // reader who subtracts what is on screen must not get a different answer.
  const interestNow = round2(now.instalment * now.months - now.balance);
  const interestThen = round2(then.instalment * then.months - then.balance);

  return {
    rate: round2(shifted),
    instalment: round2(then.instalment),
    instalmentDelta: round2(round2(then.instalment) - round2(now.instalment)),
    interestToCome: interestThen,
    interestDelta: round2(interestThen - interestNow),
    monthsLeft: then.months,
  };
}

// ─── Correcting a loan ───────────────────────────────────────────────────────

/**
 * The optional fields the loan form owns — and so the ones an edit may remove.
 *
 * `notes` is deliberately not here: the form has no field for it, so an edit
 * has no business deciding it should be gone.
 */
// `accountId` among them: switching "money moved" off on a saved debt has to
// take the card off it, or its transaction is written again on the next sync.
export const DEBT_FORM_OPTIONAL_FIELDS = ["label", "dueDate", "interestRate", "termMonths", "interestFreeMonths", "rateType", "baseRate", "margin", "rateReviewedAt", "accountId"] as const;

type DebtFormOptionalField = (typeof DEBT_FORM_OPTIONAL_FIELDS)[number];

/**
 * What saving the loan form over an existing loan writes, and what it removes.
 *
 * The ordinary update drops anything undefined, which for an edit is the wrong
 * answer: switch the interest off on a loan entered with 7% and the 7% would
 * quietly stay on the document, and every figure worked out from it — the
 * instalment, the interest, the finish date — would carry on as if it were
 * still a loan. An edit is the form's whole answer, so a field the form now
 * leaves empty is one to clear, not one to keep.
 */
export function debtEdit(next: CreateDebtDTO): { set: Partial<CreateDebtDTO>; clear: DebtFormOptionalField[] } {
  const set = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) as Partial<CreateDebtDTO>;
  const clear = DEBT_FORM_OPTIONAL_FIELDS.filter((field) => next[field] === undefined);
  return { set, clear };
}

/** What a repayment that has not been saved yet would do to its debt. */
export interface RepaymentPreview {
  /** Owed now, before it. */
  remainingBefore: number;
  /** Owed once it is in — what the debt's own card will say afterwards. */
  remainingAfter: number;
  /** The part that meets interest; 0 between people. */
  interest: number;
  /** The part that comes off the debt. With `interest` it makes the amount, to the cent. */
  principal: number;
  /** It clears what is left. */
  settles: boolean;
  /** More than was left: the debt is settled, the rest is not part of it. */
  overpays: boolean;
}

/**
 * Plays a repayment into a debt without saving it, the way the debt will read
 * once it is saved: the same `computeDebtStatus` and the same loan walk, so the
 * check before saving and the card after it cannot disagree.
 */
export function previewRepayment(debt: DebtWithStatus, amount: number, date: Date, now: Date = new Date()): RepaymentPreview {
  const id = "__draft__";
  const draft: DebtPayment = { id, userId: debt.userId, debtId: debt.id, amount, date, createdAt: now };
  const after = computeDebtStatus(debt, [...debt.payments, draft], now);
  const split = isLoan(after) ? loanSplits(after, now)?.get(id) : undefined;
  const interest = split?.interest ?? 0;
  const remainingBefore = debt.remaining;
  return {
    remainingBefore,
    remainingAfter: after.remaining,
    interest,
    principal: split?.principal ?? round2(amount),
    settles: after.isSettled,
    overpays: round2(amount) > remainingBefore + 0.005,
  };
}
