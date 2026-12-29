import { describe, it, expect } from "vitest";
import { cushionLasts, cushionMonthly, debtMonthlyShare, emergencyTarget } from "./cushion";
import type { BillWithStatus, DebtWithStatus } from "../../shared/types/IndexTypes";

const now = new Date(2026, 8, 5);

const bill = (monthlyEquivalent: number, isActive = true): BillWithStatus => ({ isActive, monthlyEquivalent }) as BillWithStatus;

const debt = (remaining: number, over: Partial<DebtWithStatus> = {}): DebtWithStatus => ({ direction: "owed_by_me", isSettled: false, remaining, ...over }) as DebtWithStatus;

describe("cushionMonthly", () => {
  it("adds up the bills and what you owe", () => {
    expect(cushionMonthly([bill(300), bill(220)], [debt(80)], now)).toBe(600);
    // To the cent: 33,33 + 66,67 + 0,1 + 0,2.
    expect(cushionMonthly([bill(33.33), bill(66.67)], [debt(0.1), debt(0.2)], now)).toBe(100.3);
  });

  it("ignores a paused bill, money owed to you and a settled debt", () => {
    expect(cushionMonthly([bill(300), bill(999, false)], [], now)).toBe(300);
    expect(cushionMonthly([], [debt(500, { direction: "owed_to_me" }), debt(80)], now)).toBe(80);
    expect(cushionMonthly([], [debt(200, { isSettled: true })], now)).toBe(0);
  });
});

describe("debtMonthlyShare", () => {
  it("spreads a dated debt over the months until it is due", () => {
    expect(debtMonthlyShare(debt(600, { dueDate: new Date(2026, 10, 1) }), now)).toBe(200);
  });

  it("asks for all of it in the month it is due, once the date has gone, or with no date", () => {
    expect(debtMonthlyShare(debt(600, { dueDate: new Date(2026, 8, 30) }), now)).toBe(600);
    expect(debtMonthlyShare(debt(600, { dueDate: new Date(2026, 5, 1) }), now)).toBe(600);
    expect(debtMonthlyShare(debt(600), now)).toBe(600);
  });

  it("is what the month counts, rather than the whole balance", () => {
    const far = debt(655, { dueDate: new Date(2027, 5, 1) });
    // 655 over the ten months from September to June.
    expect(cushionMonthly([], [far], now)).toBe(65.5);
  });
});

describe("emergencyTarget", () => {
  it("is the month's fixed costs times the months, and never less than one month", () => {
    expect(emergencyTarget(1020, 3)).toBe(3060);
    expect(emergencyTarget(1020, 6)).toBe(6120);
    expect(emergencyTarget(1020, 0)).toBe(1020);
    expect(emergencyTarget(1020, -2)).toBe(1020);
  });
});

describe("how long the cushion lasts", () => {
  it("says days below a month: 660 against 2.530,64 a month is 7 days, not 0,26 months", () => {
    expect(cushionLasts(660, 2530.64)).toEqual({ days: 7 });
  });

  it("says months, to one decimal, from one month up — never rounding up what is not there", () => {
    expect(cushionLasts(3000, 1000)).toEqual({ months: 3 });
    expect(cushionLasts(3790, 1000)).toEqual({ months: 3.7 });
    // A second way: the months said, times the month, never exceed what is saved.
    for (const saved of [1000, 1999, 2500, 7591.92]) {
      const r = cushionLasts(saved, 1000) as { months: number };
      expect(r.months * 1000).toBeLessThanOrEqual(saved);
    }
  });

  it("has nothing to say with nothing fixed to cover, and counts nothing below zero", () => {
    expect(cushionLasts(500, 0)).toBeUndefined();
    expect(cushionLasts(-50, 1000)).toEqual({ days: 0 });
  });
});
