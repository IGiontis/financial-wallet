import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { asNumber, asSet } from "../utils/sameValues";
import { useFormChanged } from "./useFormChanged";

// «No change, no Save». What counts as the same value is `sameValues.test.ts`; here, what a form is told.

const bill = { name: "ΔΕΗ", amount: 80, due: new Date(2026, 11, 5), note: "", tags: ["home", "power"] };

function form<T>(stored: T | null | undefined, current: T, normalize?: (v: T) => unknown) {
  return renderHook(({ now }) => useFormChanged(stored, now, normalize), { initialProps: { now: current } });
}

describe("useFormChanged", () => {
  it("a form just opened is unchanged", () => {
    expect(form(bill, { ...bill }).result.current).toEqual({ unchanged: true, changed: false });
  });

  it("80 typed again as 80.00 or 80,00 is no change, 80.01 is", () => {
    const stored: { amount: number | string } = { amount: 80 };
    expect(form(stored, { amount: "80.00" }).result.current.unchanged).toBe(true);
    expect(form(stored, { amount: "80,00" }).result.current.unchanged).toBe(true);
    expect(form(stored, { amount: "80.01" }).result.current.unchanged).toBe(false);
  });

  it("a space after the name or another hour of the same day is no change", () => {
    expect(form(bill, { ...bill, name: "ΔΕΗ ", due: new Date(2026, 11, 5, 18, 30) }).result.current.unchanged).toBe(true);
    expect(form(bill, { ...bill, due: new Date(2026, 11, 6) }).result.current.unchanged).toBe(false);
  });

  it("changed, then changed back: Save shuts again", () => {
    const { result, rerender } = form(bill, { ...bill });
    rerender({ now: { ...bill, amount: 95 } });
    expect(result.current).toEqual({ unchanged: false, changed: true });
    rerender({ now: { ...bill, amount: 80 } });
    expect(result.current).toEqual({ unchanged: true, changed: false });
  });

  it("a cleared amount is a change, and so is one cleared to zero", () => {
    expect(form<{ amount: number | string }>({ amount: 80 }, { amount: "" }).result.current.unchanged).toBe(false);
    expect(form<{ amount: number | string }>({ amount: "" }, { amount: 0 }).result.current.unchanged).toBe(false);
  });

  it("a new record is never «unchanged», however empty or untouched", () => {
    expect(form(undefined, bill).result.current).toEqual({ unchanged: false, changed: true });
    expect(form(null, bill).result.current.unchanged).toBe(false);
    expect(form<object>(undefined, {}).result.current.unchanged).toBe(false);
  });

  it("normalize decides what is compared, on both sides", () => {
    // The order of the tags means nothing, and `open` is never saved.
    const saved = (v: { amount: string; tags: string[]; open: boolean }) => ({ amount: asNumber(v.amount), tags: asSet(v.tags) });
    const stored = { amount: "80", tags: ["home", "power"], open: false };
    expect(form(stored, { amount: "80,0", tags: ["power", "home"], open: true }, saved).result.current.unchanged).toBe(true);
    expect(form(stored, { amount: "80", tags: ["power"], open: false }, saved).result.current.unchanged).toBe(false);
    expect(form(stored, { ...stored, tags: ["power", "home"] }).result.current.unchanged).toBe(false);
  });
});
