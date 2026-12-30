import { describe, expect, it } from "vitest";
import { validateYupSchema } from "formik";
import type { BillFormValues } from "./billForm";
import { billSchema } from "./billSchema";

const water: BillFormValues = {
  name: "Water",
  amount: 40,
  isVariableAmount: false,
  categoryId: "c1",
  frequency: "monthly",
  intervalCount: 1,
  installmentCount: 1,
  installmentIntervalMonths: 1,
  anchorMonth: "2026-12",
  startsOn: "",
  dueDay: "",
  dueMonth: "",
  hasGrace: false,
  graceDays: "",
  hasPause: false,
  pauseKind: "stretch",
  pauseFrom: "2027-01",
  pauseTo: "",
  pauseYearly: false,
  pauseMonths: null,
  notes: "",
  isActive: true,
};

/** Every message, by the field it is said under — checked as the form does, where an empty box is no answer. */
const wrong = (over: Partial<Record<keyof BillFormValues, unknown>>): Record<string, string> => {
  try {
    void validateYupSchema({ ...water, ...over }, billSchema, true);
    return {};
  } catch (error) {
    return Object.fromEntries((error as { inner: { path: string; message: string }[] }).inner.map((e) => [e.path, e.message]));
  }
};

describe("what the bill form accepts", () => {
  it("a whole bill passes; one with nothing typed names what is missing", () => {
    expect(wrong({})).toEqual({});
    expect(Object.keys(wrong({ name: "", amount: undefined, categoryId: "", isActive: undefined })).sort()).toEqual(["amount", "categoryId", "isActive", "name"]);
    expect(wrong({ amount: 0 })).toEqual({ amount: "validation.amountPositive" });
  });

  it("a «no» asks nothing more; a «yes» asks its own figures", () => {
    expect(wrong({ hasGrace: true, graceDays: 0 })).toEqual({ graceDays: "validation.graceMin" });
    expect(wrong({ hasGrace: false, graceDays: 0 })).toEqual({});
    expect(wrong({ hasPause: true })).toEqual({ pauseTo: "validation.pauseToRequired" });
    expect(wrong({ hasPause: true, pauseKind: "forever" })).toEqual({});
  });

  it("no more instalments than the months the period holds", () => {
    const every = (months: number, installmentCount: number) => wrong({ intervalCount: months, installmentCount });
    expect(every(3, 3)).toEqual({});
    expect(every(3, 4)).toEqual({ installmentCount: "validation.installmentMax|3" });
    expect(wrong({ frequency: "yearly", installmentCount: 12 })).toEqual({});
    expect(wrong({ frequency: "yearly", installmentCount: 13 })).toEqual({ installmentCount: "validation.installmentMax|12" });
  });

  it("one pause cannot end before it starts; a yearly one crosses the new year and needs a month", () => {
    const pause = { hasPause: true, pauseFrom: "2026-11" };
    expect(wrong({ ...pause, pauseTo: "2026-10" })).toEqual({ pauseTo: "validation.pauseEndBeforeStart" });
    expect(wrong({ ...pause, pauseTo: "2026-11" })).toEqual({});
    expect(wrong({ ...pause, pauseTo: "2026-03", pauseYearly: true })).toEqual({});
    expect(wrong({ ...pause, pauseYearly: true, pauseMonths: [] })).toEqual({ pauseMonths: "validation.pauseMonthsRequired" });
    expect(wrong({ ...pause, pauseYearly: true, pauseMonths: [2] })).toEqual({});
  });
});
