import { describe, it, expect, beforeAll } from "vitest";
import i18n from "../../i18n";
import { forPeriods, lastPaidAhead, paidThroughLabel, periodCount, periodsLabel, settledSpans, spanOfKey } from "./billPeriodText";
import { getPeriodOptions } from "./billsUtils";
import type { Bill, BillPayment } from "../../shared/types/IndexTypes";

const bill = (extra: Partial<Bill> = {}): Bill => ({ id: "b", userId: "u", name: "Rent", amount: 500, categoryId: "c", frequency: "monthly", isActive: true, anchorDate: new Date(2026, 10, 1), createdAt: new Date(2026, 10, 1), updatedAt: new Date(2026, 10, 1), ...extra });
const say = (b: Bill, keys: string[], lang = "el") => periodsLabel(b.frequency, keys.map((k) => spanOfKey(b, k)), i18n.t, lang);

beforeAll(async () => {
  await i18n.changeLanguage("el");
});

describe("a bill's periods in words", () => {
  it("one in full, neighbours as a range over the year's end, scattered ones apart", () => {
    expect(say(bill(), ["2026-12"])).toBe("Δεκέμβριος 2026");
    expect(say(bill(), ["2027-01", "2026-11", "2026-12"])).toBe("Νοε 2026 – Ιαν 2027");
    expect(say(bill(), ["2027-01", "2027-02", "2027-04"])).toBe("Ιαν 2027 – Φεβ 2027, Απρ 2027");
  });

  it("a period of two months, of two years, a week", () => {
    expect(say(bill({ intervalCount: 2 }), ["2026-11", "2027-01"])).toBe("Νοε 2026 – Φεβ 2027");
    expect(say(bill({ frequency: "yearly" }), ["2027", "2028", "2030"])).toBe("2027–2028, 2030");
    expect(say(bill({ frequency: "yearly", intervalCount: 2 }), ["2026"])).toBe("2026–2027");
    expect(say(bill({ frequency: "weekly" }), ["2026-W53", "2027-W01"])).toBe("28 Δεκ 2026 – 10 Ιαν 2027");
  });

  it("reads back from a stored key the very days the choice offered", () => {
    for (const b of [bill(), bill({ intervalCount: 3 }), bill({ frequency: "yearly", intervalCount: 2 }), bill({ frequency: "weekly", intervalCount: 2 })])
      for (const { key, start, end } of getPeriodOptions(b, [], new Date(2026, 11, 25), 30, 10)) expect(spanOfKey(b, key), key).toEqual({ start, end });
  });

  it("a key from before the bill changed its frequency is still said for what it was", () => {
    expect(say(bill({ frequency: "yearly" }), ["2026-12"])).toBe("2026");
    expect(spanOfKey(bill({ frequency: "yearly" }), "2026-12")).toEqual({ start: new Date(2026, 11, 1), end: new Date(2026, 11, 31) });
  });

  it("how many, and how far", () => {
    expect([1, 12].map((n) => periodCount(bill(), n, i18n.t))).toEqual(["1 μήνας", "12 μήνες"]);
    expect(periodCount(bill({ intervalCount: 2 }), 6, i18n.t)).toBe("6 περίοδοι");
    expect(forPeriods(bill({ frequency: "yearly" }), 3, i18n.t)).toBe("για 3 χρόνια");
    expect(paidThroughLabel("monthly", new Date(2027, 11, 31), "el")).toBe("Δεκ 2027");
    expect(paidThroughLabel("yearly", new Date(2029, 11, 31), "el")).toBe("2029");
    expect(paidThroughLabel("weekly", new Date(2027, 0, 10), "el")).toBe("10 Ιαν 2027");
  });

  it("a payment names every period it settled, its covered rows' too", () => {
    const row = (id: string, periodKey: string, extra: Partial<BillPayment> = {}) => ({ id, userId: "u", billId: "b", periodKey, amount: 0, paidDate: new Date(), createdAt: new Date(), ...extra }) as BillPayment;
    const main = row("m", "2027-02", { covers: ["c"] });
    const spans = settledSpans(bill(), main, [main, row("c", "2027-01", { coveredBy: "m" }), row("x", "2027-03")]);
    expect(periodsLabel("monthly", spans, i18n.t, "el")).toBe("Ιαν 2027 – Φεβ 2027");
  });

  it("how far ahead it is paid, lone months too; nothing when only today's or older ones are", () => {
    const now = new Date(2026, 11, 25);
    const paid = (...keys: string[]) => lastPaidAhead(bill(), keys.map((periodKey) => ({ periodKey })), now);
    expect(paid("2026-11", "2026-12")).toBeUndefined();
    expect(paid("2027-05", "2026-12", "2027-01")).toEqual(new Date(2027, 4, 31));
    expect(lastPaidAhead(bill({ frequency: "yearly" }), [{ periodKey: "2026" }, { periodKey: "2028" }], now)).toEqual(new Date(2028, 11, 31));
  });
});
