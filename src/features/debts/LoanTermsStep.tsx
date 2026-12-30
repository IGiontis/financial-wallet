import { FormGroup, Input, InputGroup, InputGroupText, Label } from "reactstrap";
import { useTranslation } from "react-i18next";
import { DecimalInput } from "../../shared/components/DecimalInput";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import segmented from "../../shared/css/Segmented.module.css";
import wiz from "../../shared/css/Wizard.module.css";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { RateHelpButton } from "./RateExplainer";
import styles from "./css/DebtsPage.module.css";
import type { LoanTerms } from "./useLoanTerms";

/** «Έχει τόκο ή δόσεις;»: the question, the loan's figures under «Ναι», and what they cost before anything is saved. */
export function LoanTermsStep({ loan, total, interest }: { loan: LoanTerms; total: number; interest: number }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format: formatCurrency } = useCurrencyConverter();
  const pct = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  const { withInterest, setWithInterest, setRateType, floating, allInRate, freeValue, isLoanEntry, instalment } = loan;
  const { rate, setRate, base, setBase, margin, setMargin, term, setTerm, free, setFree } = loan.boxes;

  // The two cells that appear in both layouts, written once.
  const termField = (
    <FormGroup className="flex-fill">
      <Label className="small fw-medium" for="debt-term">
        {t("debts.termMonths")}
      </Label>
      <InputGroup>
        <Input id="debt-term" type="number" min={1} step="1" inputMode="numeric" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="60" />
        <InputGroupText>{t("debts.monthsUnit")}</InputGroupText>
      </InputGroup>
    </FormGroup>
  );

  const freeField = (
    <FormGroup className="flex-fill">
      <Label className="small fw-medium" for="debt-free">
        {t("debts.interestFree")}
      </Label>
      <InputGroup>
        <Input id="debt-free" type="number" min={0} step="1" inputMode="numeric" value={free} onChange={(e) => setFree(e.target.value)} placeholder="0" />
        <InputGroupText>{t("debts.monthsUnit")}</InputGroupText>
      </InputGroup>
    </FormGroup>
  );

  return (
    <YesNoChoice
      required
      question={t("debts.addWizard.titleInterest")}
      hideQuestion
      value={withInterest}
      onChange={setWithInterest}
      yesLabel={t("debts.addWizard.interestYes")}
      yesHint={t("debts.addWizard.interestYesHint")}
      noLabel={t("debts.addWizard.interestNo")}
      noHint={t("debts.addWizard.interestNoHint")}
      className="mb-0"
    >
      {/* Fixed or floating, before any figure is typed: a floating loan recorded as fixed would promise a payment the bank never did. */}
      <div className={`${segmented.group} ${segmented.even} mb-1`} role="group" aria-label={t("debts.addWizard.rateType")}>
        <button type="button" className={`${segmented.item} ${!floating ? segmented.active : ""}`} aria-pressed={!floating} onClick={() => setRateType("fixed")}>
          {t("debts.rateFixed")}
        </button>
        <button type="button" className={`${segmented.item} ${floating ? segmented.active : ""}`} aria-pressed={floating} onClick={() => setRateType("floating")}>
          {t("debts.rateFloating")}
        </button>
      </div>
      <div className="small text-body-secondary mb-2">
        {t("debts.rateTypeHint")}
        <RateHelpButton formatCurrency={formatCurrency} locale={lang} />
      </div>

      {/* Two fields to a row, never three: at 375px a third squeezes the number inputs until "300" cannot be read. */}
      {floating ? (
        <>
          <div className="d-flex gap-2">
            <FormGroup className="flex-fill">
              <Label className="small fw-medium" for="debt-base">
                {t("debts.baseRate")}
              </Label>
              <InputGroup>
                <DecimalInput id="debt-base" allowNegative value={base} onChange={setBase} placeholder="2,4" />
                <InputGroupText>%</InputGroupText>
              </InputGroup>
            </FormGroup>

            <FormGroup className="flex-fill">
              <Label className="small fw-medium" for="debt-margin">
                {t("debts.margin")}
              </Label>
              <InputGroup>
                <DecimalInput id="debt-margin" value={margin} onChange={setMargin} placeholder="1,2" />
                <InputGroupText>%</InputGroupText>
              </InputGroup>
            </FormGroup>
          </div>

          <div className="d-flex gap-2">
            {termField}
            {freeField}
          </div>
        </>
      ) : (
        <>
          <div className="d-flex gap-2">
            <FormGroup className="flex-fill">
              <Label className="small fw-medium" for="debt-rate">
                {t("debts.interestRate")}
              </Label>
              <InputGroup>
                <DecimalInput id="debt-rate" value={rate} onChange={setRate} placeholder="7" />
                <InputGroupText>%</InputGroupText>
              </InputGroup>
            </FormGroup>
            {termField}
          </div>

          <div className="d-flex gap-2">
            {freeField}
            <div className="flex-fill" />
          </div>
        </>
      )}
      <small className="text-body-secondary d-block mb-2">{t("debts.interestFreeHint")}</small>
      {!isLoanEntry && <div className={`${wiz.wizNote} mb-2`}>{t("debts.addWizard.noTermNote")}</div>}

      {instalment > 0 && (
        <div className={styles.loanPreview}>
          <span className={styles.loanPreviewAmount}>
            {t("debts.instalmentIs", { amount: formatCurrency(instalment) })}
            {floating && <span className={styles.loanPreviewNote}> · {t("debts.atTodaysRate")}</span>}
          </span>
          <span className={styles.loanPreviewCost}>{t("debts.loanCost", { total: formatCurrency(total), interest: formatCurrency(interest) })}</span>
          {floating && <span className={styles.loanPreviewCost}>{t("debts.rateParts", { base: pct.format(loan.base), margin: pct.format(loan.margin) })} = {pct.format(allInRate)}%</span>}
          {freeValue > 0 && allInRate > 0 && <span className={styles.loanPreviewCost}>{t("debts.freeThenCharged", { free: freeValue, rate: pct.format(allInRate) })}</span>}
        </div>
      )}
    </YesNoChoice>
  );
}
