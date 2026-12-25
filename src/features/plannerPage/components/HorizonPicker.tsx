import { useState } from "react";
import { FormFeedback, Input, Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiMoreHorizontal } from "react-icons/fi";

import { asHorizon, MAX_HORIZON_MONTHS, MIN_HORIZON_MONTHS, PLANNER_HORIZONS, THIS_MONTH, type PlannerHorizon } from "../plannerUtils";
import styles from "../css/PlannerPage.module.css";
import pills from "../../../shared/css/LengthPills.module.css";
import { FORM_MODAL } from "../../../shared/components/formModal";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";
import { dateFormat } from "../../../shared/utils/dates";

/** The pills a phone shows; the rest of `PLANNER_HORIZONS` sits behind "⋯" there. */
const PHONE_HORIZONS: readonly number[] = [THIS_MONTH, 1, 3, 6, 12];

interface HorizonPickerProps {
  horizon: PlannerHorizon;
  onChange: (horizon: PlannerHorizon) => void;
  /** Names the "this month" pill after the month itself. */
  now?: Date;
  locale?: string;
}

/**
 * How far ahead to look.
 *
 * Six offered lengths and a way to type any other. It used to be four fixed
 * names, which meant "what do the next three years look like?" was not a
 * question the page could be asked — though the answer was never a different
 * calculation, only a different number.
 *
 * A horizon that is not one of the six still gets a pill of its own rather than
 * leaving the row with nothing selected while the figures below it plainly
 * belong to something.
 *
 * On a phone only the first four are pills: «1μ 3μ 6μ 1χρ ⋯». Six pills and
 * the "⋯" filled the row edge to edge, and the two and three years are the
 * rarest asks — they wait inside "⋯", one tap away, with any other length.
 */
export function HorizonPicker({ horizon, onChange, now = new Date(), locale }: HorizonPickerProps) {
  const { t, i18n } = useTranslation();
  // "Οκτ" for only this month — first, before "1μ", which runs into the next.
  // Whole years read as years; everything else reads as months.
  const monthName = dateFormat("monthShort", locale ?? i18n.resolvedLanguage ?? "en").format(now);
  const label = (months: number) => (months === THIS_MONTH ? monthName : months >= 12 && months % 12 === 0 ? t("planner.horizonYears", { count: months / 12 }) : t("planner.horizonMonths", { count: months }));
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");

  const current = asHorizon(horizon);
  const offered = [THIS_MONTH, ...(PLANNER_HORIZONS.includes(current) || current === THIS_MONTH ? PLANNER_HORIZONS : [...PLANNER_HORIZONS, current].sort((a, b) => a - b))];

  const months = parseInt(typed, 10);
  const valid = Number.isFinite(months) && months >= MIN_HORIZON_MONTHS && months <= MAX_HORIZON_MONTHS;
  // «No change, no Save»: the length already in use is no change.
  const { unchanged } = useFormChanged(current, valid ? asHorizon(months) : undefined);

  // Save is always pressable (R45): pressed with no length, or one out of
  // range, it refuses and the field says what it needs.
  const [tried, setTried] = useState(false);
  const problem = !Number.isFinite(months) ? "validation.required" : months < MIN_HORIZON_MONTHS ? "validation.atLeast" : months > MAX_HORIZON_MONTHS ? "validation.atMost" : "";
  // However it closes, the next time it opens it is empty.
  const close = () => {
    setAsking(false);
    setTyped("");
    setTried(false);
  };
  const commit = () => {
    if (!valid) return setTried(true);
    if (unchanged) return;
    onChange(asHorizon(months));
    close();
  };

  return (
    <>
      <div className={pills.row} role="group" aria-label={t("planner.horizonLabel")}>
        {offered.map((option) => (
          <button
            key={option}
            type="button"
            // The long ones only from a tablet up, unless one of them is the horizon in use.
            className={`${pills.pill} ${current === option ? pills.on : ""} ${PHONE_HORIZONS.includes(option) || current === option ? "" : "d-none d-md-inline-block"}`}
            aria-pressed={current === option}
            onClick={() => onChange(option)}
            title={option === THIS_MONTH ? t("planner.horizonThisMonth") : undefined}
            aria-label={option === THIS_MONTH ? t("planner.horizonThisMonth") : undefined}
          >
            {label(option)}
          </button>
        ))}

        <button type="button" className={pills.pill} onClick={() => setAsking(true)} aria-label={t("planner.horizonCustom")} title={t("planner.horizonCustom")}>
          <FiMoreHorizontal size={14} aria-hidden />
        </button>
      </div>

      {asking && (
        <Modal {...FORM_MODAL} isOpen toggle={close} centered size="sm">
          <ModalHeader toggle={close}>
            {t("planner.horizonCustom")}
          </ModalHeader>
          <ModalBody className="pt-2" onKeyDown={(e) => e.key === "Enter" && commit()}>
            {/* The lengths a phone has no pill for, as one tap each. */}
            <div className="d-flex flex-wrap gap-2 mb-3">
              {PLANNER_HORIZONS.filter((option) => !PHONE_HORIZONS.includes(option)).map((option) => (
                <ActionButton
                  key={option}
                  size="sm"
                  intent={current === option ? "confirm" : "secondary"}
                  onClick={() => {
                    onChange(option);
                    close();
                  }}
                >
                  {label(option)}
                </ActionButton>
              ))}
            </div>
            <label className={styles.fieldLabel} htmlFor="horizon-months">
              {t("planner.horizonMonthsLabel")}
            </label>
            <Input
              id="horizon-months"
              autoFocus
              type="number"
              inputMode="numeric"
              min={MIN_HORIZON_MONTHS}
              max={MAX_HORIZON_MONTHS}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={String(current)}
              invalid={tried && !valid}
            />
            {problem && <FormFeedback>{t(problem, { count: months < MIN_HORIZON_MONTHS ? MIN_HORIZON_MONTHS : MAX_HORIZON_MONTHS })}</FormFeedback>}
            <p className={styles.fieldHint}>{t("planner.horizonHint", { max: MAX_HORIZON_MONTHS, years: MAX_HORIZON_MONTHS / 12 })}</p>
          </ModalBody>
          <ModalFooter>
            <UnchangedHint show={unchanged} className="me-auto" />
            <ActionButton intent="cancel" onClick={close}>
              {t("common.cancel")}
            </ActionButton>
            <ActionButton intent="save" onClick={commit} disabled={unchanged}>
              {t("common.save")}
            </ActionButton>
          </ModalFooter>
        </Modal>
      )}
    </>
  );
}

export default HorizonPicker;
