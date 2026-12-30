import type { useFormik } from "formik";
import { Col, FormFeedback, FormGroup, FormText, Input, Label, Row } from "reactstrap";
import { useTranslation } from "react-i18next";
import { DateField } from "../../shared/components/DateField";
import { MonthPicks } from "../../shared/components/MonthRunGrid";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { parseISOMonth } from "../../shared/utils/dates";
import { validationMessage } from "../../shared/utils/validationMessage";
import { draftBill, pauseFromValues, type BillFormValues } from "./billForm";
import { chargedShare, monthlyEquivalent, yearlyPauseMonths } from "./billsUtils";
import { YesNoError } from "./YesNoError";

/** The bill form's «Λεπτομέρειες»: the days there are to pay it, its pause, and a note. */
export function BillExtrasStep({ form }: { form: ReturnType<typeof useFormik<BillFormValues>> }) {
  const { t } = useTranslation();
  const { convertToBase, baseCurrency, displayCurrency, format: formatCurrency } = useCurrencyConverter();

  // What the pause will do, before it is saved: worked out with the functions the list uses afterwards, so they cannot drift.
  const draftPause = pauseFromValues(form.values);
  const pausePreview = (() => {
    if (!draftPause) return undefined;
    if (!draftPause.to && !draftPause.months) return t("bills.pausePreviewForever");
    if (!draftPause.yearly) {
      const from = parseISOMonth(draftPause.from)!;
      const to = parseISOMonth(draftPause.to ?? "")!;
      const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() + 1;
      return months > 0 ? t("bills.pausePreviewStretch", { count: months }) : undefined;
    }

    const typed = Number(form.values.amount);
    if (!Number.isFinite(typed) || typed <= 0) return t("bills.pausePreviewYearlyNoAmount");
    const amountInBase = baseCurrency === displayCurrency ? typed : convertToBase(typed);
    const draft = draftBill(form.values, amountInBase);
    const full = monthlyEquivalent(draft);
    return t("bills.pausePreviewYearly", { average: formatCurrency(full * chargedShare(draft)), full: formatCurrency(full) });
  })();

  return (
    <>
      {/* Payment window: "the bill arrived" against "the money must be there". Nothing else on the screen tells the two apart. */}
      <YesNoChoice
        className="mb-0"
        required
        question={t("bills.qGrace")}
        questionHint={t("bills.hasGraceHint")}
        value={form.values.hasGrace}
        onChange={(yes) => {
          form.setFieldValue("hasGrace", yes);
          if (!yes) form.setFieldValue("graceDays", "");
        }}
      >
        <FormGroup className="mb-0">
          <Label className="small fw-medium">
            {t("bills.graceDays")}
            <RequiredMark />
          </Label>
          <div className="input-group">
            <Input
              type="number"
              name="graceDays"
              aria-required
              min={1}
              max={120}
              step={1}
              placeholder="25"
              value={form.values.graceDays}
              onChange={form.handleChange}
              onBlur={form.handleBlur}
              invalid={!!(form.touched.graceDays && form.errors.graceDays)}
            />
            <span className="input-group-text">{t("bills.daysUnit")}</span>
            <FormFeedback>{validationMessage(form.errors.graceDays, t)}</FormFeedback>
          </div>
          <FormText className="small">{t("bills.graceDaysHint")}</FormText>
        </FormGroup>
      </YesNoChoice>
      <YesNoError form={form} name="hasGrace" />

      <YesNoChoice className="mt-3 mb-0" required question={t("bills.qPause")} questionHint={t("bills.hasPauseHint")} value={form.values.hasPause} onChange={(yes) => form.setFieldValue("hasPause", yes)}>
        <div>
          {/* Chosen before the dates, because it decides which dates there are. */}
          <FormGroup check className="mb-1">
            <Input type="radio" id="pause-stretch" name="pauseKind" value="stretch" checked={form.values.pauseKind === "stretch"} onChange={() => form.setFieldValue("pauseKind", "stretch")} />
            <Label check for="pause-stretch" className="small">
              {t("bills.pauseStretch")}
            </Label>
          </FormGroup>
          <FormGroup check className="mb-2">
            <Input type="radio" id="pause-forever" name="pauseKind" value="forever" checked={form.values.pauseKind === "forever"} onChange={() => form.setFieldValue("pauseKind", "forever")} />
            <Label check for="pause-forever" className="small">
              {t("bills.pauseForever")}
            </Label>
          </FormGroup>

          <Row className="g-2">
            <Col xs={form.values.pauseKind === "stretch" && !form.values.pauseYearly ? 6 : 12}>
              <FormGroup className="mb-0">
                <Label className="small fw-medium">
                  {t("bills.pauseFrom")}
                  <RequiredMark />
                </Label>
                <DateField
                  month
                  small
                  name="pauseFrom"
                  value={form.values.pauseFrom}
                  onChange={(value) => form.setFieldValue("pauseFrom", value)}
                  invalid={!!(form.touched.pauseFrom && form.errors.pauseFrom)}
                />
                {form.touched.pauseFrom && form.errors.pauseFrom && <div className="invalid-feedback d-block">{t(form.errors.pauseFrom)}</div>}
              </FormGroup>
            </Col>
            {form.values.pauseKind === "stretch" && !form.values.pauseYearly && (
              <Col xs={6}>
                <FormGroup className="mb-0">
                  <Label className="small fw-medium">
                    {t("bills.pauseTo")}
                    <RequiredMark />
                  </Label>
                  <DateField
                    month
                    small
                    name="pauseTo"
                    // Never a month before the pause starts.
                    minDate={parseISOMonth(form.values.pauseFrom) ?? undefined}
                    value={form.values.pauseTo}
                    onChange={(value) => {
                      form.setFieldValue("pauseTo", value);
                      form.setFieldTouched("pauseTo", true, false);
                    }}
                    invalid={!!(form.touched.pauseTo && form.errors.pauseTo)}
                  />
                  {form.touched.pauseTo && form.errors.pauseTo && <div className="invalid-feedback d-block">{t(form.errors.pauseTo)}</div>}
                </FormGroup>
              </Col>
            )}
          </Row>

          {form.values.pauseKind === "stretch" && (
            <FormGroup check className="mt-2 mb-0">
              <Input type="checkbox" id="pause-yearly" name="pauseYearly" checked={form.values.pauseYearly} onChange={(e) => form.setFieldValue("pauseYearly", e.target.checked)} />
              <Label check for="pause-yearly" className="small">
                {t("bills.pauseYearly")}
              </Label>
            </FormGroup>
          )}

          {/* Every year: the months off, picked one by one; they need not touch. */}
          {form.values.pauseKind === "stretch" && form.values.pauseYearly && (
            <FormGroup className="mt-2 mb-0">
              <Label className="small fw-medium">
                {t("bills.pauseWhichMonths")}
                <RequiredMark />
              </Label>
              <MonthPicks
                months={form.values.pauseMonths ?? yearlyPauseMonths({ from: form.values.pauseFrom, to: form.values.pauseTo })}
                onChange={(months) => {
                  form.setFieldValue("pauseMonths", months);
                  form.setFieldTouched("pauseMonths", true, false);
                }}
                label={t("bills.pauseWhichMonths")}
              />
              {form.touched.pauseMonths && form.errors.pauseMonths && <div className="invalid-feedback d-block">{t(String(form.errors.pauseMonths))}</div>}
            </FormGroup>
          )}

          {pausePreview && (
            <p className="small text-body-secondary mb-0 mt-2 px-2 py-2 rounded" style={{ background: "var(--color-background-secondary)" }}>
              {pausePreview}
            </p>
          )}
        </div>
      </YesNoChoice>
      <YesNoError form={form} name="hasPause" />

      <FormGroup className="mt-3 mb-0">
        <Label className="small fw-medium">{t("common.notes")}</Label>
        <Input type="textarea" name="notes" rows={2} placeholder={t("common.optionalNote")} value={form.values.notes} onChange={form.handleChange} onBlur={form.handleBlur} invalid={!!(form.touched.notes && form.errors.notes)} />
        <FormFeedback>{validationMessage(form.errors.notes, t)}</FormFeedback>
      </FormGroup>
    </>
  );
}
