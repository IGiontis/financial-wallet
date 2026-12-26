import type { FocusEvent } from "react";

/**
 * A blur that counts as "touched" only once something was typed. A dialog's focused first field loses focus (to Cancel, a
 * choice tile) before anyone typed, and formik's `handleBlur` would show its error at once. An empty field is said to be
 * missing on Next or Save.
 */
export function typedBlur<T extends HTMLInputElement | HTMLTextAreaElement>(onBlur: (e: FocusEvent<T>) => void) {
  return (e: FocusEvent<T>) => {
    if (e.target.value.trim() !== "") onBlur(e);
  };
}
