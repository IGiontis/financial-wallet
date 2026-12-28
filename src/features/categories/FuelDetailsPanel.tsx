import { FormGroup, Label, Input, FormFeedback, Row, Col } from "reactstrap";
import { DecimalInput } from "../../shared/components/DecimalInput";
import { useTranslation } from "react-i18next";
import type { FuelType } from "../../shared/types/IndexTypes";
import { localeUpperCase } from "../../shared/utils/upperCase";
import { validationMessage } from "../../shared/utils/validationMessage";
import { FUEL_TYPES, getUnitLabel } from "./fuelTypes";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { SelectField } from "../../shared/components/SelectField";
import fieldPair from "../../shared/css/FieldPair.module.css";

interface FuelDetailsPanelProps {
  fuelType: FuelType | "";
  pricePerUnit: number | "";
  quantity: number | "";
  odometer: number | "";
  place: string;
  errors: Partial<{
    fuelType: string;
    pricePerUnit: string;
    quantity: string;
    odometer: string;
    place: string;
  }>;
  touched: Partial<{
    fuelType: boolean;
    pricePerUnit: boolean;
    quantity: boolean;
    odometer: boolean;
    place: boolean;
  }>;
  setFieldValue: (field: string, value: string | number) => void;
  setFieldTouched: (field: string, touched?: boolean) => void;
}

export function FuelDetailsPanel({ fuelType, pricePerUnit, quantity, odometer, place, errors, touched, setFieldValue, setFieldTouched }: FuelDetailsPanelProps) {
  const { t, i18n } = useTranslation();
  // The total is worked out in the display currency, so it is shown as it is.
  const money = useCurrencyConverter();
  const unit = getUnitLabel(fuelType);
  const totalCost = pricePerUnit !== "" && quantity !== "" ? Number(pricePerUnit) * Number(quantity) : null;

  return (
    <div
      style={{
        marginTop: 16,
        padding: "12px 14px",
        background: "color-mix(in srgb, var(--bs-primary) 6%, var(--color-surface))",
        borderRadius: "var(--radius-card)",
        border: "1px solid color-mix(in srgb, var(--bs-primary) 25%, transparent)",
      }}
    >
      <p style={{ fontSize: "var(--fs-small)", fontWeight: 600, color: "var(--bs-primary)", marginBottom: 12, letterSpacing: "0.05em" }}>⛽ {localeUpperCase(t("transactions.fuelDetails"), i18n.resolvedLanguage)}</p>

      {/* Fuel type + Place */}
      <Row className="g-3">
        <Col xs={6}>
          <FormGroup className="mb-0">
            <Label for="fuel-type" style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("transactions.fuelType")}
              <RequiredMark />
            </Label>
            <SelectField<FuelType | "">
              id="fuel-type"
              label={t("transactions.fuelType")}
              required
              options={[{ value: "", label: t("transactions.fuelTypeSelect") }, ...FUEL_TYPES.map((ft) => ({ value: ft.value, label: t(ft.labelKey) }))]}
              value={fuelType}
              // A stored type outside the list is shown as it is.
              placeholder={fuelType}
              onChange={(next) => setFieldValue("fuelType", next)}
              onBlur={() => setFieldTouched("fuelType", true)}
              invalid={!!(touched.fuelType && errors.fuelType)}
            />
            <FormFeedback>{validationMessage(errors.fuelType, t)}</FormFeedback>
          </FormGroup>
        </Col>
        <Col xs={6}>
          <FormGroup className="mb-0">
            <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("transactions.place")}</Label>
            <Input
              type="text"
              placeholder={t("transactions.placePlaceholder")}
              value={place}
              onChange={(e) => setFieldValue("place", e.target.value)}
              onBlur={() => setFieldTouched("place", true)}
              invalid={!!(touched.place && errors.place)}
            />
            <FormFeedback>{validationMessage(errors.place, t)}</FormFeedback>
          </FormGroup>
        </Col>
      </Row>

      {/* Price per unit + Quantity */}
      <Row className={`g-3 mt-0 ${fieldPair.pair}`}>
        <Col xs={6}>
          <FormGroup className="mb-0">
            <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
              {t("transactions.pricePerUnitLabel", { unit })}
              <RequiredMark />
            </Label>
            {/* A pump price has three decimals. */}
            <MoneyInput
              required
              min={0.001}
              placeholder="0,000"
              value={pricePerUnit}
              onChange={(v) => setFieldValue("pricePerUnit", v === "" ? "" : Number(v))}
              onBlur={() => setFieldTouched("pricePerUnit", true)}
              invalid={!!(touched.pricePerUnit && errors.pricePerUnit)}
            >
              <FormFeedback>{validationMessage(errors.pricePerUnit, t)}</FormFeedback>
            </MoneyInput>
          </FormGroup>
        </Col>
        <Col xs={6}>
          <FormGroup className="mb-0">
            <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("transactions.quantityFilled", { unit })}
              <RequiredMark />
            </Label>
            <DecimalInput
              aria-required
              placeholder="0,00"
              value={quantity}
              onChange={(v) => setFieldValue("quantity", v === "" ? "" : Number(v))}
              onBlur={() => setFieldTouched("quantity", true)}
              invalid={!!(touched.quantity && errors.quantity)}
            />
            <FormFeedback>{validationMessage(errors.quantity, t)}</FormFeedback>
          </FormGroup>
        </Col>
      </Row>

      {/* Odometer + Auto-total */}
      <Row className="g-3 mt-0">
        <Col xs={6}>
          <FormGroup className="mb-0">
            <Label style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>{t("transactions.odometer")} (km)</Label>
            <Input
              type="number"
              min={0}
              step={1}
              placeholder={t("transactions.odometerPlaceholder")}
              value={odometer}
              onChange={(e) => setFieldValue("odometer", e.target.value === "" ? "" : Number(e.target.value))}
              onBlur={() => setFieldTouched("odometer", true)}
              invalid={!!(touched.odometer && errors.odometer)}
            />
            <FormFeedback>{validationMessage(errors.odometer, t)}</FormFeedback>
          </FormGroup>
        </Col>
        {totalCost !== null && (
          <Col xs={6} className="d-flex align-items-end">
            <div
              style={{
                background: "color-mix(in srgb, var(--bs-primary) 10%, transparent)",
                border: "1px solid color-mix(in srgb, var(--bs-primary) 28%, transparent)",
                borderRadius: "var(--radius-tile)",
                padding: "8px 12px",
                width: "100%",
              }}
            >
              <p style={{ fontSize: "var(--fs-caption)", color: "var(--bs-primary)", margin: 0, fontWeight: 500 }}>{t("transactions.fuelTotalAuto")}</p>
              <p style={{ fontSize: "var(--fs-lead)", fontWeight: 700, color: "var(--bs-primary)", margin: 0 }}>
                {money.format(totalCost, money.displayCurrency)}
              </p>
            </div>
          </Col>
        )}
      </Row>
    </div>
  );
}
