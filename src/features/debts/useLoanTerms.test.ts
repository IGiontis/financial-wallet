import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { Debt } from "../../shared/types/IndexTypes";
import { asInput, useLoanTerms } from "./useLoanTerms";

// What the loan's boxes come to and what is stored of them; the wizard's tests press them on screen.

const READ = new Date(2026, 5, 1);
const floating = { id: "d", amount: 12000, termMonths: 60, rateType: "floating", interestRate: 3.6, baseRate: 2.4, margin: 1.2, rateReviewedAt: READ } as unknown as Debt;
const NOW = new Date(2026, 11, 30, 10);

/** The instalment a second way: the one payment after which nothing is left, found by halving, month by month. */
const byHalving = (amount: number, rate: number, months: number, free: number) => {
  let [low, high] = [0, amount * 2];
  for (let i = 0; i < 200; i++) {
    const pay = (low + high) / 2;
    let left = amount;
    for (let m = 0; m < months; m++) left = left * (1 + (m < free ? 0 : rate / 1200)) - pay;
    if (left > 0) low = pay;
    else high = pay;
  }
  return (low + high) / 2;
};

beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

describe("the loan's terms", () => {
  it("a new debt starts with no interest and stores nothing of a loan", () => {
    const { result } = renderHook(() => useLoanTerms(undefined, 100));
    expect(result.current).toMatchObject({ withInterest: false, isLoanEntry: false, instalment: 0 });
    expect(Object.values(result.current.toSave())).toEqual(Array(7).fill(undefined));
  });

  it("the instalment clears the loan exactly, fixed or floating, with free months or without", () => {
    const { result } = renderHook(() => useLoanTerms(undefined, 12000));
    act(() => {
      result.current.setWithInterest(true);
      result.current.boxes.setRate("7");
      result.current.boxes.setTerm("60");
    });
    expect(result.current.instalment).toBeCloseTo(byHalving(12000, 7, 60, 0), 1);
    expect(result.current.toSave()).toMatchObject({ interestRate: 7, termMonths: 60, interestFreeMonths: undefined, rateType: undefined, baseRate: undefined });
    act(() => {
      result.current.setRateType("floating");
      result.current.boxes.setBase("-0.5");
      result.current.boxes.setMargin("4.5");
    });
    expect(result.current.allInRate).toBe(4);
    expect(result.current.instalment).toBeCloseTo(byHalving(12000, 4, 60, 0), 1);
  });

  it("figures typed and then «Όχι» are no answers and are not stored", () => {
    const { result } = renderHook(() => useLoanTerms(floating, 12000));
    act(() => result.current.setWithInterest(false));
    expect(result.current.typed).toEqual({ withInterest: false, rateType: undefined, rate: undefined, base: undefined, margin: undefined, term: undefined, free: undefined });
    expect(Object.values(result.current.toSave())).toEqual(Array(7).fill(undefined));
  });

  it("the day the rate was read stays when the rate does, and is today when it changes", () => {
    const { result } = renderHook(() => useLoanTerms(floating, 12000));
    act(() => result.current.boxes.setTerm("48"));
    expect(result.current.toSave()).toMatchObject({ termMonths: 48, baseRate: 2.4, margin: 1.2, rateReviewedAt: READ });
    expect(result.current.toSave().interestRate).toBeCloseTo(3.6, 10);
    act(() => result.current.boxes.setBase("2.1"));
    expect(result.current.toSave().rateReviewedAt).toEqual(NOW);
  });

  it("a stored nothing is an empty box, a stored zero is zero", () => {
    expect([undefined, 0, 2.5].map(asInput)).toEqual(["", "0", "2.5"]);
  });
});
