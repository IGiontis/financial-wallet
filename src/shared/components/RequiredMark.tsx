import styles from "./css/RequiredMark.module.css";

/**
 * The «required» star, straight after the label's text (`<YesNoChoice required …>` draws its own). Only where the form's
 * validation refuses to go on without an answer. For the eye only: a screen reader hears «required» from the field's
 * `aria-required`. Not `.text-danger`, which reads as an error already showing. `required-mark` is a hook for tests.
 */
export function RequiredMark() {
  return <span className={`required-mark ms-1 ${styles.mark}`} aria-hidden="true" />;
}
