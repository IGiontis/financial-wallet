import { describe, it, expect } from "vitest";
import {
  personProgress,
  debtProgress,
  loanSplits,
  debtEdit,
  DEBT_FORM_OPTIONAL_FIELDS,
  computeDebtStatus,
  currentRate,
  debtTotals,
  debtsByPerson,
  isFloating,
  isLoan,
  loanPayoff,
  loanReceipt,
  loanState,
  monthlyInstalment,
  payoffSaving,
  plannableDebts,
  previewRepayment,
  rateOutlook,
} from "./debtsUtils";
import type { Debt, DebtPayment, DebtWithStatus } from "../../shared/types/IndexTypes";

const round2 = (n: number) => Math.round(n * 100) / 100;

const debt = (over: Partial<Debt> = {}): Debt =>
  ({
    id: `d${Math.random()}`,
    userId: "u1",
    person: "Αδερφός",
    direction: "owed_by_me",
    amount: 100,
    date: new Date(2026, 2, 4),
    createdAt: new Date(2026, 2, 4),
    updatedAt: new Date(2026, 2, 4),
    ...over,
  }) as Debt;

const repay = (debtId: string, amount: number, date: Date): DebtPayment =>
  ({ id: `p${Math.random()}`, userId: "u1", debtId, amount, date, createdAt: date }) as DebtPayment;

describe("computeDebtStatus", () => {
  it("counts repayments down to what is left", () => {
    const d = debt({ id: "d1", amount: 200 });
    const status = computeDebtStatus(d, [repay("d1", 60, new Date(2026, 3, 12)), repay("d1", 40, new Date(2026, 4, 3))]);

    expect(status.paid).toBe(100);
    expect(status.remaining).toBe(100);
    expect(status.isSettled).toBe(false);
  });

  it("settles at zero and never turns negative", () => {
    // Paying back more than was borrowed is not a debt the other way; that
    // would be a new loan, which the user can say for themselves.
    const status = computeDebtStatus(debt({ id: "d1", amount: 100 }), [repay("d1", 130, new Date(2026, 3, 1))]);

    expect(status.remaining).toBe(0);
    expect(status.isSettled).toBe(true);
  });

  it("ignores repayments belonging to another loan", () => {
    const status = computeDebtStatus(debt({ id: "d1", amount: 100 }), [repay("other", 50, new Date(2026, 3, 1))]);
    expect(status.remaining).toBe(100);
  });

  it("lists repayments newest first", () => {
    const status = computeDebtStatus(debt({ id: "d1", amount: 300 }), [repay("d1", 10, new Date(2026, 3, 1)), repay("d1", 20, new Date(2026, 5, 1))]);
    expect(status.payments.map((p) => p.amount)).toEqual([20, 10]);
  });
});

describe("debtsByPerson", () => {
  const withStatus = (d: Debt, payments: DebtPayment[] = []) => computeDebtStatus(d, payments);

  it("adds up both directions without netting them away", () => {
    // Owing someone €150 while they owe you €80 is two facts, not one €70 fact.
    const rows = [
      withStatus(debt({ id: "a", person: "Αδερφός", amount: 100 })),
      withStatus(debt({ id: "b", person: "Αδερφός", amount: 50 })),
      withStatus(debt({ id: "c", person: "Αδερφός", direction: "owed_to_me", amount: 80 })),
    ];

    const [brother] = debtsByPerson(rows);
    expect(brother).toMatchObject({ owedByMe: 150, owedToMe: 80, net: -70, openCount: 3 });
  });

  it("treats one person spelled two ways as one person", () => {
    const rows = [withStatus(debt({ person: "Νίκος" })), withStatus(debt({ person: " νίκος " }))];
    const people = debtsByPerson(rows);

    expect(people).toHaveLength(1);
    expect(people[0].owedByMe).toBe(200);
  });

  it("drops settled loans from the balance but keeps them on the record", () => {
    const rows = [
      withStatus(debt({ id: "a", amount: 100 }), [repay("a", 100, new Date(2026, 4, 1))]),
      withStatus(debt({ id: "b", amount: 60 })),
    ];

    const [person] = debtsByPerson(rows);
    expect(person.owedByMe).toBe(60);
    expect(person.openCount).toBe(1);
    expect(person.debts).toHaveLength(2);
  });

  it("puts people who still owe something above those settled up", () => {
    const settled = withStatus(debt({ id: "s", person: "Παλιός", amount: 100 }), [repay("s", 100, new Date(2026, 4, 1))]);
    const open = withStatus(debt({ id: "o", person: "Νέος", amount: 20 }));

    expect(debtsByPerson([settled, open]).map((p) => p.person)).toEqual(["Νέος", "Παλιός"]);
  });
});

describe("debtTotals", () => {
  it("reports the two sides separately", () => {
    const rows = [
      computeDebtStatus(debt({ id: "a", person: "Α", amount: 150 }), []),
      computeDebtStatus(debt({ id: "b", person: "Β", direction: "owed_to_me", amount: 80 }), []),
    ];

    expect(debtTotals(debtsByPerson(rows))).toEqual({ owedByMe: 150, owedToMe: 80, net: -70 });
  });

  it("is all zeroes with nothing on record", () => {
    expect(debtTotals([])).toEqual({ owedByMe: 0, owedToMe: 0, net: 0 });
  });
});

describe("plannableDebts", () => {
  it("takes what you owe and leaves what is owed to you", () => {
    // Money owed to you is not income until it arrives; a plan that spent it in
    // advance would be making the same promise as an unmade sale.
    const rows = [
      computeDebtStatus(debt({ id: "a", amount: 100 }), []),
      computeDebtStatus(debt({ id: "b", direction: "owed_to_me", amount: 80 }), []),
      computeDebtStatus(debt({ id: "c", amount: 50 }), [repay("c", 50, new Date(2026, 4, 1))]),
    ];

    expect(plannableDebts(rows).map((d) => d.id)).toEqual(["a"]);
  });
});

describe("debtsByPerson — the order the list is read in", () => {
  it("puts anyone still owing above anyone settled up", () => {
    // A settled person is history, and history belongs at the bottom however
    // large the sums involved were.
    const settled = computeDebtStatus(debt({ id: "s1", person: "Παλιός", amount: 5000 }), [repay("s1", 5000, new Date(2026, 3, 1))]);
    const open = computeDebtStatus(debt({ id: "o1", person: "Νέος", amount: 50 }), []);

    expect(debtsByPerson([settled, open]).map((p) => p.person)).toEqual(["Νέος", "Παλιός"]);
  });

  it("puts the largest position first among those still open", () => {
    const small = computeDebtStatus(debt({ id: "a", person: "Μικρός", amount: 100 }), []);
    const big = computeDebtStatus(debt({ id: "b", person: "Μεγάλος", amount: 900 }), []);

    expect(debtsByPerson([small, big]).map((p) => p.person)).toEqual(["Μεγάλος", "Μικρός"]);
  });

  it("falls back to the name when two positions are the same size", () => {
    // Without a last tie-break the order depends on the order they arrived in,
    // and the list reshuffles itself for no reason the reader can see.
    const anna = computeDebtStatus(debt({ id: "a", person: "Άννα", amount: 200 }), []);
    const basil = computeDebtStatus(debt({ id: "b", person: "Βασίλης", amount: 200 }), []);

    expect(debtsByPerson([basil, anna]).map((p) => p.person)).toEqual(["Άννα", "Βασίλης"]);
    expect(debtsByPerson([anna, basil]).map((p) => p.person)).toEqual(["Άννα", "Βασίλης"]);
  });
});

// ─── Loans ───────────────────────────────────────────────────────────────────
// These figures are claims about money that will actually be paid, so each one
// is checked against a second route: the instalment against the schedule it is
// supposed to clear, the schedule against the principal it is supposed to
// repay, and the saving against the two runs it is the difference of.

const NOW = new Date(2026, 8, 9); // 9 September 2026

const loan = (over: Partial<Debt> = {}, payments: DebtPayment[] = [], asOf?: Date): DebtWithStatus =>
  computeDebtStatus(
    debt({ id: "l1", person: "Τράπεζα", amount: 10000, interestRate: 7, termMonths: 60, date: new Date(2026, 8, 9), ...over }),
    payments,
    asOf,
  );

describe("monthlyInstalment", () => {
  it("is the annuity payment that clears the loan over its term", () => {
    // 10,000 at 7% over five years.
    expect(monthlyInstalment(10000, 7, 60)).toBe(198.01);
    expect(monthlyInstalment(250000, 3.4, 360)).toBe(1108.7);
  });

  it("splits the principal evenly when nothing is charged for it", () => {
    // The limit of the formula as the rate goes to zero, and the case that
    // would otherwise divide by zero.
    expect(monthlyInstalment(1200, 0, 12)).toBe(100);
    expect(monthlyInstalment(1200, 0, 5)).toBe(240);
  });

  it("has nothing to work out without a principal or a term", () => {
    expect(monthlyInstalment(0, 7, 60)).toBe(0);
    expect(monthlyInstalment(10000, 7, 0)).toBe(0);
    expect(monthlyInstalment(-500, 7, 60)).toBe(0);
  });

  it("costs more per month the shorter the term, and more the higher the rate", () => {
    expect(monthlyInstalment(10000, 7, 36)).toBeGreaterThan(monthlyInstalment(10000, 7, 60));
    expect(monthlyInstalment(10000, 12, 60)).toBeGreaterThan(monthlyInstalment(10000, 7, 60));
  });
});

describe("a loan is a debt that costs money", () => {
  it("is a loan when it is repaid on a schedule, rate or no rate", () => {
    // The term decides it. Twelve άτοκες δόσεις charge nothing and are still a
    // fixed payment with a known end, which is what the rest of the app needs.
    expect(isLoan({ termMonths: 60 })).toBe(true);
    expect(isLoan({ termMonths: 12 })).toBe(true);
    expect(isLoan({ termMonths: undefined })).toBe(false);
    expect(isLoan({ termMonths: 0 })).toBe(false);
  });

  it("leaves money lent between people exactly as it was", () => {
    // The whole register was built for this case, and none of it may change.
    const iou = computeDebtStatus(debt({ id: "d1", amount: 200 }), [repay("d1", 50, new Date(2026, 8, 20))]);

    expect(iou.remaining).toBe(150);
    expect(loanState(iou, NOW)).toBeUndefined();
    expect(loanPayoff(iou, 0, NOW)).toBeUndefined();
    expect(payoffSaving(iou, 100, NOW)).toBeUndefined();
  });
});

describe("loanPayoff — the schedule that clears it", () => {
  it("clears the loan in exactly its term when the instalment is paid", () => {
    const payoff = loanPayoff(loan(), 0, NOW)!;

    expect(payoff.months).toBe(60);
    expect(payoff.schedule[payoff.schedule.length - 1].balance).toBe(0);
  });

  it("repays the principal and nothing more, whatever the split", () => {
    // The reconciliation: every euro of every payment is either interest or
    // principal, and the principal adds up to what was borrowed.
    const payoff = loanPayoff(loan(), 0, NOW)!;
    const principal = payoff.schedule.reduce((sum, row) => sum + row.principal, 0);
    const interest = payoff.schedule.reduce((sum, row) => sum + row.interest, 0);
    const paid = payoff.schedule.reduce((sum, row) => sum + row.payment, 0);

    expect(principal).toBeCloseTo(10000, 1);
    expect(paid).toBeCloseTo(principal + interest, 1);
    expect(interest).toBeCloseTo(payoff.interestToCome, 1);
    // Every row ties on its own, so adding up the columns of the table on
    // screen gives the totals under it.
    for (const row of payoff.schedule) expect(round2(row.interest + row.principal), `row ${row.number}`).toBe(row.payment);
    // The whole point: it costs more than it lent.
    expect(paid).toBeGreaterThan(10000);
    expect(interest).toBeCloseTo(1880, -1);
  });

  it("charges interest first, so the early payments barely touch the debt", () => {
    const payoff = loanPayoff(loan(), 0, NOW)!;
    const first = payoff.schedule[0];
    const last = payoff.schedule[payoff.schedule.length - 1];

    expect(first.interest).toBeCloseTo(58.33, 1); // 10,000 at 7% for a month
    expect(first.principal).toBeLessThan(first.payment / 2 + 60);
    // By the end it is almost all principal — the shape of every amortised loan.
    expect(last.principal).toBeGreaterThan(last.interest * 20);
  });

  it("never claims to finish a loan the payment cannot clear", () => {
    // A payment smaller than the interest leaves the balance growing for ever;
    // reporting a finish date for it would be a lie.
    const hopeless = loan({ amount: 10000, interestRate: 60, termMonths: 600 });
    expect(loanPayoff(hopeless, 0, NOW)).toBeUndefined();
  });
});

describe("payoffSaving — what an extra payment buys", () => {
  it("takes months off the end and interest off the total", () => {
    const saving = payoffSaving(loan(), 100, NOW)!;

    expect(saving.monthsSaved).toBeGreaterThan(20);
    expect(saving.interestSaved).toBeGreaterThan(600);
    expect(saving.finishDate.getTime()).toBeLessThan(loanPayoff(loan(), 0, NOW)!.finishDate.getTime());
  });

  it("saves nothing when nothing extra is paid", () => {
    const saving = payoffSaving(loan(), 0, NOW)!;

    expect(saving.monthsSaved).toBe(0);
    expect(saving.interestSaved).toBe(0);
  });

  it("never gets slower by paying more", () => {
    // Monotonic, or the calculator is telling someone that paying more costs
    // them time.
    let previous = loanPayoff(loan(), 0, NOW)!.months;
    for (const extra of [50, 100, 200, 500]) {
      const months = loanPayoff(loan(), extra, NOW)!.months;
      expect(months, `extra ${extra}`).toBeLessThanOrEqual(previous);
      previous = months;
    }
  });

  it("agrees with the difference between the two runs it compares", () => {
    const base = loanPayoff(loan(), 0, NOW)!;
    const faster = loanPayoff(loan(), 150, NOW)!;
    const saving = payoffSaving(loan(), 150, NOW)!;

    expect(saving.monthsSaved).toBe(base.months - faster.months);
    expect(saving.interestSaved).toBeCloseTo(base.interestToCome - faster.interestToCome, 2);
  });
});

describe("loanState — where a loan actually stands", () => {
  it("grows the balance while nothing is paid", () => {
    // Six months of silence on a 7% loan: the debt is larger than it was.
    const state = loanState(loan(), new Date(2027, 2, 9))!;

    expect(state.balance).toBeGreaterThan(10000);
    expect(state.interestPaid).toBeGreaterThan(300);
    expect(state.principalPaid).toBe(0);
  });

  it("splits each payment into the interest it met and the debt it cleared", () => {
    const withPayment = loan({}, [repay("l1", 198.01, new Date(2026, 9, 9))]);
    const state = loanState(withPayment, new Date(2026, 9, 9))!;

    // A month of interest on 10,000 at 7%, and the rest off the principal.
    expect(state.interestPaid).toBeCloseTo(57.53, 0); // 30 days, actual/365
    expect(state.balance).toBeLessThan(10000);
    expect(state.balance).toBeGreaterThan(9800);
    expect(round2(state.principalPaid + (10000 - state.balance) * 0)).toBeCloseTo(198.01, 1);
  });

  it("reports the contractual payment, not a guess at one", () => {
    expect(loanState(loan(), NOW)!.instalment).toBe(198.01);
  });

  it("never reports a debt below zero once it is overpaid", () => {
    const cleared = loan({}, [repay("l1", 20000, new Date(2026, 9, 9))]);
    expect(loanState(cleared, new Date(2027, 0, 1))!.balance).toBe(0);
  });
});

describe("a loan's balance is what is owed, not what is left of the principal", () => {
  it("owes more than the difference between borrowed and repaid", () => {
    // Twelve months of an amortised loan: the payments went mostly on interest,
    // so the debt is higher than "10,000 less what was handed over" suggests.
    const payments = Array.from({ length: 12 }, (_, i) => repay("l1", 198.01, new Date(2026, 9 + i, 9)));
    const status = computeDebtStatus(
      debt({ id: "l1", amount: 10000, interestRate: 7, termMonths: 60, date: new Date(2026, 8, 9) }),
      payments,
      new Date(2027, 8, 9),
    );

    expect(status.paid).toBeCloseTo(2376.12, 2);
    // What the old arithmetic would have said, and what is actually owed.
    expect(round2(10000 - status.paid)).toBeCloseTo(7623.88, 2);
    expect(status.remaining).toBeGreaterThan(8200);
    expect(status.remaining).toBeLessThan(8350);
  });

  it("grows while nothing is paid, because that is what interest does", () => {
    const untouched = debt({ id: "l2", amount: 5000, interestRate: 12, termMonths: 36, date: new Date(2026, 0, 1) });

    const atStart = computeDebtStatus(untouched, [], new Date(2026, 0, 1)).remaining;
    const aYearOn = computeDebtStatus(untouched, [], new Date(2027, 0, 1)).remaining;

    expect(atStart).toBe(5000);
    expect(aYearOn).toBeGreaterThan(5550); // roughly a year of 12%
    expect(aYearOn).toBeLessThan(5650);
  });

  it("leaves an interest-free debt exactly where it was", () => {
    const iou = computeDebtStatus(debt({ id: "d9", amount: 300 }), [repay("d9", 100, new Date(2026, 8, 20))], new Date(2028, 0, 1));

    expect(iou.remaining).toBe(200);
    expect(iou.isSettled).toBe(false);
  });

  it("settles when the balance reaches zero, interest included", () => {
    const settled = computeDebtStatus(
      debt({ id: "l3", amount: 1000, interestRate: 10, termMonths: 12, date: new Date(2026, 0, 1) }),
      [repay("l3", 1100, new Date(2026, 6, 1))],
      new Date(2026, 8, 1),
    );

    expect(settled.remaining).toBe(0);
    expect(settled.isSettled).toBe(true);
  });
});

// ─── Interest-free instalments ───────────────────────────────────────────────
// The shop's twelve payments, and the card offer that runs out. Both are a
// stretch at the start that costs nothing, and a rate that applies to whatever
// is still owed afterwards.

describe("άτοκες δόσεις — nothing charged, at least to begin with", () => {
  it("splits the debt evenly when the whole term is free", () => {
    // Twelve interest-free instalments on a €1,200 phone.
    expect(monthlyInstalment(1200, 0, 12, 12)).toBe(100);
    expect(monthlyInstalment(1200, 18.9, 12, 12)).toBe(100);
    // A rate that never gets to apply changes nothing.
    expect(monthlyInstalment(1200, 18.9, 12, 24)).toBe(100);
  });

  it("charges less per month the longer the free stretch runs", () => {
    const none = monthlyInstalment(10000, 7, 60, 0);
    const year = monthlyInstalment(10000, 7, 60, 12);
    const half = monthlyInstalment(10000, 7, 60, 30);

    expect(none).toBe(198.01);
    expect(year).toBeLessThan(none);
    expect(half).toBeLessThan(year);
    // And never below the interest-free floor of principal ÷ term.
    expect(half).toBeGreaterThanOrEqual(10000 / 60);
  });

  it("still clears the loan in exactly its term", () => {
    // The point of the formula: an opening that charges nothing must not leave
    // a tail of payments at the end.
    const promo = loan({ interestFreeMonths: 12 });
    const payoff = loanPayoff(promo, 0, NOW)!;

    expect(payoff.months).toBe(60);
    expect(payoff.schedule[payoff.schedule.length - 1].balance).toBe(0);
    expect(payoff.schedule.reduce((sum, row) => sum + row.principal, 0)).toBeCloseTo(10000, 1);
  });

  it("charges nothing at all until the offer runs out", () => {
    const promo = loan({ interestFreeMonths: 12 });
    const payoff = loanPayoff(promo, 0, NOW)!;

    for (const row of payoff.schedule.slice(0, 12)) expect(row.interest, `payment ${row.number}`).toBe(0);
    expect(payoff.schedule[12].interest).toBeGreaterThan(0);
    // Every euro of the opening payments comes straight off the debt.
    expect(payoff.schedule[0].principal).toBe(payoff.schedule[0].payment);
  });

  it("costs less in total than the same loan charged from day one", () => {
    const plain = loanPayoff(loan(), 0, NOW)!;
    const promo = loanPayoff(loan({ interestFreeMonths: 12 }), 0, NOW)!;
    const free = loanPayoff(loan({ interestFreeMonths: 60 }), 0, NOW)!;

    expect(promo.interestToCome).toBeLessThan(plain.interestToCome);
    expect(free.interestToCome).toBe(0);
  });

  it("leaves the balance alone while the offer lasts, then starts charging", () => {
    // Nothing paid and nothing charged for a year; the debt has not moved.
    const promo = loan({ interestFreeMonths: 12, date: new Date(2026, 8, 9) });

    expect(loanState(promo, new Date(2027, 2, 9))!.balance).toBe(10000);
    expect(loanState(promo, new Date(2027, 8, 9))!.balance).toBe(10000);
    // Six months past the offer, it has.
    expect(loanState(promo, new Date(2028, 2, 9))!.balance).toBeGreaterThan(10300);
  });

  it("takes a plain interest-free plan without a rate at all", () => {
    const phone = computeDebtStatus(
      debt({ id: "p1", amount: 1200, termMonths: 12, date: new Date(2026, 8, 9) }),
      [repay("p1", 100, new Date(2026, 9, 9))],
      new Date(2027, 2, 9),
    );

    expect(loanState(phone, new Date(2027, 2, 9))!.instalment).toBe(100);
    expect(loanState(phone, new Date(2027, 2, 9))!.interestPaid).toBe(0);
    expect(phone.remaining).toBe(1100);
  });
});

// ─── A rate that moves ───────────────────────────────────────────────────────
//
// Most mortgages here are floating: an index — Euribor, or the ECB's own — plus
// a margin the bank sets once. The margin is theirs for keeps; the index is not,
// and every figure worked out from their sum is a photograph of today rather
// than a fact about the loan. These check that the photograph is at least
// honestly taken, and that the screen can say what a move would cost.

/** €200,000 over 25 years at 2.30% Euribor + 1.20% — an ordinary Greek mortgage. */
const mortgage = (over: Partial<Debt> = {}, payments: DebtPayment[] = []): DebtWithStatus =>
  computeDebtStatus(
    debt({ id: "m1", person: "Τράπεζα", amount: 200000, rateType: "floating", baseRate: 2.3, margin: 1.2, interestRate: 3.5, termMonths: 300, date: NOW, ...over }),
    payments,
  );

describe("currentRate — which number the loan is actually charged at", () => {
  it("reads a fixed loan's own rate, and nothing at all off one without", () => {
    expect(currentRate(debt({ interestRate: 7 }))).toBe(7);
    expect(currentRate(debt())).toBe(0);
    expect(isFloating(debt({ interestRate: 7 }))).toBe(false);
  });

  it("adds the index to the margin on a floating one", () => {
    expect(currentRate(debt({ rateType: "floating", baseRate: 2.3, margin: 1.2 }))).toBe(3.5);
    expect(isFloating(debt({ rateType: "floating" }))).toBe(true);
  });

  it("believes the parts over a stored rate that has drifted from them", () => {
    // `interestRate` is written as the sum of the two, and the index can be
    // updated on its own. If a write ever half-lands, the payment on screen must
    // follow the parts the screen is showing beside it, not a stale total.
    const drifted = debt({ rateType: "floating", baseRate: 2.3, margin: 1.2, interestRate: 99 });
    expect(currentRate(drifted)).toBe(3.5);
  });

  it("copes with half a rate, and never charges a negative one", () => {
    expect(currentRate(debt({ rateType: "floating", margin: 1.2 }))).toBe(1.2);
    expect(currentRate(debt({ rateType: "floating", baseRate: 2.3 }))).toBe(2.3);
    expect(currentRate(debt({ rateType: "floating" }))).toBe(0);
    // A negative index below the margin has happened; a bank charging less than
    // nothing has not.
    expect(currentRate(debt({ rateType: "floating", baseRate: -2, margin: 1.2 }))).toBe(0);
  });
});

describe("a floating loan is exactly the fixed one at the same all-in rate", () => {
  // The whole model was routed through `currentRate`. This is the check that it
  // changed nothing for the loans already recorded, and that a floating loan is
  // not a second set of arithmetic that could drift from the first.
  const paid = [repay("m1", 1001.25, new Date(2026, 9, 9)), repay("m1", 1001.25, new Date(2026, 10, 9))];
  const floating = mortgage({}, paid);
  const fixed = computeDebtStatus(debt({ id: "m1", person: "Τράπεζα", amount: 200000, interestRate: 3.5, termMonths: 300, date: NOW }), paid);
  const asOf = new Date(2026, 11, 9);

  it("charges the same instalment", () => {
    expect(loanState(floating, asOf)!.instalment).toBe(loanState(fixed, asOf)!.instalment);
    expect(loanState(floating, asOf)!.instalment).toBe(1001.25);
  });

  it("stands at the same balance after the same payments", () => {
    expect(loanState(floating, asOf)!.balance).toBe(loanState(fixed, asOf)!.balance);
    expect(loanState(floating, asOf)!.interestPaid).toBe(loanState(fixed, asOf)!.interestPaid);
  });

  it("finishes on the same day, having paid the same interest", () => {
    const a = loanPayoff(floating, 0, asOf)!;
    const b = loanPayoff(fixed, 0, asOf)!;
    expect(a.months).toBe(b.months);
    expect(a.interestToCome).toBe(b.interestToCome);
    expect(a.finishDate.getTime()).toBe(b.finishDate.getTime());
  });

  it("moves when the index moves, and the margin stays put", () => {
    // The same loan after a reset: Euribor up 0.7, margin untouched.
    expect(currentRate(mortgage({ baseRate: 3 }))).toBe(4.2);
    expect(loanState(mortgage({ baseRate: 3 }), NOW)!.instalment).toBeGreaterThan(1001.25);
    expect(loanState(mortgage({ baseRate: 1.3 }), NOW)!.instalment).toBe(897.23);
  });
});

describe("rateOutlook — what a move would cost", () => {
  it("says nothing has changed when nothing has moved", () => {
    const flat = rateOutlook(mortgage(), 0, NOW)!;

    expect(flat.rate).toBe(3.5);
    expect(flat.instalmentDelta).toBe(0);
    expect(flat.interestDelta).toBe(0);
    // Repricing at the rate in force, on a loan not yet paid into, must
    // reproduce the contractual payment. If it did not, every comparison below
    // would be measured from the wrong place.
    expect(flat.instalment).toBe(1001.25);
    expect(flat.monthsLeft).toBe(300);
  });

  it("puts a point on the index at about a tenth on the payment", () => {
    const up = rateOutlook(mortgage(), 1, NOW)!;

    expect(up.rate).toBe(4.5);
    expect(up.instalment).toBe(1111.66);
    expect(up.instalmentDelta).toBe(110.41);
    // The thing worth knowing, and the thing nobody guesses right: one point on
    // the rate is eleven percent on the payment, not one percent.
    expect(up.instalmentDelta / up.instalment).toBeGreaterThan(0.08);
    expect(up.instalmentDelta / up.instalment).toBeLessThan(0.13);
  });

  it("adds up the extra interest the same two ways", () => {
    const flat = rateOutlook(mortgage(), 0, NOW)!;
    const up = rateOutlook(mortgage(), 1, NOW)!;

    expect(flat.interestToCome).toBe(100374.14);
    expect(up.interestToCome).toBe(133499.49);
    // Route one: the difference between the two totals. Route two: the extra
    // payment, every month, for the months that are left. Separate roundings, so
    // they tie to the cent rather than exactly.
    expect(up.interestDelta).toBe(33125.35);
    // Exactly, not nearly: the reported difference is the difference between the
    // two totals, so a reader subtracting the column gets the same number.
    expect(round2(up.interestToCome - flat.interestToCome)).toBe(up.interestDelta);
    // The payment route lands within a few euros of it and not on it, because a
    // payment rounded to the cent is up to half a cent out three hundred times.
    expect(Math.abs(up.instalmentDelta * up.monthsLeft - up.interestDelta)).toBeLessThan(3);
  });

  it("keeps the end date and changes the payment, which is what a bank does", () => {
    // A floating loan is repriced, not restarted. Every scenario clears on the
    // same day; only the monthly cost moves.
    const months = [-1, 0, 0.5, 1, 2, 5].map((move) => rateOutlook(mortgage(), move, NOW)!.monthsLeft);
    expect(new Set(months)).toEqual(new Set([300]));
  });

  it("costs less when the index falls", () => {
    const down = rateOutlook(mortgage(), -1, NOW)!;

    expect(down.rate).toBe(2.5);
    expect(down.instalment).toBe(897.23);
    expect(down.instalmentDelta).toBeLessThan(0);
    expect(down.interestDelta).toBeLessThan(0);
    expect(down.interestToCome).toBeLessThan(100374.14);
  });

  it("floors the rate at zero rather than paying you to borrow", () => {
    const gift = rateOutlook(mortgage(), -10, NOW)!;

    expect(gift.rate).toBe(0);
    // Nothing charged: the payment is simply the debt split over what is left.
    expect(gift.instalment).toBe(666.67);
    expect(gift.interestToCome).toBe(0);
  });

  it("still honours the άτοκες δόσεις that have not run out", () => {
    const promo = loan({ interestFreeMonths: 12, rateType: "floating", baseRate: 5, margin: 2, interestRate: 7 });

    expect(rateOutlook(promo, 0, NOW)!.instalment).toBe(186.01);
    expect(rateOutlook(promo, 1, NOW)!.instalment).toBe(188.81);
    expect(rateOutlook(promo, 1, NOW)!.instalmentDelta).toBe(2.8);
    expect(rateOutlook(promo, 1, NOW)!.interestToCome).toBe(1328.9);
  });

  it("has nothing to say about a debt that is not a loan, or one already settled", () => {
    expect(rateOutlook(computeDebtStatus(debt({ id: "iou", amount: 400 }), []), 1, NOW)).toBeUndefined();
    expect(rateOutlook(mortgage({}, [repay("m1", 200500, new Date(2026, 8, 10))]), 1, new Date(2026, 8, 11))).toBeUndefined();
  });

  it("does not call a loan finished while a day of interest is still on it", () => {
    // Handing back exactly what was borrowed leaves the day it was out for, so
    // the loan is repriced over the month that is left rather than closed. It is
    // a small thing and it is the right one: the bank would send that bill.
    const almost = mortgage({}, [repay("m1", 200000, new Date(2026, 8, 10))]);
    const left = rateOutlook(almost, 1, new Date(2026, 8, 11))!;

    expect(left.monthsLeft).toBe(1);
    expect(left.instalment).toBeGreaterThan(19);
    expect(left.instalment).toBeLessThan(20);
  });

  it("measures from where the loan is, not from where it started", () => {
    // Two years of payments in. The comparison is made on the balance that is
    // left over the months that are left, so a rise costs less in total than the
    // same rise on day one: there is less loan left to charge it on.
    const paid = Array.from({ length: 24 }, (_, i) => repay("m1", 1001.25, new Date(2026, 9 + i, 9)));
    const twoYearsIn = mortgage({}, paid);
    const later = new Date(2028, 8, 9);

    const up = rateOutlook(twoYearsIn, 1, later)!;
    const fresh = rateOutlook(mortgage(), 1, NOW)!;

    expect(up.monthsLeft).toBeLessThan(300);
    expect(up.interestDelta).toBeGreaterThan(0);
    expect(up.interestDelta).toBeLessThan(fresh.interestDelta);
    // And the baseline it measures from is still the payment being made: two
    // years of paying exactly the instalment leaves the loan on schedule. Not to
    // the cent — interest is charged by the day here and the annuity assumes
    // twelve equal months — but the two agree inside a couple of euros, which is
    // the check that the daily walk and the schedule are describing one loan.
    const onSchedule = rateOutlook(twoYearsIn, 0, later)!.instalment;
    expect(Math.abs(onSchedule - 1001.25)).toBeLessThan(3);
  });
});

// ─── Correcting a loan ───────────────────────────────────────────────────────
//
// What matters is what an edit takes away. The ordinary update skips anything
// undefined, which is right for a partial change and wrong for a corrected
// form: a loan typed with 7% interest by mistake and then corrected to a plain
// IOU would keep its 7% on the document, and with it an instalment, an interest
// bill and a finish date for money a friend lent you.

describe("debtEdit", () => {
  const loan = {
    person: "Bank",
    direction: "owed_by_me" as const,
    label: "Car",
    amount: 10000,
    date: new Date(2026, 0, 10),
    dueDate: new Date(2031, 0, 10),
    interestRate: 7,
    termMonths: 60,
    interestFreeMonths: 3,
    // Through the main account: money moved.
    accountId: "",
  };

  it("writes every field the form filled in", () => {
    const { set, clear } = debtEdit(loan);

    expect(set).toEqual(loan);
    expect(clear).toEqual(["rateType", "baseRate", "margin", "rateReviewedAt"]);
  });

  it("clears the whole loan when the interest is switched off", () => {
    // The mistake this exists for: corrected to money between two people.
    const { set, clear } = debtEdit({ person: "Nikos", direction: "owed_by_me", amount: 200, date: new Date(2026, 0, 10) });

    expect(clear).toEqual(expect.arrayContaining(["interestRate", "termMonths", "interestFreeMonths", "rateType", "baseRate", "margin", "rateReviewedAt"]));
    expect(set).not.toHaveProperty("interestRate");
    expect(set).not.toHaveProperty("termMonths");
  });

  it("takes the card off when no money moved, so its transaction goes too", () => {
    const { set, clear } = debtEdit({ ...loan, accountId: undefined });

    expect(clear).toContain("accountId");
    expect(set).not.toHaveProperty("accountId");
    // And keeps it — the main account, "" — when money did move.
    expect(debtEdit(loan).set).toHaveProperty("accountId", "");
  });

  it("clears a label or a due date that was emptied", () => {
    const { clear } = debtEdit({ ...loan, label: undefined, dueDate: undefined });

    expect(clear).toContain("label");
    expect(clear).toContain("dueDate");
  });

  it("never touches a field the form does not show", () => {
    // Notes have no field on the form, so no edit can have meant to remove them.
    expect(DEBT_FORM_OPTIONAL_FIELDS).not.toContain("notes");
    expect(debtEdit({ person: "Nikos", direction: "owed_by_me", amount: 200, date: new Date(2026, 0, 10) }).clear).not.toContain("notes");
  });

  it("never clears what it is also writing", () => {
    const { set, clear } = debtEdit({ ...loan, rateType: "floating", baseRate: 2.4, margin: 1.2, rateReviewedAt: new Date(2026, 5, 1) });

    expect(clear.filter((field) => field in set)).toEqual([]);
    expect(clear).toEqual([]);
  });
});

// ─── How each repayment divided ─────────────────────────────────────────────
//
// The loan sheet shows every payment as "off the debt" and "interest". Those
// two figures come from the same walk as the balance on top of the sheet, so
// they are checked against it rather than against themselves.

describe("loanSplits", () => {
  const start = new Date(2026, 0, 10);
  const car = (payments: DebtPayment[]) =>
    computeDebtStatus(
      { id: "car", userId: "u1", person: "Bank", direction: "owed_by_me", amount: 6000, date: start, interestRate: 7, termMonths: 36, createdAt: start, updatedAt: start } as Debt,
      payments,
      new Date(2026, 8, 10),
    );
  const monthly = Array.from({ length: 8 }, (_, k) => ({ id: "p" + (k + 1), userId: "u1", debtId: "car", amount: 185.26, date: new Date(2026, k + 1, 10), createdAt: new Date(2026, k + 1, 10) }) as DebtPayment);

  it("divides each payment into two parts that add up to it, to the cent", () => {
    const splits = loanSplits(car(monthly), new Date(2026, 8, 10))!;

    expect(splits.size).toBe(8);
    for (const split of splits.values()) expect(Math.round((split.interest + split.principal) * 100)).toBe(18526);
  });

  it("charges the first payment for the days since the money was lent", () => {
    // 10 January to 10 February is 31 days: 6000 × 7% ÷ 365 × 31, worked by hand.
    expect(Math.round(6000 * 0.07 / 365 * 31 * 100) / 100).toBe(35.67);
    expect(loanSplits(car(monthly), new Date(2026, 8, 10))!.get("p1")!.interest).toBe(35.67);
  });

  it("agrees with the balance on top of the sheet", () => {
    // On the day of the last payment nothing has built up since, so the last
    // row's balance is what the sheet says is left, and the interest column
    // adds up to the interest so far.
    const asOf = new Date(2026, 8, 10);
    const debt = car(monthly);
    const splits = [...loanSplits(debt, asOf)!.values()];
    const state = loanState(debt, asOf)!;

    expect(splits[splits.length - 1].balance).toBe(state.balance);
    expect(splits.reduce((sum, s) => sum + s.interest, 0)).toBeCloseTo(state.interestPaid, 1);
    // Second route: what was lent, less everything that came off the debt.
    expect(6000 - splits.reduce((sum, s) => sum + s.principal, 0)).toBeCloseTo(state.balance, 1);
  });

  it("takes less interest each month as the debt comes down", () => {
    const interest = [...loanSplits(car(monthly), new Date(2026, 8, 10))!.values()].map((s) => s.interest);
    // February is a short month, so compare the months that share a length.
    expect(interest[2]).toBeGreaterThan(interest[4]);
    expect(interest[4]).toBeGreaterThan(interest[6]);
  });

  it("puts nothing to interest inside the free months", () => {
    const free = computeDebtStatus(
      { id: "tv", userId: "u1", person: "Shop", direction: "owed_by_me", amount: 1200, date: start, interestRate: 9, termMonths: 12, interestFreeMonths: 3, createdAt: start, updatedAt: start } as Debt,
      [{ id: "t1", userId: "u1", debtId: "tv", amount: 100, date: new Date(2026, 1, 10), createdAt: new Date(2026, 1, 10) } as DebtPayment],
      new Date(2026, 1, 10),
    );

    expect(loanSplits(free, new Date(2026, 1, 10))!.get("t1")).toEqual({ interest: 0, principal: 100, balance: 1100 });
  });

  it("counts a payment too small for the interest as interest only", () => {
    const short = car([{ id: "s1", userId: "u1", debtId: "car", amount: 10, date: new Date(2026, 1, 10), createdAt: new Date(2026, 1, 10) } as DebtPayment]);
    const split = loanSplits(short, new Date(2026, 1, 10))!.get("s1")!;

    expect(split).toMatchObject({ interest: 10, principal: 0 });
    // The rest of the interest stays on the debt: it went up, not down.
    expect(split.balance).toBeGreaterThan(6000);
  });

  it("has nothing to divide on money between people", () => {
    const iou = computeDebtStatus({ id: "i", userId: "u1", person: "Nikos", direction: "owed_by_me", amount: 500, date: start, createdAt: start, updatedAt: start } as Debt, []);
    expect(loanSplits(iou)).toBeUndefined();
  });
});

describe("debtProgress", () => {
  const start = new Date(2026, 0, 10);
  const pay = (id: string, amount: number, date: Date) => ({ id, userId: "u1", debtId: "d", amount, date, createdAt: date }) as DebtPayment;

  it("between people, what was handed back all came off the debt", () => {
    const iou = computeDebtStatus({ id: "d", userId: "u1", person: "N", direction: "owed_by_me", amount: 500, date: start, createdAt: start, updatedAt: start } as Debt, [pay("a", 120, new Date(2026, 3, 10)), pay("b", 80, new Date(2026, 4, 2))]);

    expect(debtProgress(iou)).toEqual({ started: 500, handedBack: 200, principal: 200, interest: 0, remaining: 300 });
  });

  it("on a loan, splits what was handed back into debt and interest, adding up to it", () => {
    const payments = Array.from({ length: 8 }, (_, k) => pay("p" + k, 185.26, new Date(2026, k + 1, 10)));
    const asOf = new Date(2026, 8, 10);
    const loan = computeDebtStatus({ id: "d", userId: "u1", person: "B", direction: "owed_by_me", amount: 6000, date: start, interestRate: 7, termMonths: 36, createdAt: start, updatedAt: start } as Debt, payments, asOf);
    const progress = debtProgress(loan, asOf);

    // Second route: 8 × 185,26 handed over.
    expect(progress.handedBack).toBeCloseTo(1482.08, 2);
    expect(progress.principal + progress.interest).toBeCloseTo(1482.08, 1);
    // On the day of the last payment, what came off the debt plus what is left is what was borrowed.
    expect(progress.principal + progress.remaining).toBeCloseTo(6000, 1);
  });

  it("never counts more off the debt than was borrowed", () => {
    const over = computeDebtStatus({ id: "d", userId: "u1", person: "N", direction: "owed_to_me", amount: 100, date: start, createdAt: start, updatedAt: start } as Debt, [pay("a", 130, new Date(2026, 1, 1))]);

    expect(debtProgress(over)).toMatchObject({ principal: 100, remaining: 0 });
  });
});

describe("personProgress", () => {
  const start = new Date(2026, 0, 10);
  const debt = (id: string, amount: number, direction: "owed_by_me" | "owed_to_me", paid: number[]) =>
    computeDebtStatus(
      { id, userId: "u1", person: "Ethniki", direction, amount, date: start, createdAt: start, updatedAt: start } as Debt,
      paid.map((a, k) => ({ id: id + k, userId: "u1", debtId: id, amount: a, date: new Date(2026, 1 + k, 1), createdAt: start }) as DebtPayment),
    );

  it("adds every loan with the person together, settled ones included", () => {
    const [total] = personProgress([debt("a", 1000, "owed_by_me", [200]), debt("b", 500, "owed_by_me", [500]), debt("c", 300, "owed_by_me", [])]);

    // Second route, by hand: 1000 + 500 + 300 borrowed, 200 + 500 back, 800 + 0 + 300 left.
    expect(total.count).toBe(3);
    expect(total.progress).toMatchObject({ started: 1800, principal: 700, remaining: 1100 });
    expect(total.progress.principal + total.progress.remaining).toBe(total.progress.started);
  });

  it("keeps the two directions apart, owed first", () => {
    const totals = personProgress([debt("a", 100, "owed_to_me", [40]), debt("b", 250, "owed_by_me", [50])]);

    expect(totals.map((t) => [t.direction, t.progress.started, t.progress.remaining])).toEqual([
      ["owed_by_me", 250, 200],
      ["owed_to_me", 100, 60],
    ]);
  });
});

describe("previewRepayment", () => {
  const now = new Date(2026, 5, 15);

  it("between people: takes the payment off what is left, and says when it clears it", () => {
    const d = computeDebtStatus(debt({ id: "p1", amount: 300 }), [repay("p1", 100, new Date(2026, 4, 1))], now);

    const part = previewRepayment(d, 50, now, now);
    expect(part).toMatchObject({ remainingBefore: 200, remainingAfter: 150, interest: 0, principal: 50, settles: false, overpays: false });

    const rest = previewRepayment(d, 200, now, now);
    expect(rest).toMatchObject({ remainingAfter: 0, settles: true, overpays: false });

    const over = previewRepayment(d, 250, now, now);
    expect(over).toMatchObject({ remainingAfter: 0, settles: true, overpays: true });
  });

  it("on a loan paid today: interest and principal make the payment, and the balance falls by exactly the payment", () => {
    const d = computeDebtStatus(debt({ id: "l1", amount: 6000, date: new Date(2026, 0, 10), interestRate: 7, termMonths: 36 }), [repay("l1", 185.26, new Date(2026, 1, 10))], now);

    const pv = previewRepayment(d, 185.26, now, now);

    expect(round2(pv.interest + pv.principal)).toBe(185.26);
    expect(pv.interest).toBeGreaterThan(0);
    // Paid today, nothing accrues between the payment and now: the balance drops by the whole payment.
    expect(round2(pv.remainingBefore - pv.remainingAfter)).toBe(185.26);
    // Second way: the saved payment, run through the loan walk, gives the same two parts.
    const saved = computeDebtStatus(d, [...d.payments, repay("l1", 185.26, now)], now);
    const row = [...(loanSplits(saved, now)?.values() ?? [])].at(-1)!;
    expect(row.interest).toBe(pv.interest);
    expect(row.principal).toBe(pv.principal);
    expect(saved.remaining).toBe(pv.remainingAfter);
  });
});

describe("a loan's receipt", () => {
  const total = (d: DebtWithStatus) => round2(loanReceipt(d).reduce((sum, line) => sum + line.amount, 0));

  it("between people: lent less handed back is what is left", () => {
    const d = debt({ id: "r1" });
    const s = computeDebtStatus(d, [repay("r1", 30, new Date(2026, 3, 1)), repay("r1", 25, new Date(2026, 4, 1))]);
    expect(loanReceipt(s).map((l) => [l.key, l.amount])).toEqual([["started", 100], ["handedBack", -55]]);
    expect(total(s)).toBe(s.remaining);
    expect(s.remaining).toBe(45);
  });

  it("nothing paid yet: the whole, and a zero taken off it", () => {
    const s = computeDebtStatus(debt({ id: "r0" }), []);
    expect(total(s)).toBe(100);
    expect(s.remaining).toBe(100);
  });

  it("handed back more than the whole: the extra is its own line, and nothing is left", () => {
    const s = computeDebtStatus(debt({ id: "r2" }), [repay("r2", 120, new Date(2026, 3, 1))]);
    expect(loanReceipt(s).find((l) => l.key === "over")?.amount).toBe(20);
    expect(total(s)).toBe(0);
    expect(s.remaining).toBe(0);
  });

  it("let go: what was forgiven is taken off, and the sum lands on zero", () => {
    const s = computeDebtStatus(debt({ id: "r3", forgiven: { date: new Date(2026, 5, 1), amount: 60 } }), [repay("r3", 40, new Date(2026, 3, 1))]);
    expect(loanReceipt(s).at(-1)).toEqual({ key: "forgiven", amount: -60 });
    expect(total(s)).toBe(0);
    expect(s.remaining).toBe(0);
  });

  it("a bank loan: the interest in the payments is added back, and the sum is the balance", () => {
    const pays = [1, 2, 3].map((m) => repay("l1", 198.01, addMonthsTo(new Date(2026, 8, 9), m)));
    // Read on the day of the last payment, so nothing has run on since — pinned: left to the clock,
    // the day after it added a day's interest (1,84) and the test failed from 2026-12-10 on.
    const asOf = addMonthsTo(new Date(2026, 8, 9), 3);
    const s = loan({}, pays, asOf);
    const progress = debtProgress(s, asOf);
    expect(progress.interest).toBeGreaterThan(0);
    // Nothing run on unpaid: the split's own interest, within the cent its per-payment rounding drifts.
    expect(Math.abs(Math.round(loanReceipt(s, progress).find((l) => l.key === "interest")!.amount * 100) - Math.round(progress.interest * 100))).toBeLessThanOrEqual(1);
    expect(total(s)).toBe(s.remaining);
    // A second way: the balance against the principal less what came off it, to the same cent.
    expect(Math.abs(Math.round((10000 - progress.principal) * 100) - Math.round(s.remaining * 100))).toBeLessThanOrEqual(1);
  });
});

describe("a bank loan's receipt with nothing paid yet", () => {
  it("still adds up: the interest that has run on is a line, and the sum is the balance", () => {
    const s = computeDebtStatus(debt({ id: "b0", amount: 8000, interestRate: 6.5, termMonths: 60, date: new Date(2025, 5, 1) }), [], new Date(2026, 9, 26));
    const receipt = loanReceipt(s, debtProgress(s, new Date(2026, 9, 26)));
    const interest = receipt.find((l) => l.key === "interest")!.amount;
    expect(interest).toBeGreaterThan(0);
    expect(round2(receipt.reduce((sum, l) => sum + l.amount, 0))).toBe(s.remaining);
    // A second way: what is owed, less what was lent, is the interest — nothing has come back.
    expect(round2(s.remaining - 8000)).toBe(interest);
  });
});

describe("a bank loan paid off with more than it took", () => {
  it("keeps the extra on a line of its own, and the interest at what the payments really paid of it", () => {
    // 1.000 at 12% over a year, one payment of 1.100 a month in: about 10 of interest, the rest over.
    const asOf = new Date(2026, 1, 1);
    const s = computeDebtStatus(debt({ id: "b1", amount: 1000, interestRate: 12, termMonths: 12, date: new Date(2026, 0, 1) }), [repay("b1", 1100, new Date(2026, 1, 1))], asOf);
    const progress = debtProgress(s, asOf);
    const receipt = loanReceipt(s, progress);
    const line = (key: string) => receipt.find((l) => l.key === key)?.amount ?? 0;
    expect(s.remaining).toBe(0);
    // A second way: the interest line is the split's own interest, not the 100 handed over beyond the 1.000.
    expect(Math.abs(Math.round(line("interest") * 100) - Math.round(progress.interest * 100))).toBeLessThanOrEqual(1);
    expect(line("interest")).toBeLessThan(20);
    expect(line("over")).toBeGreaterThan(80);
    expect(round2(receipt.reduce((sum, l) => sum + l.amount, 0))).toBe(0);
  });
});

function addMonthsTo(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, date.getDate());
}
