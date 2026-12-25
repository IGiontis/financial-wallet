import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { FiCheck } from "react-icons/fi";
import { useSteadyWindow } from "../../../shared/components/steadyWindow";
import styles from "./css/TransactionWizard.module.css";

/**
 * The numbered step rail every wizard walks (`label` names a form's own steps). A passed step is ✓ and stays
 * clickable — going back to change the category is the correction people make; `open` lets an edit, where every
 * step is filled in, jump forward too. Moving fills or empties the line between the dots, and the dot it reaches
 * turns when the line gets there (the CSS times it). It also keeps the wizard's window steady (`useSteadyWindow`).
 */
export function WizardSteps<Step extends string>({
  steps,
  current,
  onGo,
  label,
  open = false,
  large = false,
}: {
  steps: readonly Step[];
  current: Step;
  onGo: (step: Step) => void;
  label?: (step: Step) => string;
  open?: boolean;
  /** Bigger circles, for a form with only a few steps and room to show them. */
  large?: boolean;
}) {
  const { t } = useTranslation();
  const rail = useRef<HTMLDivElement>(null);
  useSteadyWindow(rail, current);
  const index = steps.indexOf(current);
  const nameOf = (step: Step) => (label ? label(step) : t(`transactions.wizard.${step}`));
  const many = steps.length > 3;

  // Every step shows its word at every width: the rail is there to show the whole path before starting.
  return (
    <div ref={rail} className={`${styles.steps} ${large ? styles.stepsLarge : ""} ${many ? styles.stepsMany : ""}`} aria-label={t("transactions.wizard.stepOf", { current: index + 1, total: steps.length })}>
      {steps.map((step, i) => (
        // An unreached step is inert rather than hidden, so the length of the path shows from the first screen.
        <button
          key={step}
          type="button"
          className={`${styles.step} ${i === index ? styles.stepCurrent : ""} ${i < index ? styles.stepDone : ""}`}
          disabled={open ? i === index : i >= index}
          aria-current={i === index ? "step" : undefined}
          onClick={() => onGo(step)}
        >
          {i > 0 && <span className={`${styles.stepLine} ${i <= index ? styles.stepLineDone : ""}`} aria-hidden />}
          <span className={styles.stepDot}>
            <span className={styles.stepNum}>{i + 1}</span>
            <FiCheck className={styles.stepCheck} aria-hidden />
          </span>
          {/* `title` so a cut word can still be read on a desktop; the button's text is the whole word either way. */}
          <span className={styles.stepLabel} title={nameOf(step)}>
            {nameOf(step)}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * Which way the money goes, said in one word.
 *
 * Carried through every step after the first: once the type stops being a
 * screen of its own it stops being on screen at all, and "which of these two
 * lists am I looking at" is not a question a category grid answers on its own.
 */
export function TypeBadge({ type }: { type: "income" | "expense" }) {
  const { t } = useTranslation();
  const token = type === "income" ? "income" : "expense";

  return (
    <span
      className="badge rounded-pill"
      style={{
        background: `color-mix(in srgb, var(--color-${token}) 14%, transparent)`,
        color: `var(--color-${token})`,
        fontWeight: 600,
      }}
    >
      {t(type === "income" ? "transactions.income" : "transactions.expense")}
    </span>
  );
}
