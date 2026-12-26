import { describe, expect, it } from "vitest";
import type { Debt, DebtPayment } from "../../shared/types/IndexTypes";
import { computeDebtStatus, debtsByPerson, previewRepayment } from "./debtsUtils";
import { payableTogether, payManyWrites, splitPayment, type PaySplit } from "./payMany";

// One amount over several debts. Every figure is worked by hand beside it; the sums are then checked in whole cents.

const day = (d: number, m = 10) => new Date(2026, m - 1, d);
const debt = (id: string, amount: number, over: Partial<Debt> = {}): Debt => ({ id, userId: "u", person: "Πειραιώς", direction: "owed_by_me", label: id, amount, date: day(2), createdAt: day(2), updatedAt: day(2), ...over });
const pay = (debtId: string, amount: number): DebtPayment => ({ id: `p-${debtId}`, userId: "u", debtId, amount, date: day(5), createdAt: day(5) });
const statuses = (debts: Debt[], payments: DebtPayment[] = []) => debts.map((d) => computeDebtStatus(d, payments, day(20, 12)));
const three = () => payableTogether(statuses([debt("rent", 800), debt("market", 50), debt("tyres", 420)]));

const inCents = (n: number) => Math.round(n * 100);
const paidOf = (split: PaySplit) => Object.fromEntries(split.shares.map((s) => [s.debt.id, s.paid]));
const leftOf = (split: PaySplit) => Object.fromEntries(split.shares.map((s) => [s.debt.id, s.left]));

/** Whatever the case: no cent lost or made, and every debt before − paid = after. */
const addsUp = (split: PaySplit, given: number) => {
  const paid = split.shares.reduce((sum, s) => sum + inCents(s.paid), 0);
  expect(paid + inCents(split.over)).toBe(inCents(given));
  expect(paid).toBe(inCents(split.paid));
  for (const s of split.shares) {
    expect(inCents(s.debt.remaining) - inCents(s.paid)).toBe(inCents(s.left));
    expect(s.left).toBeGreaterThanOrEqual(0);
    if (s.paid > 0) {
      const after = previewRepayment(s.debt, s.paid, day(20), day(20, 12));
      expect([after.remainingAfter, after.settles, after.overpays]).toEqual([s.left, s.closes, false]);
    }
  }
  expect(inCents(split.owedBefore) - paid).toBe(inCents(split.owedAfter));
};

describe("which debts one payment can go over", () => {
  it("what I owe, open and with no interest — the smallest amount LEFT first", () => {
    const all = statuses(
      [
        debt("big", 900),
        debt("lent", 10, { direction: "owed_to_me" }),
        debt("closed", 40),
        debt("forgiven", 40, { forgiven: { date: day(3), amount: 40 } }),
        debt("bank", 5000, { interestRate: 7, termMonths: 36 }),
        debt("floating", 5000, { rateType: "floating", baseRate: 2, margin: 1.5, termMonths: 36 }),
        debt("small", 300),
      ],
      // 900 − 850 = 50 left: under the 300.
      [pay("closed", 40), pay("big", 850)],
    );
    expect(payableTogether(all).map((d) => d.id)).toEqual(["big", "small"]);
  });

  it("instalments with no interest count; free months before a rate do not", () => {
    const all = statuses([debt("free", 120, { termMonths: 12, interestRate: 0 }), debt("later", 60, { termMonths: 12, interestRate: 9, interestFreeMonths: 3 }), debt("plain", 200)]);
    expect(payableTogether(all).map((d) => d.id)).toEqual(["free", "plain"]);
  });

  it("two of the same amount: the older first, whatever order they come in", () => {
    const [a, b] = statuses([debt("new", 100, { date: day(9) }), debt("old", 100, { date: day(1) })]);
    expect(payableTogether([a, b]).map((d) => d.id)).toEqual(["old", "new"]);
    expect(payableTogether([b, a]).map((d) => d.id)).toEqual(["old", "new"]);
  });

  it("the same person however the name was typed", () => {
    const [person] = debtsByPerson(statuses([debt("a", 10, { person: "Πειραιώς" }), debt("b", 20, { person: " πειραιως " })]));
    expect(payableTogether(person.debts).map((d) => d.id)).toEqual(["a", "b"]);
  });
});

describe("sharing one amount out", () => {
  it("720 over 50 · 420 · 800: the first two close, 250 goes to the third, 550 stays", () => {
    const split = splitPayment(three(), 720);
    expect(paidOf(split)).toEqual({ market: 50, tyres: 420, rent: 250 });
    expect(leftOf(split)).toEqual({ market: 0, tyres: 0, rent: 550 });
    expect(split).toMatchObject({ paid: 720, over: 0, closed: 2, owedBefore: 1270, owedAfter: 550 });
    addsUp(split, 720);
  });

  it("the 420 left out: 50 closes and 670 goes to the 800", () => {
    const split = splitPayment(three(), 720, new Set(["tyres"]));
    expect(paidOf(split)).toEqual({ market: 50, tyres: 0, rent: 670 });
    expect(leftOf(split)).toEqual({ market: 0, tyres: 420, rent: 130 });
    expect(split).toMatchObject({ closed: 1, over: 0, owedAfter: 550 });
    addsUp(split, 720);
  });

  it("the money runs out: the last ones get nothing and stay as they were", () => {
    const split = splitPayment(three(), 30);
    expect(paidOf(split)).toEqual({ market: 30, tyres: 0, rent: 0 });
    expect(split).toMatchObject({ closed: 0, owedAfter: 1240 });
    addsUp(split, 30);
  });

  it("exactly all of it closes all three; one cent more is left over", () => {
    expect(splitPayment(three(), 1270)).toMatchObject({ paid: 1270, over: 0, closed: 3, owedAfter: 0 });
    const more = splitPayment(three(), 1270.01);
    expect(more).toMatchObject({ paid: 1270, over: 0.01, closed: 3 });
    addsUp(more, 1270.01);
    // One cent less leaves one cent on the biggest.
    expect(leftOf(splitPayment(three(), 1269.99))).toEqual({ market: 0, tyres: 0, rent: 0.01 });
  });

  it("leaving one out can leave money over: 720 over 50 and 420 is 250 too much", () => {
    const split = splitPayment(three(), 720, new Set(["rent"]));
    expect(split).toMatchObject({ paid: 470, over: 250, closed: 2 });
    addsUp(split, 720);
    expect(splitPayment(three(), 720, new Set(["market", "tyres", "rent"]))).toMatchObject({ paid: 0, over: 720, closed: 0, owedAfter: 1270 });
  });

  it("0,1 + 0,2 is 30 cents, and closes 0,10 and 0,20", () => {
    const split = splitPayment(payableTogether(statuses([debt("a", 0.2), debt("b", 0.1), debt("c", 1)])), 0.1 + 0.2);
    expect(paidOf(split)).toEqual({ b: 0.1, a: 0.2, c: 0 });
    expect(split).toMatchObject({ closed: 2, over: 0, paid: 0.3 });
    addsUp(split, 0.3);
  });

  it("three equal debts: each filled whole before the next", () => {
    const split = splitPayment(payableTogether(statuses([debt("a", 33.33), debt("b", 33.33), debt("c", 33.33)])), 70);
    // 33,33 + 33,33 = 66,66; 70 − 66,66 = 3,34; 33,33 − 3,34 = 29,99.
    expect(paidOf(split)).toEqual({ a: 33.33, b: 33.33, c: 3.34 });
    expect(leftOf(split)).toEqual({ a: 0, b: 0, c: 29.99 });
    addsUp(split, 70);
  });

  it("nothing, or no number, moves nothing", () => {
    for (const none of [0, -5, NaN, 0.004]) expect(splitPayment(three(), none)).toMatchObject({ paid: 0, over: 0, closed: 0, owedAfter: 1270 });
  });

  it("adds up to the cent at every amount from 0,07 to past everything owed", () => {
    const debts = payableTogether(statuses([debt("a", 19.99), debt("b", 7.03), debt("c", 100.1)], [pay("c", 45.67)]));
    for (let cents = 7; cents < 9000; cents += 131) addsUp(splitPayment(debts, cents / 100), cents / 100);
  });
});

describe("what is written", () => {
  const written = (amount: number, out?: string[]) => {
    let n = 0;
    return payManyWrites(splitPayment(three(), amount, new Set(out)).shares, { date: day(20), accountId: "alpha" }, () => `new-${++n}`, day(20));
  };

  it("one repayment per debt that got money, each with its own row on the card, summing to what was given", () => {
    const { payments, debtCash, ...rest } = written(720);
    expect(payments).toEqual([
      { id: "new-1", data: { debtId: "market", amount: 50, date: day(20), accountId: "alpha" } },
      { id: "new-2", data: { debtId: "tyres", amount: 420, date: day(20), accountId: "alpha" } },
      { id: "new-3", data: { debtId: "rent", amount: 250, date: day(20), accountId: "alpha" } },
    ]);
    expect(debtCash.map((r) => [r.id, r.type, r.amount, r.accountId, r.debtId, r.debtPart])).toEqual([
      ["debtpay_new-1", "expense", 50, "alpha", "market", "principal"],
      ["debtpay_new-2", "expense", 420, "alpha", "tyres", "principal"],
      ["debtpay_new-3", "expense", 250, "alpha", "rent", "principal"],
    ]);
    expect(debtCash.reduce((sum, r) => sum + inCents(r.amount), 0)).toBe(72000);
    expect(rest).toEqual({ transactions: [], transfers: [], debts: [] });
  });

  it("nothing for a debt left out or not reached", () => {
    expect(written(720, ["tyres"]).payments.map((p) => [p.data.debtId, p.data.amount])).toEqual([["market", 50], ["rent", 670]]);
    expect(written(40).payments.map((p) => [p.data.debtId, p.data.amount])).toEqual([["market", 40]]);
  });
});
