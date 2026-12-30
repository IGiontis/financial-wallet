import { useState } from "react";
import { FormFeedback, Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiCalendar, FiCheck, FiRotateCcw, FiSlash } from "react-icons/fi";
import { DateField } from "../../../shared/components/DateField";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { toISODay } from "../../../shared/utils/dates";
import type { OccurrenceOverride } from "../../plannerPage/plannerActuals";
import { sayAlso } from "../../plannerPage/plannerInputs";
import type { Income, IncomeStatus } from "../incomesUtils";
import type { IncomeFormats } from "../incomeText";
import { ActionList, ActionRow } from "../../../shared/components/ActionList";
import { SteadyScreens } from "../../../shared/components/SteadyScreens";
import { ViewBack } from "../../../shared/components/ViewBack";
import { FORM_MODAL } from "../../../shared/components/formModal";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";
import { asNumber } from "../../../shared/utils/sameValues";
import { currencySymbol } from "../../../shared/utils/currency";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { round2 } from "../../../shared/utils/rounding";

// What can be said about one time only: another day, another amount, or not at all. Written to the Planner's own store.

type Mode = "menu" | "date" | "amount";

export default function ThisTimeSheet({
  income,
  status,
  override,
  formatCurrency,
  f,
  onClose,
  onArrive,
  onSay,
}: {
  income: Income;
  status: IncomeStatus;
  /** What has already been said about this time: a new day or amount is added to it. */
  override: OccurrenceOverride | undefined;
  formatCurrency: (n: number) => string;
  f: IncomeFormats;
  onClose: () => void;
  onArrive: (income: Income, status: IncomeStatus) => void;
  /** Says something about this time, or (`undefined`) takes it back. */
  onSay: (key: string, value: OccurrenceOverride | undefined) => void;
}) {
  const { t } = useTranslation();
  const { convert, convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();
  const sign = currencySymbol(displayCurrency);
  const [mode, setMode] = useState<Mode>("menu");
  const [dateValue, setDateValue] = useState(() => toISODay(status.expectedDate));
  const [amountValue, setAmountValue] = useState(() => String(Number(convert(status.expected).toFixed(2))));
  const typed = Number(amountValue.replace(",", "."));
  // «No change, no Save»: the day or the amount it is already expected with
  // says nothing new about this time.
  const { unchanged: sameDay } = useFormChanged(toISODay(status.expectedDate), dateValue);
  const { unchanged: sameAmount } = useFormChanged(Number(convert(status.expected).toFixed(2)), asNumber(amountValue));

  // Save is always pressable: with the day or the amount missing it refuses, and the field says what it needs.
  const [tried, setTried] = useState(false);
  const say = (value: OccurrenceOverride | undefined) => {
    onSay(status.key, value);
    onClose();
  };

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered size="sm">
      <SteadyScreens step={mode} depth={mode === "menu" ? 0 : 1} />
      <ModalHeader toggle={onClose} tag="div" className="w-100">
        <div className="fw-semibold">
          {mode !== "menu" && <ViewBack onClick={() => setMode("menu")} />}
          {t("incomes.thisTime.title", { name: income.name })}
        </div>
        <div className="text-body-secondary" style={{ fontSize: "var(--fs-text)" }}>
          {f.weekdayDate.format(status.expectedDate)} · {status.approximate ? "≈" : ""}
          {formatCurrency(status.expected)}
        </div>
      </ModalHeader>
      <ModalBody>
        {mode === "date" && (
          <div className="d-flex gap-2 align-items-start">
            <div style={{ flex: 1 }}>
              <DateField value={dateValue} onChange={setDateValue} small invalid={tried && !dateValue} />
              {tried && !dateValue && <div className="invalid-feedback d-block">{t("validation.dateRequired")}</div>}
            </div>
            <ActionButton intent="save" size="sm" disabled={sameDay} onClick={() => (dateValue ? say(sayAlso(override, { date: dateValue })) : setTried(true))}>
              {t("common.save")}
            </ActionButton>
          </div>
        )}
        {mode === "date" && <UnchangedHint show={sameDay} className="d-block mt-1" />}

        {mode === "amount" && (
          <div className="d-flex gap-2 align-items-start">
            <MoneyInput size="sm" value={amountValue} onChange={setAmountValue} ariaLabel={t("incomes.card.otherAmount")} invalid={tried && !(typed > 0)} wrong={!(typed > 0)}>
              <FormFeedback>{t(amountValue.trim() === "" ? "validation.amountRequired" : "validation.amountPositive")}</FormFeedback>
            </MoneyInput>
            <ActionButton intent="save" size="sm" disabled={sameAmount} onClick={() => (typed > 0 ? say(sayAlso(override, { amount: round2(baseCurrency === displayCurrency ? typed : convertToBase(typed)) })) : setTried(true))}>
              {t("common.save")}
            </ActionButton>
          </div>
        )}
        {mode === "amount" && <UnchangedHint show={sameAmount} className="d-block mt-1" />}

        {mode === "menu" && (
          <>
            <ActionList>
              {status.canArrive && (
                <ActionRow
                  icon={<FiCheck />}
                  label={t("incomes.arrive")}
                  onClick={() => {
                    onClose();
                    onArrive(income, status);
                  }}
                />
              )}
              <ActionRow icon={<FiCalendar />} label={t("incomes.card.otherDay")} onClick={() => setMode("date")} />
              <ActionRow icon={sign} label={t("incomes.card.otherAmount")} onClick={() => setMode("amount")} />
              <ActionRow icon={<FiSlash />} label={t("incomes.card.notThisTime")} onClick={() => say({ state: "skipped" })} />
              {status.overridden && <ActionRow icon={<FiRotateCcw />} label={t("incomes.thisTime.undo")} onClick={() => say(undefined)} />}
            </ActionList>
            <p className="text-body-secondary mt-2 mb-0" style={{ fontSize: "var(--fs-small)" }}>
              {t("incomes.card.thisTimeOnly")}
            </p>
          </>
        )}
      </ModalBody>
    </Modal>
  );
}
