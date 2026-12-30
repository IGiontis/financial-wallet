import { useState } from "react";
import type { Debt, DebtRateType } from "../../shared/types/IndexTypes";
import { asNumber } from "../../shared/utils/sameValues";
import { monthlyInstalment } from "./debtsUtils";

/** A stored figure as its box shows it. */
export const asInput = (n: number | undefined) => (n === undefined || n === null ? "" : String(n));

const num = (raw: string) => (Number.isFinite(parseFloat(raw)) ? parseFloat(raw) : 0);

/**
 * The answers that make a debt a loan (rate, months, months with no interest), the instalment they come to for `amount`, and
 * what is stored of them. Given a `debt`, they start as it has them.
 */
export function useLoanTerms(debt: Debt | undefined, amount: number) {
  // On a saved debt a term is what made it a loan, so it answers the question. A new one starts on «Όχι»: most debts between
  // people carry no interest.
  const [withInterest, setWithInterest] = useState<boolean | undefined>(debt ? (debt.termMonths ?? 0) > 0 : false);
  const [rateType, setRateType] = useState<DebtRateType>(debt?.rateType ?? "fixed");
  const [rate, setRate] = useState(debt?.rateType === "floating" ? "" : asInput(debt?.interestRate));
  const [base, setBase] = useState(asInput(debt?.baseRate));
  const [margin, setMargin] = useState(asInput(debt?.margin));
  const [term, setTerm] = useState(asInput(debt?.termMonths));
  const [free, setFree] = useState(asInput(debt?.interestFreeMonths));

  const termValue = parseInt(term, 10);
  const freeValue = Number.isFinite(parseInt(free, 10)) ? Math.max(parseInt(free, 10), 0) : 0;
  // A term is enough to make it a loan: twelve άτοκες δόσεις charge nothing and
  // are still a fixed payment with a known end.
  const isLoanEntry = withInterest === true && Number.isFinite(termValue) && termValue > 0;

  // A floating loan is quoted in two parts, index and margin. Every figure below is worked out from their sum, which holds until
  // the next reset.
  const floating = rateType === "floating";
  const allInRate = floating ? Math.max(num(base) + num(margin), 0) : Math.max(num(rate), 0);
  const instalment = isLoanEntry && Number.isFinite(amount) ? monthlyInstalment(amount, allInRate, termValue, freeValue) : 0;

  // The loan's figures count as answers only when it is a loan.
  const asked = withInterest === true;
  const typed = {
    withInterest,
    rateType: asked ? rateType : undefined,
    rate: asked && !floating ? asNumber(rate) : undefined,
    base: asked && floating ? asNumber(base) : undefined,
    margin: asked && floating ? asNumber(margin) : undefined,
    term: asked ? asNumber(term) : undefined,
    free: asked ? asNumber(free) : undefined,
  };

  const toSave = () => {
    // The index date says when the rate was last read. Re-saving a loan to fix
    // its label has not re-read anything, so an unchanged rate keeps its date.
    const rateUnchanged = debt?.rateType === "floating" && debt.baseRate === num(base) && debt.margin === num(margin);
    const reviewedAt = rateUnchanged && debt?.rateReviewedAt ? debt.rateReviewedAt : new Date();
    return {
      // Only when both are there: a rate without a term cannot be amortised. On a floating loan the stored rate is the sum of the two
      // parts, so anything reading only that gets the rate in force; the parts are kept beside it so the index can be updated alone.
      interestRate: isLoanEntry && allInRate > 0 ? allInRate : undefined,
      termMonths: isLoanEntry ? termValue : undefined,
      interestFreeMonths: isLoanEntry && freeValue > 0 ? freeValue : undefined,
      rateType: isLoanEntry && floating ? ("floating" as const) : undefined,
      baseRate: isLoanEntry && floating ? num(base) : undefined,
      margin: isLoanEntry && floating ? num(margin) : undefined,
      rateReviewedAt: isLoanEntry && floating ? reviewedAt : undefined,
    };
  };

  return {
    withInterest,
    setWithInterest,
    setRateType,
    boxes: { rate, setRate, base, setBase, margin, setMargin, term, setTerm, free, setFree },
    floating,
    base: num(base),
    margin: num(margin),
    allInRate,
    termValue,
    freeValue,
    isLoanEntry,
    instalment,
    typed,
    toSave,
  };
}

export type LoanTerms = ReturnType<typeof useLoanTerms>;
