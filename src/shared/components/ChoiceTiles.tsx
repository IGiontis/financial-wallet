import type { ReactNode } from "react";
import { FiCheck } from "react-icons/fi";
import styles from "./css/ChoiceTiles.module.css";

export interface ChoiceTile<K extends string> {
  key: K;
  icon?: ReactNode;
  title: ReactNode;
  hint?: ReactNode;
  /** At the row's end: an amount. */
  side?: ReactNode;
  /** Under it: what the amount does. */
  sideHint?: ReactNode;
  sideTone?: "income";
}

/**
 * Answers one under the other, each a tile with its icon, its name and a line of what it means.
 *
 * Three ways, by what a tap does: `onOpen` goes to the next question at once (no answer is marked); `value` + `onPick`
 * marks ONE; `values` + `onPick` marks any number, each with its tick.
 *
 * `compact`: small ones side by side, for answers that are only a name, asked several times in one dialog.
 */
export function ChoiceTiles<K extends string>({
  label,
  choices,
  value,
  values,
  onPick,
  onOpen,
  compact = false,
  required = false,
}: {
  label: string;
  choices: readonly ChoiceTile<K>[];
  value?: K | null;
  values?: readonly K[];
  onPick?: (key: K) => void;
  onOpen?: (key: K) => void;
  compact?: boolean;
  /** The form will not go on without an answer; the star goes on the question. */
  required?: boolean;
}) {
  const many = values !== undefined;
  const role = onOpen ? undefined : many ? "checkbox" : "radio";
  return (
    <div className={`${styles.list} ${compact ? styles.compact : ""}`} role={onOpen || many ? "group" : "radiogroup"} aria-label={label} aria-required={(required && role === "radio") || undefined}>
      {choices.map((choice) => {
        const on = many ? values.includes(choice.key) : value === choice.key;
        return (
          <button key={choice.key} type="button" role={role} aria-checked={role ? on : undefined} className={`${styles.tile} ${on && role ? styles.on : ""}`} onClick={() => (onOpen ?? onPick)?.(choice.key)}>
            {many && (
              <span className={styles.tick} aria-hidden>
                {on && <FiCheck />}
              </span>
            )}
            {choice.icon && (
              <span className={styles.icon} aria-hidden>
                {choice.icon}
              </span>
            )}
            <span className={styles.words}>
              <span className={styles.title}>{choice.title}</span>
              {choice.hint && <span className={styles.hint}>{choice.hint}</span>}
            </span>
            {choice.side && (
              <span className={styles.side}>
                {choice.side}
                {choice.sideHint && (
                  <span className={styles.sideHint} data-tone={choice.sideTone}>
                    {choice.sideHint}
                  </span>
                )}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
