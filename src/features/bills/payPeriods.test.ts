import { describe, it, expect } from "vitest";
import { computeBillStatus } from "./billsUtils";
import { nextPayment, nextToPay, payablePeriods, readyLengths, readyRun } from "./payPeriods";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

const NOW = new Date(2026, 11, 25);
const make = (extra: Partial<Bill> = {}, paid: string[] = [], now = NOW) =>
  computeBillStatus(
    { id: "b", userId: "u", name: "Rent", amount: 500, categoryId: "c", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: new Date(2026, 0, 1), createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1), ...extra } as Bill,
    paid.map((periodKey) => ({ id: periodKey, userId: "u", billId: "b", periodKey, amount: 500, paidDate: now, createdAt: now }) as BillPayment),
    now,
  );
const YEAR_2026 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);

describe("the periods one payment can settle", () => {
  it("monthly: whole years, from a January to the December four years on", () => {
    for (const now of [NOW, new Date(2026, 0, 31), new Date(2026, 5, 30)]) {
      const periods = payablePeriods(make({}, [], now), now);
      expect([periods[0].key.slice(5), periods[periods.length - 1].key]).toEqual(["01", "2030-12"]);
      // At least the year back the late figure looks.
      expect(periods.filter((p) => p.offset < 0).length).toBeGreaterThanOrEqual(12);
    }
  });

  it("yearly: nine from this one on, whole rows of three before it — enough for the oldest late one", () => {
    const yearly = { frequency: "yearly", dueMonth: 2, dueDay: 10 } as const;
    expect(payablePeriods(make(yearly, ["2026"]), NOW).map((p) => p.key)).toEqual(Array.from({ length: 12 }, (_, i) => `${2023 + i}`));
    const old = make({ ...yearly, anchorDate: new Date(2022, 0, 1), createdAt: new Date(2022, 0, 1) });
    const periods = payablePeriods(old, NOW);
    expect(periods.filter((p) => p.isLate).map((p) => p.key)).toEqual(["2022", "2023", "2024", "2025", "2026"]);
    expect(periods[0].key).toBe("2020");
  });

  it("weekly: to the end of next year", () => {
    const periods = payablePeriods(make({ frequency: "weekly", dueDay: 1 }), NOW);
    expect(periods[periods.length - 1].start).toEqual(new Date(2027, 11, 27));
    expect(payablePeriods(make({ frequency: "weekly", dueDay: 1 }, [], new Date(2026, 0, 2)), new Date(2026, 0, 2)).pop()!.start).toEqual(new Date(2027, 11, 27));
  });
});

describe("the ready lengths", () => {
  it("are the drawing's, less those the bill's own cycle does not fit in", () => {
    expect(readyLengths({ frequency: "monthly" })).toEqual([1, 3, 6, 12, 24]);
    expect(readyLengths({ frequency: "yearly" })).toEqual([1, 2, 3, 5]);
    expect(readyLengths({ frequency: "monthly", intervalCount: 2 })).toEqual([2, 6, 12, 24]);
    expect(readyLengths({ frequency: "yearly", intervalCount: 2 })).toEqual([2, 4, 6]);
  });

  it("run from the first to pay, over the year's end", () => {
    const options = payablePeriods(make({}, YEAR_2026.slice(0, 11)), NOW);
    expect(readyRun({ frequency: "monthly" }, options, "2026-12", 3)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(readyRun({ frequency: "monthly" }, options, "2026-12", 24)).toHaveLength(24);
    // Six of two months are the same year.
    const pairs = payablePeriods(make({ intervalCount: 2 }), NOW);
    expect(readyRun({ frequency: "monthly", intervalCount: 2 }, pairs, "2027-01", 12)).toEqual(["2027-01", "2027-03", "2027-05", "2027-07", "2027-09", "2027-11"]);
  });

  it("leave out a month already paid in the middle, and the months of a pause", () => {
    const options = payablePeriods(make({ pause: { from: "2027-04", to: "2027-05" } }, [...YEAR_2026, "2027-02"]), NOW);
    expect(readyRun({ frequency: "monthly" }, options, "2027-01", 6)).toEqual(["2027-01", "2027-03", "2027-06"]);
  });
});

describe("what is next", () => {
  it("is the first left unpaid: a gap before the ones chosen, or the one after them", () => {
    const options = payablePeriods(make({}, YEAR_2026), NOW);
    expect(nextToPay(options, ["2027-01", "2027-02"])?.key).toBe("2027-03");
    expect(nextToPay(options, ["2027-02"])?.key).toBe("2027-01");
    // A late one left out comes before all.
    expect(nextToPay(payablePeriods(make({}, YEAR_2026.slice(0, 10)), NOW), ["2026-12"])?.key).toBe("2026-11");
  });
});

describe("the payment a bill asks for next", () => {
  const next = (bill: ReturnType<typeof make>, now = NOW) => nextPayment(bill, payablePeriods(bill, now), now);

  it("the oldest overdue one first; with none, the first ahead that is neither paid nor paused", () => {
    expect(next(make({}, YEAR_2026.slice(0, 10)))).toMatchObject({ periodKey: "2026-11", amount: 500, isLate: true, owed: true });
    expect(next(make({}, YEAR_2026))).toMatchObject({ periodKey: "2027-01", amount: 500, date: new Date(2027, 0, 5), isLate: false, owed: true });
    expect(next(make({}, [...YEAR_2026, "2027-01"])).periodKey).toBe("2027-02");
  });

  it("in parts: the first not paid yet, at its own share and day", () => {
    const now = new Date(2026, 2, 1);
    const yearly = { frequency: "yearly", dueMonth: 3, dueDay: 10, amount: 100, installmentCount: 3, installmentIntervalMonths: 1 } as const;
    // 100 in three: 33,33 · 33,33 · 33,34.
    expect(next(make(yearly, [], now), now)).toMatchObject({ periodKey: "2026", installmentIndex: 0, amount: 33.33, date: new Date(2026, 3, 10) });
  });

  it("all of it paid ahead: nothing is owed", () => {
    const every = payablePeriods(make(), NOW).map((p) => p.key);
    expect(next(make({}, every)).owed).toBe(false);
  });
});
