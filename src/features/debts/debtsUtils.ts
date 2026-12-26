import type { TFunction } from "i18next";
import { addMonths, differenceInCalendarDays, differenceInCalendarMonths } from "date-fns";
import { firestoreToDate } from "../../shared/utils/dates";
import type { DebtForgiveness, CreateDebtDTO, Debt, DebtPayment, DebtPerson, DebtWithStatus } from "../../shared/types/IndexTypes";
import { textKey } from "../../shared/utils/cleanText";
import { round2 } from "../../shared/utils/rounding";

// What is still open, per loan and per person. Direction is stored, never derived from a sign: every figure here is a positive
// amount travelling in a named direction.

/** Pairs each debt with its repayments and works out what is left. */
export function computeDebtStatus(debt: Debt, allPayments: DebtPayment[], now: Date = new Date()): DebtWithStatus {
  const payments = allPayments
    .filter((p) => p.debtId === debt.id)
    .sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime());

  const paid = round2(payments.reduce((sum, p) => sum + Math.abs(p.amount), 0));
  // Clamped at zero: paying back more than was borrowed settles the loan, it does not turn it into a debt the other way. That
  // would be a new loan in the other direction, for the user to record.
  const handedBack = round2(Math.max(debt.amount - paid, 0));

  // "Borrowed less repaid" is right between two people and wrong once interest is charged: it falls faster than the debt does, and
  // reaches zero several payments before the lender does.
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
 * Everything grouped by the person it is with. "Νίκος" and "νίκος " are one person; the name that shows is the one from the
 * most recent loan — the user's latest spelling.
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

/** The debts the Planner should charge: what you owe and have not repaid. Money owed *to* you is not income until it arrives. */
export function plannableDebts(debts: DebtWithStatus[]): DebtWithStatus[] {
  return debts.filter((d) => d.direction === "owed_by_me" && !d.isSettled);
}

/** Money lent and not all back yet — what the plan counts as coming in, on the day it is due back. */
export function receivableDebts(debts: DebtWithStatus[]): DebtWithStatus[] {
  return debts.filter((d) => d.direction === "owed_to_me" && !d.isSettled);
}

/**
 * The order to throw spare money at, dearest first — the biggest balance is often not the expensive one. Only what is owed and
 * charged for: a debt with no rate has no interest to save.
 */
export function payoffOrder(debts: DebtWithStatus[]): DebtWithStatus[] {
  return plannableDebts(debts)
    .filter((debt) => currentRate(debt) > 0)
    // Rate first; between two at the same rate, the smaller balance, because it
    // is the one that can actually be cleared.
    .sort((a, b) => currentRate(b) - currentRate(a) || a.remaining - b.remaining || a.id.localeCompare(b.id));
}

// A loan is a debt whose balance grows: "handed over, less handed back" is right between two people and wrong with a bank. Early
// payments are mostly interest — €10,000 at 7% over five years carries €1,881 of it. Every function here returns undefined for a
// debt that is not a loan.

/**
 * Is this repaid on a schedule? The term decides it, not the rate: twelve άτοκες δόσεις carry no interest and are still a loan —
 * a fixed payment, a known end, and a plan that has to make room for it every month.
 */
export const isLoan = (debt: Pick<Debt, "termMonths">): boolean => (debt.termMonths ?? 0) > 0;

/** Does the rate move under the borrower, or is it the same for the whole term? */
export const isFloating = (debt: Pick<Debt, "rateType">): boolean => debt.rateType === "floating";

/**
 * The all-in annual rate in force today — index plus margin on a floating loan, the agreed rate on a fixed one. Read from the two
 * parts, not the stored `interestRate`, so a payment never comes from a stale index while the parts beside it say otherwise.
 */
export function currentRate(debt: Pick<Debt, "rateType" | "interestRate" | "baseRate" | "margin">): number {
  if (!isFloating(debt)) return debt.interestRate ?? 0;
  return round2(Math.max((debt.baseRate ?? 0) + (debt.margin ?? 0), 0));
}

/** The level payment that clears a loan over its term — the annuity formula. At 0% it is the principal split evenly. */
function exactInstalment(principal: number, annualRatePct: number, termMonths: number, interestFreeMonths = 0): number {
  if (!(principal > 0) || !(termMonths > 0)) return 0;

  const monthly = annualRatePct / 100 / 12;
  const free = Math.max(Math.min(interestFreeMonths, termMonths), 0);
  // Nothing is ever charged: the payment is simply the debt split evenly.
  if (monthly <= 0 || free >= termMonths) return principal / termMonths;

  // Covers an interest-free opening, then amortises what is left. After `free` payments the balance is `principal − free·P`, which
  // the annuity must clear over the remaining term — so P·(1 + free·k) = principal·k, k the annuity factor of the paying months.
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
 * Where a loan stands, from its actual repayments, not its schedule: a missed month raises the balance, an overpayment shortens
 * the loan. Interest accrues by the day (actual days over 365); a payment covers the interest accrued, then the principal. The
 * state and how each payment divided come from this one walk, so they cannot disagree.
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

    // Rounded so the two parts tie to the payment rather than each on its own. A payment smaller than the interest it met is all
    // interest, and the shortfall stays on the debt.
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
 * Each repayment on a loan, divided into interest and the part that came off the debt, keyed by payment. Undefined for money
 * between people, where there is no interest to divide out.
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

/** From the same payment-by-payment split, so "paid off" is the sum of the "off the debt" figures under each payment. */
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
 * How much of the debt is gone, 0–100 — not how much was handed over: on a bank loan those differ by the interest (six payments
 * of 198 on a 10.000 loan are 12% handed over and 8% repaid).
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
 * A receipt whose lines add up to `remaining` to the cent: what started the loan, less what was handed back, plus the interest
 * charged so far (inside the payments and run on since, unpaid), plus anything handed back beyond the whole, less what was let
 * go. That excess has its own line, on a bank loan too, so it is not read as interest.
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
 * Every loan with one person added up, one total per direction, never netted: that would hide both. Settled loans count: "how
 * much have I borrowed from them in all" includes the ones already paid off.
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

/** What is left to pay, month by month. `extra` is an overpayment on top of the instalment, all of it off the principal. */
export function loanPayoff(debt: DebtWithStatus, extra = 0, asOf: Date = new Date()): Payoff | undefined {
  const state = loanState(debt, asOf);
  if (!state || state.balance <= 0) return undefined;

  const monthly = currentRate(debt) / 100 / 12;
  // The exact annuity payment, not the rounded one on screen: two tenths of a cent a month short is enough to leave a balance
  // after the final payment and grow the schedule a sixty-first row.
  const payment = exactInstalment(debt.amount, currentRate(debt), debt.termMonths ?? 0, debt.interestFreeMonths ?? 0) + Math.max(extra, 0);
  // How many of the free months are still ahead. Past them the rate applies to
  // whatever is left, which is the whole point of the offer running out.
  const chargesFrom = addMonths(firestoreToDate(debt.date), Math.max(debt.interestFreeMonths ?? 0, 0));
  const freeLeft = Math.max(differenceInCalendarMonths(chargesFrom, asOf), 0);

  // The walk keeps full precision and only the reported figures are rounded: rounding the balance every month would leave a few
  // cents after the final payment, and a sixty-first row for them.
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
    // Rounded so that a row ties: the principal is the rounded payment less the rounded interest, not a third independent rounding.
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

  // The last payment carries the rounding, as a lender's does: sixty rows each rounded to the cent would leave the principal column
  // eleven cents short of the debt.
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

// When the rate moves. An index (Euribor, the ECB's) plus a fixed margin, re-read every one, three or six months. The bank keeps
// the end date and recalculates the payment on what is still owed over the months left — so the question is what the payment
// becomes if the index moves from here, not what the loan would have cost at another rate.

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
 * What a move of `deltaPoints` in the rate would do to this loan, from today. Points, not percent: 3.5% up one point is 4.5%, not
 * 3.535%. A negative delta is a cut; the rate is floored at zero.
 */
export function rateOutlook(debt: DebtWithStatus, deltaPoints: number, asOf: Date = new Date()): RateOutlook | undefined {
  const today = currentRate(debt);
  const shifted = Math.max(today + deltaPoints, 0);

  const now = repriceRemaining(debt, today, asOf);
  const then = repriceRemaining(debt, shifted, asOf);
  if (!now || !then) return undefined;

  // Differences between the rounded figures on screen, not more exact ones behind them: a reader who subtracts what is on screen
  // must not get a different answer.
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

/** The optional fields the loan form owns, so the ones an edit may remove. Not `notes`: the form has no field for it. */
// `accountId` among them: switching "money moved" off on a saved debt has to
// take the card off it, or its transaction is written again on the next sync.
export const DEBT_FORM_OPTIONAL_FIELDS = ["label", "dueDate", "interestRate", "termMonths", "interestFreeMonths", "rateType", "baseRate", "margin", "rateReviewedAt", "accountId"] as const;

type DebtFormOptionalField = (typeof DEBT_FORM_OPTIONAL_FIELDS)[number];

/**
 * What saving the loan form over an existing loan writes, and what it removes. A field the form leaves empty is one to clear:
 * the ordinary update drops undefined, so interest switched off would stay on the document and in every figure.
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
 * A repayment played into a debt without saving it, through the same `computeDebtStatus` and loan walk, so the check before
 * saving and the card after it cannot disagree.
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
