import type { useFormik } from "formik";
import { Alert, Col, FormFeedback, FormGroup, FormText, Input, Label, Row } from "reactstrap";
import { useTranslation } from "react-i18next";
import { DateField } from "../../shared/components/DateField";
import { DayPicker } from "../../shared/components/DayPicker";
import { EveryPicker } from "../../shared/components/EveryPicker";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { SelectField } from "../../shared/components/SelectField";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { dateFormat, formatMonthName } from "../../shared/utils/dates";
import { validationMessage } from "../../shared/utils/validationMessage";
import { instalmentsOf, type BillFormValues } from "./billForm";

/** Weekday and month names in the active locale. */
function useDateNames(locale: string) {
  const weekdays = Array.from({ length: 7 }, (_, d) => dateFormat("weekday", locale).format(new Date(2024, 0, 7 + d)));
  // A list of months names them; it does not date anything with them.
  const months = Array.from({ length: 12 }, (_, m) => formatMonthName(new Date(2020, m, 1), locale));
  return { weekdays, months };
}

/** The bill form's «Πότε»: how often, from when, in how many instalments, and the day it is expected. */
export function BillWhenStep({ form, unfits }: { form: ReturnType<typeof useFormik<BillFormValues>>; unfits?: string | false | null }) {
  const { t, i18n } = useTranslation();
  const { format: formatCurrency } = useCurrencyConverter();
  const { weekdays, months } = useDateNames(i18n.resolvedLanguage ?? "en");
  const { frequency } = form.values;
  const intervalCount = Math.max(1, Number(form.values.intervalCount) || 1);
  const { canSplit, count: installmentCount, spacings: spacingOptions, spacing } = instalmentsOf(form.values);

  return (
    <>
      {/* «Κάθε πότε»: a number and a unit, both from lists, on one row. */}
      <FormGroup className="mb-0">
        <EveryPicker
          id="bill-every"
          required
          label={t("bills.wizard.everyLabel")}
          unitAria={t("bills.wizard.everyUnit")}
          unit={frequency}
          count={intervalCount}
          unitText={(u, n) => t(u === "weekly" ? "bills.intervalWeeks" : u === "yearly" ? "bills.intervalYears" : "bills.intervalMonths", { count: n })}
          onChange={(u, n) => {
            void form.setFieldValue("frequency", u);
            // A weekday is not a day of the month: the old answer means something else there.
            if ((u === "weekly") !== (frequency === "weekly")) void form.setFieldValue("dueDay", "");
            void form.setFieldValue("intervalCount", n);
          }}
          invalid={!!(form.touched.intervalCount && form.errors.intervalCount)}
        />
        <FormText className="small">{t("bills.intervalHint")}</FormText>
        {unfits && (
          <Alert color="warning" className="py-2 mt-2 mb-0 small">
            {unfits}
          </Alert>
        )}
      </FormGroup>

      <Row className="g-3 mt-0">
        {/* Anchor only matters once a cycle spans more than one period */}
        {intervalCount > 1 && (
          <Col xs={12}>
            <FormGroup className="mb-0">
              <Label className="small fw-medium" for="bill-anchor-month">
                {t("bills.startingFrom")}
              </Label>
              {/* Month mode of the app's own calendar: the browser's month picker differs on every phone. Same "YYYY-MM" value. */}
              <DateField month id="bill-anchor-month" name="anchorMonth" value={form.values.anchorMonth} onChange={(value) => form.setFieldValue("anchorMonth", value)} />
              <FormText className="small">{t("bills.startingFromHint")}</FormText>
            </FormGroup>
          </Col>
        )}
      </Row>

      {/* A bill that begins later — a tax from next year: nothing before it is owed. */}
      <FormGroup className="mt-3 mb-0">
        <Label className="small fw-medium" for="bill-starts-on">
          {t("bills.startsOn")}
        </Label>
        <DateField month clearable id="bill-starts-on" name="startsOn" value={form.values.startsOn} onChange={(value) => form.setFieldValue("startsOn", value ?? "")} placeholder={t("bills.startsOnPlaceholder")} />
        <FormText className="small">{t("bills.startsOnHint")}</FormText>
      </FormGroup>

      {/* Instalments — a gym year of 360 taken as three monthly payments */}
      {canSplit && (
        <Row className="g-3 mt-0">
          <Col xs={12} sm={installmentCount > 1 && spacingOptions.length > 1 ? 6 : 12}>
            <FormGroup className="mb-0">
              <Label className="small fw-medium">
                {t("bills.installments")}
                <RequiredMark />
              </Label>
              <div className="input-group">
                <Input
                  type="number"
                  name="installmentCount"
                  aria-required
                  min={1}
                  max={12}
                  step={1}
                  value={form.values.installmentCount}
                  onChange={form.handleChange}
                  onBlur={form.handleBlur}
                  invalid={!!(form.touched.installmentCount && form.errors.installmentCount)}
                />
                <span className="input-group-text">{t("bills.installmentsUnit")}</span>
              </div>
              {form.touched.installmentCount && form.errors.installmentCount && (
                <FormFeedback className="d-block">{validationMessage(form.errors.installmentCount, t)}</FormFeedback>
              )}
              <FormText className="small">
                {installmentCount > 1 && Number(form.values.amount) > 0
                  ? t(spacing > 1 ? "bills.installmentSplitEvery" : "bills.installmentSplit", {
                      count: installmentCount,
                      amount: formatCurrency(Number(form.values.amount) / installmentCount),
                      months: spacing,
                    })
                  : t("bills.installmentsHint")}
              </FormText>
            </FormGroup>
          </Col>

          {/* Monthly is usual but not universal — insurance is routinely
              taken quarterly. Only spacings the period can hold are offered. */}
          {installmentCount > 1 && spacingOptions.length > 1 && (
            <Col xs={12} sm={6}>
              <FormGroup className="mb-0">
                <Label className="small fw-medium" for="bill-installment-every">{t("bills.installmentEvery")}</Label>
                <SelectField
                  id="bill-installment-every"
                  label={t("bills.installmentEvery")}
                  options={spacingOptions.map((option) => ({ value: option, label: t("bills.installmentEveryOption", { count: option }) }))}
                  value={spacing}
                  onChange={(months) => form.setFieldValue("installmentIntervalMonths", months)}
                />
                <FormText className="small">{t("bills.installmentEveryHint")}</FormText>
              </FormGroup>
            </Col>
          )}
        </Row>
      )}

      {/* Due-date hint — depends on frequency */}
      <Row className="g-3 mt-0">
        {frequency === "weekly" && (
          <Col xs={12}>
            <FormGroup className="mb-0">
              <Label className="small fw-medium" for="bill-weekday">{t("bills.expectedWeekday")}</Label>
              <SelectField<number | "">
                id="bill-weekday"
                searchable={false}
                label={t("bills.expectedWeekday")}
                options={[{ value: "", label: "—" }, ...weekdays.map((d, i) => ({ value: i, label: d }))]}
                value={form.values.dueDay}
                onChange={(day) => form.setFieldValue("dueDay", day)}
              />
            </FormGroup>
          </Col>
        )}

        {frequency === "monthly" && (
          <Col xs={12}>
            <FormGroup className="mb-0">
              <Label className="small fw-medium" id="bill-due-day-label">{t("bills.expectedDayOfMonth")}</Label>
              <DayPicker id="bill-due-day" aria-labelledby="bill-due-day-label bill-due-day" clearable value={form.values.dueDay} onChange={(v) => form.setFieldValue("dueDay", v === "" ? "" : Number(v))} />
              <FormText className="small">{t("bills.wizard.lastDayHint")}</FormText>
            </FormGroup>
          </Col>
        )}

        {frequency === "yearly" && (
          <>
            <Col xs={7}>
              <FormGroup className="mb-0">
                <Label className="small fw-medium" for="bill-due-month">{t("bills.expectedMonth")}</Label>
                <SelectField<number | "">
                  id="bill-due-month"
                  label={t("bills.expectedMonth")}
                  options={[{ value: "", label: "—" }, ...months.map((m, i) => ({ value: i, label: m }))]}
                  value={form.values.dueMonth}
                  onChange={(month) => form.setFieldValue("dueMonth", month)}
                />
              </FormGroup>
            </Col>
            <Col xs={5}>
              <FormGroup className="mb-0">
                <Label className="small fw-medium" id="bill-due-yday-label">{t("bills.day")}</Label>
                <DayPicker id="bill-due-yday" aria-labelledby="bill-due-yday-label bill-due-yday" clearable value={form.values.dueDay} onChange={(v) => form.setFieldValue("dueDay", v === "" ? "" : Number(v))} />
              </FormGroup>
            </Col>
          </>
        )}
      </Row>

    </>
  );
}
