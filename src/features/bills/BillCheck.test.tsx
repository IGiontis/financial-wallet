import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { checkChanges, checkRows, checkText } from "../../test/formCheck";
import type { Category } from "../../shared/types/IndexTypes";
import { sameValues } from "../../shared/utils/sameValues";
import { BillCheck } from "./BillCheck";
import { billComparable, draftBill, instalmentsOf, pauseFromValues, type BillFormValues } from "./billForm";

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));

const categories = [
  { id: "power", name: "Electricity", type: "expense", icon: "⚡" },
  { id: "home", name: "Rent", type: "expense", icon: "🏠" },
] as unknown as Category[];

/** The bill of the drawing: every 2 months on the 3rd, a figure that changes. */
const water: BillFormValues = {
  name: "Water",
  amount: 87.4,
  isVariableAmount: true,
  categoryId: "home",
  frequency: "monthly",
  intervalCount: 2,
  installmentCount: 1,
  installmentIntervalMonths: 1,
  anchorMonth: "2025-10",
  startsOn: "",
  dueDay: 3,
  dueMonth: "",
  hasGrace: false,
  graceDays: "",
  hasPause: false,
  pauseKind: "stretch",
  pauseFrom: "",
  pauseTo: "",
  pauseYearly: false,
  pauseMonths: null,
  notes: "",
  isActive: true,
};

const onGo = vi.fn();
const show = (values: Partial<BillFormValues>, stored?: BillFormValues) =>
  render(<BillCheck stored={stored} values={{ ...water, ...values }} category={(id) => categories.find((c) => c.id === id)} toBase={(n) => n} onGo={onGo} />);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2025, 11, 25) });
  onGo.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("a bill's check", () => {
  it("a new one: the bill, its estimate and cadence, the first payment, and what was left empty in one sentence", () => {
    show({});
    expect(checkText()).toContain("🏠Water≈ €87.40every 2 months, on the 3");
    expect(screen.queryByRole("region", { name: "What changes" })).toBeNull();
    // Counted from October in twos: December's 3rd is behind the 25th, still owed first.
    expect(checkRows()).toEqual([
      ["Every 2 months, on the 3", expect.stringMatching(/^Counted from Oct 2025\nFirst payment .*3 Dec 2025$/)],
      ["The amount changes each time", expect.stringMatching(/^Category 🏠 Rent$/)],
    ]);
    expect(screen.getByText("Without instalments, late payment, a pause, or notes.")).toBeInTheDocument();
  });

  it("says every exception that is on, and only what is off in the sentence", async () => {
    show({ frequency: "yearly", intervalCount: 1, dueMonth: 4, installmentCount: 3, installmentIntervalMonths: 2, isVariableAmount: false, hasGrace: true, graceDays: 10, hasPause: true, pauseKind: "forever", pauseFrom: "2026-11", notes: " meter 12 " });
    expect(checkText()).toContain("€87.40every year, 3 May");
    expect(checkRows()).toEqual([
      ["Every year, 3 May", expect.stringContaining("In 3 instalments, every 2 month(s)")],
      ["Fixed amount", "Category 🏠 Rent"],
      ["Can be paid late", "10 days"],
      ["This bill stops for a while", "from Nov 2026, for good"],
      ["Notes", "meter 12"],
    ]);
    expect(checkText()).not.toContain("Without");
    await userEvent.click(screen.getByRole("button", { name: /^Notes/ }));
    expect(onGo).toHaveBeenCalledWith("extras");
  });

  it("a bill that is not active says so in its rows: it counts nowhere", () => {
    show({ isActive: false });
    expect(checkRows()[0]).toEqual(["Not active", "It stays in the list but counts nowhere"]);
  });

  it("an edit lists exactly the answers that differ, before and after", () => {
    show({ amount: 87.4, dueDay: 3, hasPause: true, pauseYearly: true, pauseFrom: "2026-07", pauseTo: "2026-08", isActive: false }, { ...water, amount: 80, dueDay: 1 });
    expect(checkChanges()).toEqual([
      ["Active", "Yes", "No"],
      ["Amount", "€80.00", "€87.40"],
      ["Due", "on the 1", "on the 3"],
      ["This bill stops for a while", "No", "Jul, Aug · every year"],
    ]);
  });

  it("the list and «No change, no Save» always agree", () => {
    const edits: Partial<BillFormValues>[] = [
      {},
      { name: " Water " },
      { name: "Water II" },
      { amount: 90 },
      { isVariableAmount: false },
      { categoryId: "power" },
      { intervalCount: 3 },
      { frequency: "yearly", intervalCount: 1, dueMonth: 4 },
      { anchorMonth: "2025-11" },
      { startsOn: "2026-02" },
      { dueDay: "" },
      { installmentCount: 2 },
      { hasGrace: true, graceDays: 5 },
      // Answered «Yes» with nothing behind it saves nothing.
      { hasGrace: true, graceDays: "" },
      { graceDays: 5 },
      { pauseFrom: "2026-07", pauseTo: "2026-08" },
      { hasPause: true, pauseFrom: "2026-07", pauseTo: "2026-08" },
      { notes: "x" },
      { isActive: false },
    ];
    for (const edit of edits) {
      show(edit, water);
      expect(checkChanges().length > 0, JSON.stringify(edit)).toBe(!sameValues(billComparable(water), billComparable({ ...water, ...edit })));
      cleanup();
    }
  });
});

describe("what the bill form holds", () => {
  it("instalments only where the period can be split, at a spacing that fits in it", () => {
    expect(instalmentsOf({ ...water, installmentCount: 2 })).toMatchObject({ canSplit: true, count: 2, spacing: 1 });
    expect(instalmentsOf({ ...water, intervalCount: 1, installmentCount: 2 })).toMatchObject({ canSplit: false, count: 1, spacing: 1 });
    expect(instalmentsOf({ ...water, frequency: "yearly", intervalCount: 1, installmentCount: 4, installmentIntervalMonths: 3 })).toMatchObject({ count: 4, spacing: 3 });
    // Four, every six months, do not fit in a year.
    expect(instalmentsOf({ ...water, frequency: "yearly", intervalCount: 1, installmentCount: 4, installmentIntervalMonths: 6 }).spacing).toBe(1);
  });

  it("a hidden instalment count is no change", () => {
    const monthly = { ...water, intervalCount: 1 };
    expect(sameValues(billComparable({ ...monthly, installmentCount: 4 }), billComparable(monthly))).toBe(true);
  });

  it("a pause only once it is whole", () => {
    expect(pauseFromValues({ ...water, hasPause: true })).toBeUndefined();
    expect(pauseFromValues({ ...water, hasPause: true, pauseFrom: "2026-07" })).toBeUndefined();
    expect(pauseFromValues({ ...water, hasPause: true, pauseFrom: "2026-07", pauseKind: "forever" })).toEqual({ from: "2026-07" });
    expect(pauseFromValues({ ...water, hasPause: false, pauseFrom: "2026-07", pauseTo: "2026-08" })).toBeUndefined();
    expect(pauseFromValues({ ...water, hasPause: true, pauseFrom: "2026-07", pauseYearly: true, pauseMonths: [6, 10] })).toEqual({ from: "2026-07", yearly: true, months: [6, 10] });
  });

  it("the draft asks the list's own functions about it before it is saved", () => {
    expect(draftBill({ ...water, dueMonth: 4 }, 87.4)).toMatchObject({ amount: 87.4, frequency: "monthly", intervalCount: 2, dueDay: 3, dueMonth: 4, anchorDate: new Date(2025, 9, 1), pause: undefined });
  });
});
